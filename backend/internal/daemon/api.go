// Control plane /__api/* HTTP router, Bearer auth, consent gates, and JSON error envelopes.
package daemon

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/fspicker"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/salience"
)

type apiErrorEnvelope struct {
	Error contracts.SurfaceErrorShape `json:"error"`
}

func apiErrorBody(code contracts.ErrorCode, message string) apiErrorEnvelope {
	return apiErrorEnvelope{
		Error: contracts.SurfaceErrorShape{
			Code:    code,
			Message: message,
		},
	}
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	raw, err := json.Marshal(body)
	if err != nil {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte(`{"error":{"code":"E_INTERNAL","message":"failed to serialize response"}}`))
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(raw)
}

func (d *Daemon) writeInternalError(w http.ResponseWriter, r *http.Request, err error) {
	d.logf("%s %s error: %v", r.Method, r.URL.Path, err)
	writeJSON(w, http.StatusInternalServerError, apiErrorBody(contracts.E_INTERNAL, err.Error()))
}

func decodeJSONBody(r *http.Request, dst any) error {
	if r.Body == nil {
		return nil
	}
	defer r.Body.Close()
	data, err := io.ReadAll(r.Body)
	if err != nil {
		return err
	}
	if len(strings.TrimSpace(string(data))) == 0 {
		return nil
	}
	return json.Unmarshal(data, dst)
}

func (d *Daemon) isAuthorizedAPI(r *http.Request) bool {
	if r.Header.Get("Authorization") == "Bearer "+d.token {
		return true
	}
	if r.URL.Path == "/__api/events" && r.URL.Query().Get("token") == d.token {
		return true
	}
	return false
}

func (d *Daemon) promptwareExtraHomeDir() string {
	if slices.Contains(d.paths.GlobalSkillDirs, d.paths.GlobalSkillsDir) {
		return d.paths.GlobalSkillsDir
	}
	return ""
}

func parsePromptwareScope(raw string) salience.PromptwareScope {
	switch raw {
	case "project":
		return salience.ScopeProject
	case "home":
		return salience.ScopeHome
	default:
		return salience.ScopeAll
	}
}

// requestScope reads the ?project= a browser tab is limited to. Without one the request covers every workspace.
// An unknown workspace is answered with 404, never with another workspace's data.
func (d *Daemon) requestScope(w http.ResponseWriter, r *http.Request) (string, bool) {
	slug := strings.TrimSpace(r.URL.Query().Get("project"))
	if slug == "" {
		return "", true
	}
	dir := d.resolveProjectDirFromParams(r.Context(), slug, "")
	if dir == "" {
		writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf(`project "%s" not found`, slug)))
		return "", false
	}
	return absCleanPath(dir), true
}

