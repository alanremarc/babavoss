// Control plane /__api/* HTTP router: who may ask, what each route does, and how errors are answered.
package voss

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
	Error contracts.HostErrorShape `json:"error"`
}

func apiErrorBody(code contracts.ErrorCode, message string) apiErrorEnvelope {
	return apiErrorEnvelope{
		Error: contracts.HostErrorShape{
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

func (d *Voss) writeInternalError(w http.ResponseWriter, r *http.Request, err error) {
	if shape := errorShape(err); shape.Code == contracts.E_RUNS_ELSEWHERE {
		writeJSON(w, errorStatus(shape), apiErrorBody(shape.Code, shape.Message))
		return
	}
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

func (d *Voss) isAuthorizedAPI(r *http.Request) bool {
	if r.Header.Get("Authorization") == "Bearer "+d.token {
		return true
	}
	if r.URL.Path == "/__api/events" && r.URL.Query().Get("token") == d.token {
		return true
	}
	return false
}

func (d *Voss) promptwareExtraUserHomeDir() string {
	if slices.Contains(d.paths.GlobalSkillDirs, d.paths.GlobalSkillsDir) {
		return d.paths.GlobalSkillsDir
	}
	return ""
}

func parsePromptwareScope(raw string) salience.PromptwareScope {
	switch raw {
	case "home":
		return salience.ScopeHome
	case "person":
		return salience.ScopePerson
	default:
		return salience.ScopeAll
	}
}

// requestScope reads the ?home= a Studio tab is limited to. Without one the request covers every home.
// An unknown home is answered with 404, never with another home's data.
func (d *Voss) requestScope(w http.ResponseWriter, r *http.Request) (string, bool) {
	slug := strings.TrimSpace(r.URL.Query().Get("home"))
	if slug == "" {
		return "", true
	}
	dir := d.resolveHomeDirFromParams(r.Context(), slug, "")
	if dir == "" {
		writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf(`home "%s" not found`, slug)))
		return "", false
	}
	return absCleanPath(dir), true
}

func (d *Voss) handleAPI(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	path := r.URL.Path

	// Unauthenticated health/bootId ping
	if r.Method == http.MethodGet && path == "/__api/ping" {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":        true,
			"bootId":    d.bootID,
			"version":   VossVersion,
			"startedAt": d.ownClaim().StartedAt, // tells another voss whether a claim is still ours
		})
		return
	}

	if !d.isAuthorizedAPI(r) {
		writeJSON(w, http.StatusUnauthorized, apiErrorBody(contracts.E_UNAUTHORIZED, "missing or invalid voss token"))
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

	case r.Method == http.MethodGet && path == "/__api/homes":
		scopeDir, ok := d.requestScope(w, r)
		if !ok {
			return
		}
		res, err := d.listHomesIn(ctx, scopeDir)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/homes":
		var body contracts.ApiAddHomeRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		res, err := d.AddHome(ctx, body)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodDelete && strings.HasPrefix(path, "/__api/homes/"):
		slug := strings.TrimPrefix(path, "/__api/homes/")
		removed, err := d.homes.Remove(ctx, slug)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		if !removed {
			writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf(`home "%s" not found`, slug)))
			return
		}
		d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"slug": slug})
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "slug": slug})

	case r.Method == http.MethodGet && path == "/__api/fs/discover":
		existing, _ := d.homes.List(ctx)
		extraRoots := make([]string, 0, 1+len(existing))
		if d.defaultHomeDir != "" {
			extraRoots = append(extraRoots, d.defaultHomeDir)
		}
		for _, p := range existing {
			extraRoots = append(extraRoots, dirOf(p.Path))
		}
		writeJSON(w, http.StatusOK, fspicker.DiscoverLocalHomes(fspicker.Options{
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
		homeDir := d.resolveRequestHomeDir(ctx, r.URL)
		rawScope := r.URL.Query().Get("scope")
		scope := ""
		if rawScope == "person" || rawScope == "home" {
			scope = rawScope
		}
		res, err := d.ListSkills(ctx, homeDir, scope)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodGet && path == "/__api/promptware":
		homeDir := d.resolveRequestHomeDir(ctx, r.URL)
		scope := parsePromptwareScope(r.URL.Query().Get("scope"))
		writeJSON(w, http.StatusOK, salience.ListPromptwareHome(homeDir, d.promptwareExtraUserHomeDir(), scope))

	case r.Method == http.MethodGet && strings.HasPrefix(path, "/__api/promptware/"):
		slug := strings.TrimPrefix(path, "/__api/promptware/")
		homeDir := d.resolveRequestHomeDir(ctx, r.URL)
		scope := parsePromptwareScope(r.URL.Query().Get("scope"))
		detail := salience.GetPromptwareSkillDetail(homeDir, slug, d.promptwareExtraUserHomeDir(), scope)
		if detail == nil {
			writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf(`skill "%s" not found`, slug)))
			return
		}
		writeJSON(w, http.StatusOK, detail)

	case r.Method == http.MethodGet && path == "/__api/babas":
		includeAsleep := r.URL.Query().Get("all") == "1"
		drain := r.URL.Query().Get("peek") != "1"
		scopeDir, ok := d.requestScope(w, r)
		if !ok {
			return
		}
		d.meetHome(ctx, r.URL.Query().Get("homeDir"))
		res, err := d.ListBabas(ctx, includeAsleep, drain)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		res.Babas = babasIn(res.Babas, scopeDir)
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodGet && path == "/__api/address":
		babaID, err := d.BabaAt(ctx, r.URL.Query().Get("target"), r.URL.Query().Get("homeDir"))
		if err != nil {
			writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, err.Error()))
			return
		}
		writeJSON(w, http.StatusOK, contracts.ApiAddressResponse{BabaID: babaID})

	case strings.HasPrefix(path, "/__api/babas/") && len(strings.Split(strings.TrimPrefix(path, "/__api/babas/"), "/")) >= 2:
		rest := strings.TrimPrefix(path, "/__api/babas/")
		segs := strings.Split(rest, "/")
		target := segs[0]
		if target == "" {
			writeJSON(w, http.StatusBadRequest, apiErrorBody(contracts.E_INVALID_REQUEST, "missing babaId"))
			return
		}
		switch {
		case len(segs) == 2 && segs[1] == "close" && r.Method == http.MethodPost:
			var body contracts.ApiHomeRequest
			if err := decodeJSONBody(r, &body); err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			body.HomeDir = d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
			res, err := d.CloseBaba(ctx, target, body)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		case len(segs) == 2 && segs[1] == "reload" && r.Method == http.MethodPost:
			var body contracts.ApiHomeRequest
			if err := decodeJSONBody(r, &body); err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			body.HomeDir = d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
			res, err := d.ReloadBaba(ctx, target, body)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		case len(segs) == 2 && segs[1] == "reset" && r.Method == http.MethodPost:
			var body contracts.ApiHomeRequest
			if err := decodeJSONBody(r, &body); err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			body.HomeDir = d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
			res, err := d.ResetBaba(ctx, target, body)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		case len(segs) == 2 && segs[1] == "undo" && r.Method == http.MethodPost:
			var body contracts.ApiHomeRequest
			if err := decodeJSONBody(r, &body); err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			body.HomeDir = d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
			res, err := d.UndoReset(ctx, target, body)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		case len(segs) == 2 && segs[1] == "rename" && r.Method == http.MethodPost:
			var body contracts.ApiRenameBabaRequest
			if err := decodeJSONBody(r, &body); err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			body.HomeDir = d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
			res, err := d.RenameBaba(ctx, target, body)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		case len(segs) == 2 && segs[1] == "avatar" && r.Method == http.MethodPost:
			var body contracts.ApiAvatarBabaRequest
			if err := decodeJSONBody(r, &body); err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			body.HomeDir = d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
			res, err := d.AvatarBaba(ctx, target, body)
			if err != nil {
				d.writeInternalError(w, r, err)
				return
			}
			writeJSON(w, http.StatusOK, res)

		default:
			writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf("unknown api route %s", path)))
		}

	case r.Method == http.MethodDelete && strings.HasPrefix(path, "/__api/babas/"):
		babaID := strings.TrimPrefix(path, "/__api/babas/")
		res, err := d.DeleteBaba(ctx, babaID)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/babas":
		var body contracts.ApiOpenBabaRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		resolvedDir := body.HomeDir
		if resolvedDir == "" && body.Home != "" {
			if found, err := d.homes.GetBySlug(ctx, body.Home); err == nil && found != nil {
				resolvedDir = found.Path
			}
		}
		if resolvedDir != "" {
			d.touchHomeIfDir(ctx, resolvedDir, "")
			body.HomeDir = resolvedDir
		}
		res, err := d.OpenBaba(ctx, body)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/view":
		var body contracts.ApiViewRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		body.HomeDir = d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
		res, err := d.PerformView(ctx, body)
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
		var body contracts.ApiActRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		body.HomeDir = d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
		res, err := d.PerformAct(ctx, body)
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
		var body contracts.ApiBatchRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		body.HomeDir = d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
		writeJSON(w, http.StatusOK, d.PerformBatch(ctx, body))

	case r.Method == http.MethodGet && path == "/__api/calls":
		writeJSON(w, http.StatusOK, d.waitingCalls())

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
		homeSlug := r.URL.Query().Get("home")
		homeDirParam := r.URL.Query().Get("homeDir")
		resolvedDir := d.resolveHomeDirFromParams(ctx, homeSlug, homeDirParam)
		res, err := d.GetLayeredSettings(ctx, resolvedDir)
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
		if _, err := d.UpdateSettings(ctx, body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		res, err := d.GetLayeredSettings(ctx, d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir))
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/settings/preview":
		var body struct {
			contracts.StudioSettingsPatch
			Home    string `json:"home,omitempty"`
			HomeDir string `json:"homeDir,omitempty"`
		}
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		resolvedDir := d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
		res, err := d.PreviewSettings(ctx, body.StudioSettingsPatch, resolvedDir)
		if err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodPost && path == "/__api/restart":
		msg := "Restarting the temporary voss…"
		if d.mode == contracts.VossRunModeService {
			msg = "Restarting the voss service…"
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
				"Installing the voss as a service requires explicit user confirmation",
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

		if d.mode == contracts.VossRunModeTemporary {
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
				"Removing the voss service requires explicit user confirmation",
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

	case r.Method == http.MethodGet && path == "/__api/audit":
		babaID := r.URL.Query().Get("babaId")
		skill := r.URL.Query().Get("skill")
		homeSlug := r.URL.Query().Get("home")
		homeDirParam := r.URL.Query().Get("homeDir")
		rawScope := r.URL.Query().Get("scope")
		scope := ""
		if rawScope == "person" || rawScope == "home" || rawScope == "all" {
			scope = rawScope
		}
		resolvedDir := d.resolveHomeDirFromParams(ctx, homeSlug, homeDirParam)
		res, err := d.ReadAudit(ctx, ReadAuditOptions{
			BabaID:   babaID,
			Skill:    skill,
			HomeDir:  resolvedDir,
			HomeSlug: homeSlug,
			Scope:    scope,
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
		var body contracts.ApiJournalWriteRequest
		if err := decodeJSONBody(r, &body); err != nil {
			d.writeInternalError(w, r, err)
			return
		}
		body.HomeDir = d.resolveHomeDirFromParams(ctx, body.Home, body.HomeDir)
		res, err := d.WriteJournal(ctx, body)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiErrorBody(contracts.E_INVALID_REQUEST, err.Error()))
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodGet && path == "/__api/journal":
		q := r.URL.Query()
		res, err := d.ReadJournal(ctx, q.Get("target"), d.resolveHomeDirFromParams(ctx, q.Get("home"), q.Get("homeDir")))
		if err != nil {
			writeJSON(w, http.StatusBadRequest, apiErrorBody(contracts.E_INVALID_REQUEST, err.Error()))
			return
		}
		writeJSON(w, http.StatusOK, res)

	case r.Method == http.MethodGet && path == "/__api/diagnose":
		babaID := r.URL.Query().Get("babaId")
		res, err := d.Diagnose(ctx, babaID)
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