func (d *Daemon) handleAPI(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	path := r.URL.Path

	// Unauthenticated health/bootId ping
	if r.Method == http.MethodGet && path == "/__api/ping" {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":      true,
			"bootId":  d.bootID,
			"version": DaemonVersion,
		})
		return
	}

	if !d.isAuthorizedAPI(r) {
		writeJSON(w, http.StatusUnauthorized, apiErrorBody(contracts.E_UNAUTHORIZED, "missing or invalid daemon token"))
		return
	}

	if r.Method == http.MethodGet && path == "/__api/events" {
		scopeDir, ok := d.requestScope(w, r)
		if ok {
			d.handleEventsStream(w, r, scopeDir)
		}
		return
	}

	switch {
	case r.Method == http.MethodGet && path == "/__api/status":
		res, err := d.GetStatus(ctx)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodGet && path == "/__api/projects":
		scopeDir, ok := d.requestScope(w, r)
		if !ok {
			return
		}
		res, err := d.listProjectsIn(ctx, scopeDir)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/projects":
		var body contracts.ApiAddProjectRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		res, err := d.AddProject(ctx, body)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodDelete && strings.HasPrefix(path, "/__api/projects/"):
		slug := strings.TrimPrefix(path, "/__api/projects/")
		removed, err := d.projects.Remove(ctx, slug)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		if !removed {
			writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf(`project "%s" not found`, slug)))
			return
		}
		d.emitStudioEvent(contracts.StudioEventProjectsChanged, map[string]any{"slug": slug})
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "slug": slug})

	case r.Method == http.MethodGet && path == "/__api/fs/discover":
		existing, _ := d.projects.List(ctx)
		extraRoots := make([]string, 0, 1+len(existing))
		if d.defaultProjectDir != "" {
			extraRoots = append(extraRoots, d.defaultProjectDir)
		}
		for _, p := range existing {
			extraRoots = append(extraRoots, dirOf(p.Path))
		}
		writeJSON(w, http.StatusOK, fspicker.DiscoverLocalProjects(fspicker.Options{
			ExtraRoots: extraRoots,
		}))

	case r.Method == http.MethodGet && path == "/__api/fs/browse":
		rawPath := r.URL.Query().Get("path")
		writeJSON(w, http.StatusOK, fspicker.BrowseDirectory(rawPath, fspicker.Options{}))

	case r.Method == http.MethodPost && path == "/__api/fs/pick":
		if r.Header.Get("X-Baba-Consent") != "user-confirmed" {
			writeJSON(w, http.StatusForbidden, apiErrorBody(
				contracts.E_UNAUTHORIZED,
				"Opening a native OS folder picker requires explicit user interaction",
			))
			return
		}
		var body struct {
			StartDir string `json:"startDir"`
		}
		_ = decodeJSONBody(r, &body)
		writeJSON(w, http.StatusOK, fspicker.PickNativeFolderContext(ctx, body.StartDir, fspicker.Options{}))

	case r.Method == http.MethodGet && path == "/__api/skills":
		projectDir := d.resolveRequestProjectDir(ctx, r.URL)
		rawScope := r.URL.Query().Get("scope")
		scope := ""
		if rawScope == "user" || rawScope == "project" {
			scope = rawScope
		}
		res, err := d.ListSkills(ctx, projectDir, scope)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodGet && path == "/__api/promptware":
		projectDir := d.resolveRequestProjectDir(ctx, r.URL)
		scope := parsePromptwareScope(r.URL.Query().Get("scope"))
		writeJSON(w, http.StatusOK, salience.ListPromptwareWorkspace(projectDir, d.promptwareExtraHomeDir(), scope))

	case r.Method == http.MethodGet && strings.HasPrefix(path, "/__api/promptware/"):
		slug := strings.TrimPrefix(path, "/__api/promptware/")
		projectDir := d.resolveRequestProjectDir(ctx, r.URL)
		scope := parsePromptwareScope(r.URL.Query().Get("scope"))
		detail := salience.GetPromptwareSkillDetail(projectDir, slug, d.promptwareExtraHomeDir(), scope)
		if detail == nil {
			writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf(`skill "%s" not found`, slug)))
			return
		}
		writeJSON(w, http.StatusOK, detail)

	case r.Method == http.MethodGet && path == "/__api/tasks":
		includeClosed := r.URL.Query().Get("all") == "1"
		drain := r.URL.Query().Get("peek") != "1"
		scopeDir, ok := d.requestScope(w, r)
		if !ok {
			return
		}
		res, err := d.ListTasks(ctx, includeClosed, drain)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		res.Tasks = tasksIn(res.Tasks, scopeDir)
		writeJSON(w, http.StatusOK, res)

	case strings.HasPrefix(path, "/__api/tasks/") && len(strings.Split(strings.TrimPrefix(path, "/__api/tasks/"), "/")) >= 2:
		rest := strings.TrimPrefix(path, "/__api/tasks/")
		segs := strings.Split(rest, "/")
		target := segs[0]
		if target == "" {
			writeJSON(w, http.StatusBadRequest, apiErrorBody(contracts.E_INVALID_REQUEST, "missing task or skill target"))
			return
		}
		switch {
		case len(segs) == 2 && segs[1] == "snapshots" && r.Method == http.MethodGet:
			resolvedDir := d.resolveProjectDirFromParams(ctx, r.URL.Query().Get("project"), r.URL.Query().Get("projectDir"))
			res, err := d.ListSnapshots(ctx, target, resolvedDir)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		case len(segs) == 2 && segs[1] == "snapshots" && r.Method == http.MethodPost:
			var body contracts.ApiSaveSnapshotRequest
			if err := decodeJSONBody(r, &body); err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			body.ProjectDir = d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
			res, err := d.SaveSnapshot(ctx, target, body)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		case len(segs) == 4 && segs[1] == "snapshots" && segs[3] == "restore" && r.Method == http.MethodPost:
			var body contracts.ApiRestoreSnapshotRequest
			if err := decodeJSONBody(r, &body); err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			body.ProjectDir = d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
			res, err := d.RestoreSnapshot(ctx, target, segs[2], body)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		case len(segs) == 3 && segs[1] == "snapshots" && r.Method == http.MethodDelete:
			resolvedDir := d.resolveProjectDirFromParams(ctx, r.URL.Query().Get("project"), r.URL.Query().Get("projectDir"))
			res, err := d.DeleteSnapshot(ctx, target, segs[2], resolvedDir)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		case len(segs) == 2 && segs[1] == "reset" && r.Method == http.MethodPost:
			var body contracts.ApiResetTaskRequest
			if err := decodeJSONBody(r, &body); err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			body.ProjectDir = d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
			res, err := d.ResetTask(ctx, target, body)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		default:
			writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf("unknown api route %s", path)))
		}

	case r.Method == http.MethodDelete && strings.HasPrefix(path, "/__api/tasks/"):
		taskID := strings.TrimPrefix(path, "/__api/tasks/")
		res, err := d.DeleteTask(ctx, taskID)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/open":
		var body struct {
			contracts.ApiOpenTaskRequest
			Project string `json:"project,omitempty"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		resolvedDir := body.ProjectDir
		if resolvedDir == "" && body.Project != "" {
			if found, err := d.projects.GetBySlug(ctx, body.Project); err == nil && found != nil {
				resolvedDir = found.Path
			}
		}
		if resolvedDir != "" {
			d.touchProjectIfDir(ctx, resolvedDir, "")
			body.ApiOpenTaskRequest.ProjectDir = resolvedDir
		}
		res, err := d.OpenTask(ctx, body.ApiOpenTaskRequest)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/suspend":
		var body contracts.ApiSuspendWorkspaceRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		dir := d.resolveProjectDirFromParams(ctx, body.Project, "")
		if dir == "" {
			writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf(`project "%s" not found`, body.Project)))
			return
		}
		writeJSON(w, http.StatusOK, d.SuspendWorkspace(ctx, dir))

	case r.Method == http.MethodPost && path == "/__api/close":
		var body struct {
			contracts.ApiCloseTaskRequest
			Project string `json:"project,omitempty"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		body.ProjectDir = d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
		res, err := d.CloseTask(ctx, body.ApiCloseTaskRequest)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/reload":
		var body struct {
			contracts.ApiReloadTaskRequest
			Project string `json:"project,omitempty"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		body.ProjectDir = d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
		res, err := d.ReloadTask(ctx, body.ApiReloadTaskRequest)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/view":
		var body struct {
			contracts.ApiViewRequest
			Project string `json:"project,omitempty"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		body.ProjectDir = d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
		res, err := d.PerformView(ctx, body.ApiViewRequest)
		if err != nil {
			if shape := errorShape(err); shape.Code == contracts.E_WAITING {
				writeJSON(w, http.StatusAccepted, apiErrorBody(shape.Code, shape.Message))
				return
			}
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/act":
		var body struct {
			contracts.ApiActRequest
			Project string `json:"project,omitempty"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		body.ProjectDir = d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
		res, err := d.PerformAct(ctx, body.ApiActRequest)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		status := res.Status
		if status == 0 {
			status = http.StatusOK
		}
		writeJSON(w, status, res)

	case r.Method == http.MethodPost && path == "/__api/batch":
		var body struct {
			contracts.ApiBatchRequest
			Project string `json:"project,omitempty"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		body.ProjectDir = d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
		writeJSON(w, http.StatusOK, d.PerformBatch(ctx, body.ApiBatchRequest))

	case r.Method == http.MethodGet && path == "/__api/calls":
		if scopeDir, ok := d.requestScope(w, r); ok {
			writeJSON(w, http.StatusOK, d.heldCallsIn(ctx, scopeDir))
		}

	case r.Method == http.MethodPost && strings.HasPrefix(path, "/__api/calls/"):
		var body contracts.ApiAnswerCallRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		if !d.held.answer(strings.TrimPrefix(path, "/__api/calls/"), body.Approve) {
			writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, "this call is no longer waiting"))
			return
		}
		writeJSON(w, http.StatusOK, contracts.ApiHeldCallsResponse{Calls: d.held.list()})

	case r.Method == http.MethodGet && path == "/__api/settings":
		projectSlug := r.URL.Query().Get("project")
		projectDirParam := r.URL.Query().Get("projectDir")
		resolvedDir := d.resolveProjectDirFromParams(ctx, projectSlug, projectDirParam)
		if r.URL.Query().Get("layered") == "1" {
			res, err := d.GetLayeredSettings(ctx, resolvedDir)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)
			return
		}
		res, err := d.GetSettings(ctx, resolvedDir)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPatch && path == "/__api/settings":
		var body SettingsUpdateRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		effective, err := d.UpdateSettings(ctx, body)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		if r.URL.Query().Get("layered") == "1" || body.Layered {
			resolvedDir := d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
			layered, lErr := d.GetLayeredSettings(ctx, resolvedDir)
			if lErr != nil {
				d.writeInternalError(w, r, lErr)
				return
			}
			writeJSON(w, http.StatusOK, layered)
			return
		}
		writeJSON(w, http.StatusOK, effective)

	case r.Method == http.MethodPost && path == "/__api/settings/preview":
		var body struct {
			contracts.StudioSettingsPatch
			Project    string `json:"project,omitempty"`
			ProjectDir string `json:"projectDir,omitempty"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		resolvedDir := d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
		res, err := d.PreviewSettings(ctx, body.StudioSettingsPatch, resolvedDir)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/restart":
		msg := "Restarting temporary host server…"
		if d.mode == contracts.HostRunModeService {
			msg = "Restarting managed host daemon…"
		}
		res := contracts.ApiRestartResponse{
			OK:      true,
			Mode:    d.mode,
			Message: msg,
		}
		go func() {
			time.Sleep(40 * time.Millisecond)
			d.performRestart()
		}()
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/service/install":
		if r.Header.Get("X-Baba-Consent") != "user-confirmed" {
			writeJSON(w, http.StatusForbidden, apiErrorBody(
				contracts.E_UNAUTHORIZED,
				"Installing the auto-boot host daemon requires explicit user confirmation",
			))
			return
		}
		d.invalidateServiceCache()

		if d.customServiceManager != nil {
			installed, err := d.customServiceManager.Install(ctx)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, contracts.ApiServiceActionResponse{
				OK:         true,
				Action:     "install",
				UnitFile:   installed.UnitFile,
				HandingOff: false,
				Service:    installed.Service,
			})
			return
		}

		pre, err := d.getServiceManager().Inspect(ctx)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		if !pre.Supported || pre.UnitFile == "" {
			writeJSON(w, http.StatusBadRequest, contracts.ApiServiceActionResponse{
				OK:      false,
				Action:  "install",
				Service: pre,
				Message: "Auto-start user services are only supported on Linux (systemd) and macOS (launchd).",
			})
			return
		}

		if d.mode == contracts.HostRunModeEphemeral {
			handoffMgr := d.createOsServiceManager(func() error {
				return d.Stop(context.Background())
			})
			svcPreview := pre
			svcPreview.Installed = true
			svcPreview.Active = true
			res := contracts.ApiServiceActionResponse{
				OK:         true,
				Action:     "install",
				UnitFile:   pre.UnitFile,
				HandingOff: true,
				Service:    svcPreview,
				Message:    "Installing user service and handing off port…",
			}
			go func() {
				time.Sleep(60 * time.Millisecond)
				if _, installErr := handoffMgr.Install(context.Background()); installErr != nil {
					d.logf("service install handoff failed: %v", installErr)
					os.Exit(1)
				}
				os.Exit(0)
			}()
			writeJSON(w, http.StatusOK, res)
			return
		}

		installed, err := d.getServiceManager().Install(ctx)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, contracts.ApiServiceActionResponse{
			OK:         true,
			Action:     "install",
			UnitFile:   installed.UnitFile,
			HandingOff: false,
			Service:    installed.Service,
		})

	case r.Method == http.MethodPost && path == "/__api/service/remove":
		if r.Header.Get("X-Baba-Consent") != "user-confirmed" {
			writeJSON(w, http.StatusForbidden, apiErrorBody(
				contracts.E_UNAUTHORIZED,
				"Removing the auto-boot host daemon requires explicit user confirmation",
			))
			return
		}
		d.invalidateServiceCache()
		removed, err := d.getServiceManager().Remove(ctx)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, contracts.ApiServiceActionResponse{
			OK:       true,
			Action:   "remove",
			UnitFile: removed.UnitFile,
			Service:  removed.Service,
		})

	case r.Method == http.MethodGet && strings.HasPrefix(path, "/__api/skills/") && strings.HasSuffix(path, "/settings"):
		skillName := strings.TrimSuffix(strings.TrimPrefix(path, "/__api/skills/"), "/settings")
		projectSlug := r.URL.Query().Get("project")
		projectDirParam := r.URL.Query().Get("projectDir")
		resolvedDir := d.resolveProjectDirFromParams(ctx, projectSlug, projectDirParam)
		res, err := d.GetLayeredSkillSettings(ctx, skillName, resolvedDir)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPatch && strings.HasPrefix(path, "/__api/skills/") && strings.HasSuffix(path, "/settings"):
		skillName := strings.TrimSuffix(strings.TrimPrefix(path, "/__api/skills/"), "/settings")
		var body contracts.ApiSkillSettingsPatchRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		res, err := d.UpdateSkillSettings(ctx, skillName, body)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodGet && path == "/__api/audit":
		taskID := r.URL.Query().Get("taskId")
		skill := r.URL.Query().Get("skill")
		projectSlug := r.URL.Query().Get("project")
		projectDirParam := r.URL.Query().Get("projectDir")
		rawScope := r.URL.Query().Get("scope")
		scope := ""
		if rawScope == "user" || rawScope == "project" || rawScope == "all" {
			scope = rawScope
		}
		resolvedDir := d.resolveProjectDirFromParams(ctx, projectSlug, projectDirParam)
		res, err := d.ReadAudit(ctx, ReadAuditOptions{
			TaskID:      taskID,
			Skill:       skill,
			ProjectDir:  resolvedDir,
			ProjectSlug: projectSlug,
			Scope:       scope,
		})
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPatch && path == "/__api/audit/settings":
		var body contracts.ApiAuditSettingsPatchRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		res, err := d.UpdateAuditSettings(ctx, body)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/journal":
		var body struct {
			contracts.ApiJournalWriteRequest
			Project string `json:"project,omitempty"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		body.ProjectDir = d.resolveProjectDirFromParams(ctx, body.Project, body.ProjectDir)
		res, err := d.WriteJournal(ctx, body.ApiJournalWriteRequest)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiErrorBody(contracts.E_INVALID_REQUEST, err.Error()))
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodGet && path == "/__api/journal":
		q := r.URL.Query()
		res, err := d.ReadJournal(ctx, q.Get("target"), d.resolveProjectDirFromParams(ctx, q.Get("project"), q.Get("projectDir")))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiErrorBody(contracts.E_INVALID_REQUEST, err.Error()))
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodGet && path == "/__api/diagnose":
		taskID := r.URL.Query().Get("taskId")
		res, err := d.Diagnose(ctx, taskID)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/shutdown":
		go func() {
			time.Sleep(15 * time.Millisecond)
			_ = d.Stop(context.Background())
		}()
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})

	default:
		writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf("unknown api route %s", path)))
	}
}
