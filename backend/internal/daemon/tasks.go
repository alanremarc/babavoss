// Task lifecycle operations, view/act/batch execution, skills/permissions/settings/audit/projects services, and skill watcher hooks.
package daemon

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"math"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/adapters/fspicker"
	"github.com/alanremarc/babavoss/backend/internal/adapters/headless"
	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// DeleteTaskResponse is returned by DELETE /__api/tasks/<taskId>.
type DeleteTaskResponse struct {
	OK      bool   `json:"ok"`
	TaskID  string `json:"taskId"`
	Removed bool   `json:"removed"`
}

// ListPermissionsOptions configures filtering for ListPermissions.
type ListPermissionsOptions struct {
	Scope       string
	ProjectSlug string
}

// ReadAuditOptions configures filtering for ReadAudit.
type ReadAuditOptions struct {
	TaskID      string
	Skill       string
	ProjectDir  string
	ProjectSlug string
	Scope       string
}

// SettingsUpdateRequest extends StudioSettingsPatch with layer, project, and reset controls.
type SettingsUpdateRequest struct {
	contracts.StudioSettingsPatch
	Layer      contracts.ConfigLayer         `json:"layer,omitempty"`
	Project    string                        `json:"project,omitempty"`
	ProjectDir string                        `json:"projectDir,omitempty"`
	ResetKeys  *[]contracts.StudioSettingKey `json:"resetKeys,omitempty"`
	Layered    bool                          `json:"layered,omitempty"`
}

// --- Permission Alerts & Audit ---

func (d *Daemon) recordPermissionAlert(alert contracts.PendingPermissionAlert) {
	d.pendingMu.Lock()
	replaced := false
	for i := range d.pendingPermissions {
		if d.pendingPermissions[i].Skill == alert.Skill && d.pendingPermissions[i].Capability == alert.Capability {
			d.pendingPermissions[i] = alert
			replaced = true
			break
		}
	}
	if !replaced {
		d.pendingPermissions = append(d.pendingPermissions, alert)
	}
	d.pendingMu.Unlock()

	d.emitStudioEvent(contracts.StudioEventPermissionDenied, alert)
}

func (d *Daemon) clearPermissionAlerts(skill string) {
	d.pendingMu.Lock()
	filtered := d.pendingPermissions[:0]
	for _, a := range d.pendingPermissions {
		if a.Skill != skill {
			filtered = append(filtered, a)
		}
	}
	d.pendingPermissions = filtered
	d.pendingMu.Unlock()
}

func (d *Daemon) recordOpenTask(taskID, skill, projectDir, title string) {
	if strings.TrimSpace(taskID) == "" || strings.TrimSpace(skill) == "" {
		return
	}
	d.openTasksMu.Lock()
	existing, exists := d.openTasks[taskID]
	rec := contracts.OpenTaskRecord{
		TaskID:     taskID,
		Skill:      skill,
		ProjectDir: absCleanPath(projectDir),
		Title:      title,
		OpenedAt:   nowISO(),
	}
	if exists {
		if rec.ProjectDir == "" {
			rec.ProjectDir = existing.ProjectDir
		}
		if rec.Title == "" {
			rec.Title = existing.Title
		}
		rec.OpenedAt = existing.OpenedAt
		if rec == existing {
			d.openTasksMu.Unlock()
			return
		}
	} else {
		d.openTaskOrder = append(d.openTaskOrder, taskID)
	}
	d.openTasks[taskID] = rec
	ordered := make([]contracts.OpenTaskRecord, 0, len(d.openTaskOrder))
	for _, id := range d.openTaskOrder {
		if r, ok := d.openTasks[id]; ok {
			ordered = append(ordered, r)
		}
	}
	d.openTasksMu.Unlock()
	_ = stores.WriteOpenTasks(d.paths, ordered)
}

func (d *Daemon) removeOpenTask(taskID string) bool {
	d.openTasksMu.Lock()
	if _, exists := d.openTasks[taskID]; !exists {
		d.openTasksMu.Unlock()
		return false
	}
	delete(d.openTasks, taskID)
	nextOrder := make([]string, 0, len(d.openTaskOrder))
	ordered := make([]contracts.OpenTaskRecord, 0, len(d.openTaskOrder))
	for _, id := range d.openTaskOrder {
		if id == taskID {
			continue
		}
		if r, ok := d.openTasks[id]; ok {
			nextOrder = append(nextOrder, id)
			ordered = append(ordered, r)
		}
	}
	d.openTaskOrder = nextOrder
	d.openTasksMu.Unlock()
	_ = stores.WriteOpenTasks(d.paths, ordered)
	return true
}

func (d *Daemon) getOpenTask(taskID string) (contracts.OpenTaskRecord, bool) {
	d.openTasksMu.RLock()
	defer d.openTasksMu.RUnlock()
	rec, ok := d.openTasks[taskID]
	return rec, ok
}

func (d *Daemon) openTaskIDSet() map[string]struct{} {
	d.openTasksMu.RLock()
	defer d.openTasksMu.RUnlock()
	out := make(map[string]struct{}, len(d.openTasks))
	for id := range d.openTasks {
		out[id] = struct{}{}
	}
	return out
}

func (d *Daemon) snapshotOpenTasks() []contracts.OpenTaskRecord {
	d.openTasksMu.RLock()
	defer d.openTasksMu.RUnlock()
	out := make([]contracts.OpenTaskRecord, 0, len(d.openTaskOrder))
	for _, id := range d.openTaskOrder {
		if rec, ok := d.openTasks[id]; ok {
			out = append(out, rec)
		}
	}
	return out
}

func bundleShaOf(skill *contracts.DiscoveredSkill) string {
	if skill == nil {
		return ""
	}
	return skill.BundleSha256
}

func (d *Daemon) appendAudit(ctx context.Context, event contracts.AuditEvent) error {
	if d.isStopped() {
		return nil
	}
	if ctx == nil {
		ctx = context.Background()
	}

	projectDir := event.ProjectDir
	if projectDir == "" {
		if slot := d.getSlot(event.TaskID); slot != nil {
			projectDir = slot.getProjectDir()
		}
	}

	if auditCfg, err := d.GetLayeredAuditSettings(ctx, projectDir); err == nil {
		if !auditCfg.Effective.Enabled {
			return nil
		}
	}

	scope := event.Scope
	bundleSha := event.BundleSha256
	if scope == "" {
		if slot := d.getSlot(event.TaskID); slot != nil {
			switch slot.getSkillSource() {
			case contracts.SkillSourceGlobal:
				scope = "user"
			case contracts.SkillSourceProject:
				scope = "project"
			}
		}
		if scope == "" && projectDir != "" {
			if skill, err := d.registry.Find(ctx, projectDir, event.Skill); err == nil && skill != nil {
				if skill.Source == contracts.SkillSourceGlobal {
					scope = "user"
				} else {
					scope = "project"
				}
				if bundleSha == "" {
					bundleSha = skill.BundleSha256
				}
			}
		}
	}

	enriched := event
	enriched.ProjectDir = projectDir
	enriched.Scope = scope
	enriched.BundleSha256 = bundleSha

	if err := d.audit.Append(ctx, enriched); err != nil {
		return err
	}
	d.emitStudioEvent(contracts.StudioEventAuditEvent, enriched)
	return nil
}

// --- Skill Discovery & Watching ---

func (d *Daemon) watchSkillIfEnabled(skill contracts.DiscoveredSkill) {
	if !d.watchEnabled {
		return
	}
	d.watcherMu.Lock()
	w := d.watcher
	d.watcherMu.Unlock()
	if w != nil {
		_ = w.WatchSkill(skill.Name, skill.Dir, skill.DistDir)
	}
}

func (d *Daemon) resolveSkillForRuntime(ctx context.Context, projectDir, skillName string) (*contracts.DiscoveredSkill, error) {
	discovered, err := d.registry.Find(ctx, projectDir, skillName)
	if err != nil || discovered == nil {
		return nil, err
	}
	d.watchSkillIfEnabled(*discovered)
	return discovered, nil
}

func (d *Daemon) handleWatchedDistChange(skillName string) {
	if d.isStopped() {
		return
	}
	d.invalidateSkillRegistryCache()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	active := d.tasks.FindBySkill(skillName, false)
	if len(active) == 0 {
		d.reloadSettingsClients(skillName)
		d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": skillName})
		return
	}

	d.reloadSettingsClients(skillName)
	for _, task := range active {
		if _, reloadErr := d.ReloadTask(ctx, contracts.ApiReloadTaskRequest{TaskID: task.TaskID}); reloadErr != nil {
			d.logf("live reload %s (%s) failed: %v", task.TaskID, skillName, reloadErr)
		}
	}
}

func (d *Daemon) handleWatchedPromptwareChange(skillName string) {
	if d.isStopped() {
		return
	}
	d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": skillName})
}

// --- Checkpoint & Leader Boot ---

func (d *Daemon) hydrateGenFromDisk(ctx context.Context, slot *taskRuntimeSlot) (*contracts.SaveEnvelope, error) {
	saved, err := d.saves.Load(ctx, slot.taskID)
	if err != nil {
		return nil, err
	}

	slot.mu.Lock()
	alreadyLoaded := slot.loadedFromDisk
	slot.loadedFromDisk = true
	slot.mu.Unlock()

	if !alreadyLoaded && saved != nil {
		d.tasks.SetGen(slot.taskID, saved.Gen)
		if saved.Title != "" {
			slot.setTitle(saved.Title)
		}
	}
	return saved, nil
}

func (d *Daemon) persistCheckpoint(ctx context.Context, slot *taskRuntimeSlot, leader *connectedClient, gen int) error {
	state, err := callClient[any](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{Type: "vm_dump", ID: id}
	})
	if err != nil {
		return err
	}
	return d.saves.Save(ctx, contracts.SaveEnvelope{
		SchemaVersion: 1,
		TaskID:        slot.taskID,
		Skill:         slot.skill,
		Title:         slot.getTitle(),
		ProjectDir:    slot.getProjectDir(),
		Gen:           gen,
		SavedAt:       nowISO(),
		State:         state,
	})
}

// ensureLeaderLocked ensures slot has a ready leader client, launching a headless VM if closed.
// Caller MUST hold slot.opSem.
func (d *Daemon) ensureLeaderLocked(ctx context.Context, slot *taskRuntimeSlot, skill contracts.DiscoveredSkill) (*connectedClient, error) {
	if existing := d.getLeaderClient(slot); existing != nil {
		if err := existing.waitReady(ctx); err != nil {
			return nil, err
		}
		return existing, nil
	}

	saved, _ := d.hydrateGenFromDisk(ctx, slot)
	launchToken := d.mintLaunchToken(slot.taskID, slot.skill, slot.getProjectDir(), true, false)
	port := d.Port()
	taskURL := fmt.Sprintf("http://%s.%s.localhost:%d/", skill.Name, slot.taskID, port)
	rpcURL := fmt.Sprintf(
		"ws://127.0.0.1:%d/__surface/rpc?token=%s&skill=%s&taskId=%s",
		port,
		url.QueryEscape(launchToken),
		url.QueryEscape(skill.Name),
		url.QueryEscape(slot.taskID),
	)

	waitCh := make(chan struct{})
	slot.mu.Lock()
	slot.waitingLeaders = append(slot.waitingLeaders, waitCh)
	slot.mu.Unlock()

	removeWaiter := func() {
		slot.mu.Lock()
		for i, ch := range slot.waitingLeaders {
			if ch == waitCh {
				slot.waitingLeaders = append(slot.waitingLeaders[:i], slot.waitingLeaders[i+1:]...)
				break
			}
		}
		slot.mu.Unlock()
	}

	entryBundleCode, _ := headless.LoadHeadlessBundleFromDir(skill.DistDir)

	instance, err := d.headless.Launch(ctx, contracts.HeadlessLaunchSpec{
		TaskID:          slot.taskID,
		Skill:           skill,
		TaskURL:         taskURL,
		RPCURL:          rpcURL,
		LaunchToken:     launchToken,
		EntryBundleCode: entryBundleCode,
	})
	if err != nil {
		removeWaiter()
		d.logf("headless launch failed for %s (%s): %v", skill.Name, slot.taskID, err)
		return nil, err
	}

	slot.mu.Lock()
	slot.headlessInstance = instance
	slot.mu.Unlock()

	timer := time.NewTimer(10 * time.Second)
	defer timer.Stop()

	select {
	case <-waitCh:
	case <-ctx.Done():
		removeWaiter()
		return nil, ctx.Err()
	case <-timer.C:
		removeWaiter()
		waitErr := fmt.Errorf("Timed out waiting for headless VM for %s (%s) to connect", skill.Name, slot.taskID)
		d.logf("%v", waitErr)
		return nil, waitErr
	}

	leader := d.getLeaderClient(slot)
	if leader == nil {
		return nil, fmt.Errorf("Headless VM for %s (%s) connected without acquiring task", skill.Name, slot.taskID)
	}

	if err := leader.waitReady(ctx); err != nil {
		return nil, err
	}

	if saved != nil {
		if _, err := callClient[any](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
			return contracts.RpcDaemonToClient{
				Type:     "vm_load",
				ID:       id,
				Snapshot: saved.State,
			}
		}); err != nil {
			return nil, err
		}
	}

	return leader, nil
}

func (d *Daemon) ensureLeaderForOp(ctx context.Context, slot *taskRuntimeSlot, skill *contracts.DiscoveredSkill) (*connectedClient, error) {
	if existing := d.getLeaderClient(slot); existing != nil {
		if err := existing.waitReady(ctx); err != nil {
			return nil, err
		}
		return existing, nil
	}
	if skill == nil {
		resolved, err := d.resolveSkillForRuntime(ctx, slot.getProjectDir(), slot.skill)
		if err != nil {
			return nil, err
		}
		if resolved == nil {
			return nil, fmt.Errorf(`Skill "%s" for task "%s" not found`, slot.skill, slot.taskID)
		}
		slot.setSkillSource(resolved.Source)
		skill = resolved
	}
	return d.ensureLeaderLocked(ctx, slot, *skill)
}

func (d *Daemon) resolveSlotForExistingOrSaved(ctx context.Context, taskOrSkill, projectDir string) (*taskRuntimeSlot, *contracts.DiscoveredSkill, error) {
	resolvedDir := absCleanPath(strings.TrimSpace(projectDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultProjectDir
	}
	if existing := d.getSlot(taskOrSkill); existing != nil {
		if d.getLeaderClient(existing) != nil {
			return existing, nil, nil
		}
	}
	slot, skill, _, err := d.resolveTaskTarget(ctx, taskOrSkill, resolvedDir, true)
	return slot, skill, err
}

func (d *Daemon) generateUniqueTaskID(ctx context.Context, skill string) string {
	base := strings.ToLower(strings.TrimSpace(skill))
	if len(base) > 54 {
		base = base[:54]
	}
	base = strings.TrimRight(base, "-")
	if base == "" || !core.IsValidSlug(base) {
		base = "p"
	}

	var buf [4]byte
	for i := 0; i < 16; i++ {
		_, _ = rand.Read(buf[:])
		candidate := base + "-" + hex.EncodeToString(buf[:])
		if d.getSlot(candidate) != nil {
			continue
		}
		if saved, err := d.saves.Load(ctx, candidate); err == nil && saved != nil {
			continue
		}
		if _, open := d.getOpenTask(candidate); open {
			continue
		}
		return candidate
	}
	return fmt.Sprintf("%s-%d", base, time.Now().UnixNano())
}

func (d *Daemon) resolveTaskTarget(ctx context.Context, taskOrSkill, projectDir string, _ bool) (*taskRuntimeSlot, *contracts.DiscoveredSkill, string, error) {
	resolvedDir := absCleanPath(strings.TrimSpace(projectDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultProjectDir
	}

	if existing := d.getSlot(taskOrSkill); existing != nil {
		skill, err := d.resolveSkillForRuntime(ctx, existing.getProjectDir(), existing.skill)
		if err != nil {
			return nil, nil, existing.taskID, err
		}
		if skill == nil {
			return nil, nil, existing.taskID, fmt.Errorf(`Skill "%s" for task "%s" not found`, existing.skill, existing.taskID)
		}
		existing.setSkillSource(skill.Source)
		return existing, skill, existing.taskID, nil
	}

	if saved, err := d.saves.Load(ctx, taskOrSkill); err != nil {
		return nil, nil, "", err
	} else if saved != nil {
		projDir := saved.ProjectDir
		if projDir == "" {
			projDir = resolvedDir
		}
		skill, err := d.resolveSkillForRuntime(ctx, projDir, saved.Skill)
		if err != nil {
			return nil, nil, saved.TaskID, err
		}
		if skill == nil {
			return nil, nil, saved.TaskID, fmt.Errorf(`Skill "%s" for saved task "%s" not found`, saved.Skill, saved.TaskID)
		}
		slot := d.getOrCreateSlot(saved.TaskID, saved.Skill, projDir)
		slot.setSkillSource(skill.Source)
		d.tasks.SetGen(saved.TaskID, saved.Gen)
		slot.mu.Lock()
		slot.loadedFromDisk = true
		slot.mu.Unlock()
		return slot, skill, saved.TaskID, nil
	}

	if openRec, ok := d.getOpenTask(taskOrSkill); ok {
		projDir := openRec.ProjectDir
		if projDir == "" {
			projDir = resolvedDir
		}
		skill, err := d.resolveSkillForRuntime(ctx, projDir, openRec.Skill)
		if err != nil {
			return nil, nil, openRec.TaskID, err
		}
		if skill == nil {
			return nil, nil, openRec.TaskID, fmt.Errorf(`Skill "%s" for open task "%s" not found`, openRec.Skill, openRec.TaskID)
		}
		slot := d.getOrCreateSlot(openRec.TaskID, openRec.Skill, projDir)
		slot.setSkillSource(skill.Source)
		if openRec.Title != "" {
			slot.setTitle(openRec.Title)
		}
		return slot, skill, openRec.TaskID, nil
	}

	// Never silently fall back to a bare skill name; surface available tabs so agents address tasks explicitly.
	if skill, err := d.resolveSkillForRuntime(ctx, resolvedDir, taskOrSkill); err == nil && skill != nil {
		tabs := make(map[string]string)
		for _, p := range d.tasks.FindBySkill(skill.Name, true) {
			if resolvedDir != "" && p.ProjectDir != "" && absCleanPath(p.ProjectDir) != resolvedDir {
				continue
			}
			title := ""
			if s := d.getSlot(p.TaskID); s != nil {
				title = s.getTitle()
			}
			tabs[p.TaskID] = title
		}
		if savedList, listErr := d.saves.List(ctx); listErr == nil {
			for _, env := range savedList {
				if env.Skill != skill.Name {
					continue
				}
				if resolvedDir != "" && env.ProjectDir != "" && absCleanPath(env.ProjectDir) != resolvedDir {
					continue
				}
				if _, ok := tabs[env.TaskID]; !ok {
					tabs[env.TaskID] = env.Title
				}
			}
		}
		if len(tabs) > 0 {
			ids := make([]string, 0, len(tabs))
			for id := range tabs {
				ids = append(ids, id)
			}
			sort.Strings(ids)
			labels := make([]string, 0, len(ids))
			for _, id := range ids {
				if t := strings.TrimSpace(tabs[id]); t != "" {
					labels = append(labels, fmt.Sprintf(`%s ("%s")`, id, t))
				} else {
					labels = append(labels, id)
				}
			}
			return nil, skill, "", fmt.Errorf(`%q is a skill name, not a taskId. Available tabs: %s — pass an explicit taskId or run "baba open %s"`, taskOrSkill, strings.Join(labels, ", "), skill.Name)
		}
		return nil, skill, "", fmt.Errorf(`%q is a skill name, not a taskId. Run "baba open %s" to create a tab first`, taskOrSkill, skill.Name)
	}

	return nil, nil, "", fmt.Errorf(`Task %q not found (run "baba tasks" or "baba open <skill>")`, taskOrSkill)
}

func (d *Daemon) resolveTaskSlot(ctx context.Context, taskOrSkill, projectDir string) (*taskRuntimeSlot, *contracts.DiscoveredSkill, error) {
	slot, skill, _, err := d.resolveTaskTarget(ctx, taskOrSkill, projectDir, false)
	if err != nil {
		return nil, nil, err
	}
	if slot == nil {
		return nil, nil, fmt.Errorf(`Task "%s" not found (run "baba tasks" or "baba open %s")`, taskOrSkill, taskOrSkill)
	}
	return slot, skill, nil
}

func (d *Daemon) stopSlotRuntimes(ctx context.Context, slot *taskRuntimeSlot, closeReason string) {
	slot.mu.Lock()
	toStop := slot.headlessInstance
	slot.headlessInstance = nil
	clients := make([]*connectedClient, 0, len(slot.clients))
	for _, c := range slot.clients {
		clients = append(clients, c)
	}
	slot.clients = make(map[string]*connectedClient)
	slot.mu.Unlock()

	if toStop != nil {
		stopCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		_ = toStop.Stop(stopCtx)
		cancel()
	}
	for _, c := range clients {
		c.close(websocket.StatusNormalClosure, closeReason)
	}
	if d.capabilities != nil {
		_ = d.capabilities.CloseWatches(ctx, slot.taskID)
	}
}

func (d *Daemon) acquireSlotForTeardown(ctx context.Context, slot *taskRuntimeSlot, closeReason string) error {
	if slot.acquireWithTimeout(500 * time.Millisecond) {
		return nil
	}
	d.stopSlotRuntimes(ctx, slot, closeReason)
	return slot.acquire(ctx)
}

// --- Public Task & Control Operations ---

// OpenTask creates a new multi-instance skill task tab, or resumes an existing one when an explicit TaskID is provided.
func (d *Daemon) OpenTask(ctx context.Context, req contracts.ApiOpenTaskRequest) (contracts.ApiOpenTaskResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	projectDir := d.defaultProjectDir
	if strings.TrimSpace(req.ProjectDir) != "" {
		projectDir = absCleanPath(req.ProjectDir)
	}

	skill, err := d.resolveSkillForRuntime(ctx, projectDir, req.Skill)
	if err != nil {
		return contracts.ApiOpenTaskResponse{}, err
	}
	if skill == nil {
		return contracts.ApiOpenTaskResponse{}, fmt.Errorf(`Skill "%s" not found in %s`, req.Skill, projectDir)
	}

	requestedID := strings.TrimSpace(req.TaskID)
	var taskID string
	var saved *contracts.SaveEnvelope
	resumed := false

	if requestedID != "" {
		if !core.IsValidSlug(requestedID) {
			return contracts.ApiOpenTaskResponse{}, fmt.Errorf(`Invalid taskId %q: expected lowercase alphanumeric slug with hyphens`, requestedID)
		}
		taskID = requestedID
		if existing := d.getSlot(taskID); existing != nil {
			if existing.skill != skill.Name {
				return contracts.ApiOpenTaskResponse{}, fmt.Errorf(`taskId %q belongs to skill %q, not %q`, taskID, existing.skill, skill.Name)
			}
			resumed = true
		}
		saved, err = d.saves.Load(ctx, taskID)
		if err != nil {
			return contracts.ApiOpenTaskResponse{}, err
		}
		if saved != nil {
			if saved.Skill != skill.Name {
				return contracts.ApiOpenTaskResponse{}, fmt.Errorf(`taskId %q belongs to skill %q, not %q`, taskID, saved.Skill, skill.Name)
			}
			resumed = true
		}
	} else {
		taskID = d.generateUniqueTaskID(ctx, skill.Name)
	}

	slot := d.getOrCreateSlot(taskID, skill.Name, projectDir)
	slot.setSkillSource(skill.Source)

	if saved != nil {
		d.tasks.SetGen(taskID, saved.Gen)
		slot.mu.Lock()
		slot.loadedFromDisk = true
		slot.mu.Unlock()
	}

	if req.Headless {
		if err := slot.acquire(ctx); err != nil {
			return contracts.ApiOpenTaskResponse{}, err
		}
		_, bootErr := d.ensureLeaderLocked(ctx, slot, *skill)
		slot.release()
		if bootErr != nil {
			return contracts.ApiOpenTaskResponse{}, bootErr
		}
	}

	snap, _ := d.tasks.Get(taskID)
	openTitle := ""
	if saved != nil {
		openTitle = saved.Title
	}
	d.recordOpenTask(taskID, skill.Name, projectDir, openTitle)
	d.emitStudioEvent(contracts.StudioEventTasksChanged, map[string]any{"taskId": taskID})
	d.emitStudioEvent(contracts.StudioEventProjectsChanged, map[string]any{"taskId": taskID})

	return contracts.ApiOpenTaskResponse{
		TaskID:    taskID,
		Skill:     skill.Name,
		Runtime:   snap.Runtime,
		Gen:       snap.Gen,
		URL:       fmt.Sprintf("http://%s.%s.localhost:%d/", skill.Name, taskID, d.Port()),
		StudioURL: fmt.Sprintf("http://localhost:%d/tasks/%s", d.Port(), url.PathEscape(taskID)),
		Resumed:   resumed,
	}, nil
}

// CloseTask checkpoints and shuts down an active task while keeping its save checkpoint resumable.
func (d *Daemon) CloseTask(ctx context.Context, req contracts.ApiCloseTaskRequest) (contracts.ApiCloseTaskResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	slot, _, targetID, err := d.resolveTaskTarget(ctx, req.TaskID, req.ProjectDir, false)
	if err != nil {
		return contracts.ApiCloseTaskResponse{}, err
	}
	taskID := req.TaskID
	if targetID != "" {
		taskID = targetID
	}
	if slot != nil {
		slot.cancelDisconnectTimer()
	}
	_, hasSnap := d.tasks.Get(taskID)

	if slot == nil || !hasSnap {
		wasOpen := d.removeOpenTask(taskID)
		saved, err := d.saves.Load(ctx, taskID)
		if err != nil {
			return contracts.ApiCloseTaskResponse{}, err
		}
		if saved == nil && !wasOpen {
			return contracts.ApiCloseTaskResponse{}, fmt.Errorf(`Task "%s" not found`, req.TaskID)
		}
		if wasOpen {
			d.emitStudioEvent(contracts.StudioEventTasksChanged, map[string]any{"taskId": taskID})
			d.emitStudioEvent(contracts.StudioEventProjectsChanged, map[string]any{"taskId": taskID})
		}
		gen := 0
		if saved != nil {
			gen = saved.Gen
		}
		return contracts.ApiCloseTaskResponse{
			OK:     true,
			TaskID: taskID,
			Gen:    gen,
			Saved:  saved != nil,
		}, nil
	}

	if err := d.acquireSlotForTeardown(ctx, slot, "task closed"); err != nil {
		return contracts.ApiCloseTaskResponse{}, err
	}
	defer slot.release()

	currentGen := 0
	if snap, ok := d.tasks.Get(taskID); ok {
		currentGen = snap.Gen
	}

	leader := d.getLeaderClient(slot)
	savedNow := false
	if leader != nil {
		if err := d.persistCheckpoint(ctx, slot, leader, currentGen); err == nil {
			savedNow = true
		}
	}

	d.stopSlotRuntimes(ctx, slot, "task closed")

	closed := d.tasks.CloseTask(taskID, contracts.TaskTransitionClose)
	if closed.Effect != nil {
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:     nowISO(),
			TaskID: taskID,
			Skill:  slot.skill,
			Actor:  contracts.AuditActorSystem,
			Kind:   contracts.AuditKindTask,
			From:   closed.Effect.From,
			To:     closed.Effect.To,
			Reason: string(contracts.TaskTransitionClose),
		})
	}

	hasSaved := savedNow
	if !hasSaved {
		if existingSave, err := d.saves.Load(ctx, taskID); err == nil && existingSave != nil {
			hasSaved = true
		}
	}
	if !hasSaved {
		d.tasks.Remove(taskID)
		d.slotsMu.Lock()
		delete(d.slots, taskID)
		d.slotsMu.Unlock()
	}

	d.removeOpenTask(taskID)
	d.emitStudioEvent(contracts.StudioEventTasksChanged, map[string]any{"taskId": taskID})
	d.emitStudioEvent(contracts.StudioEventProjectsChanged, map[string]any{"taskId": taskID})

	return contracts.ApiCloseTaskResponse{
		OK:     true,
		TaskID: taskID,
		Gen:    currentGen,
		Saved:  hasSaved,
	}, nil
}

// DeleteTask shuts down a task and permanently removes its saved checkpoint and registry record.
func (d *Daemon) DeleteTask(ctx context.Context, taskID string) (DeleteTaskResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	slot := d.getSlot(taskID)
	hadSlot := slot != nil

	if slot != nil {
		slot.cancelDisconnectTimer()
		if err := d.acquireSlotForTeardown(ctx, slot, "task deleted"); err != nil {
			return DeleteTaskResponse{}, err
		}

		d.stopSlotRuntimes(ctx, slot, "task deleted")

		slot.release()

		d.slotsMu.Lock()
		delete(d.slots, taskID)
		d.slotsMu.Unlock()
	}

	d.cursors.ClearTask(taskID)

	wasOpen := d.removeOpenTask(taskID)
	saved, _ := d.saves.Load(ctx, taskID)
	hadSave := saved != nil
	_ = d.saves.Remove(ctx, taskID)
	hadTask := d.tasks.Remove(taskID)

	d.emitStudioEvent(contracts.StudioEventTasksChanged, map[string]any{"taskId": taskID})
	d.emitStudioEvent(contracts.StudioEventProjectsChanged, map[string]any{"taskId": taskID})

	return DeleteTaskResponse{
		OK:      true,
		TaskID:  taskID,
		Removed: hadSave || hadTask || hadSlot || wasOpen,
	}, nil
}

// ReloadTask checkpoints state, re-discovers the skill for a fresh bundle hash, and live-reloads the runtime preserving state & gen.
func (d *Daemon) ReloadTask(ctx context.Context, req contracts.ApiReloadTaskRequest) (contracts.ApiReloadTaskResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	d.invalidateSkillRegistryCache()

	slot, _, err := d.resolveTaskSlot(ctx, req.TaskID, req.ProjectDir)
	if err != nil {
		return contracts.ApiReloadTaskResponse{}, err
	}

	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiReloadTaskResponse{}, err
	}
	defer slot.release()

	freshSkill, err := d.resolveSkillForRuntime(ctx, slot.getProjectDir(), slot.skill)
	if err != nil {
		return contracts.ApiReloadTaskResponse{}, err
	}
	if freshSkill == nil {
		return contracts.ApiReloadTaskResponse{}, fmt.Errorf(`Skill "%s" for task "%s" not found`, slot.skill, slot.taskID)
	}

	currentSnap, hasSnap := d.tasks.Get(slot.taskID)
	gen := 0
	prevState := contracts.TaskStateClosed
	if hasSnap {
		gen = currentSnap.Gen
		prevState = currentSnap.State
	}

	if leader := d.getLeaderClient(slot); leader != nil {
		if waitErr := leader.waitReady(ctx); waitErr == nil {
			_ = d.persistCheckpoint(ctx, slot, leader, gen)
		}
	}

	if hasSnap && currentSnap.State == contracts.TaskStateHeadless {
		slot.mu.Lock()
		toStop := slot.headlessInstance
		slot.headlessInstance = nil
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			clients = append(clients, c)
		}
		slot.clients = make(map[string]*connectedClient)
		slot.mu.Unlock()

		if toStop != nil {
			stopCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			_ = toStop.Stop(stopCtx)
			cancel()
		}
		for _, c := range clients {
			c.close(websocket.StatusNormalClosure, "live reload")
		}

		d.tasks.CloseTask(slot.taskID, contracts.TaskTransitionReload)

		if _, bootErr := d.ensureLeaderLocked(ctx, slot, *freshSkill); bootErr != nil {
			return contracts.ApiReloadTaskResponse{}, bootErr
		}
	} else if hasSnap && currentSnap.State == contracts.TaskStateBrowser {
		slot.mu.Lock()
		slot.reloading = true
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			clients = append(clients, c)
		}
		slot.mu.Unlock()

		for _, c := range clients {
			c.send(contracts.RpcDaemonToClient{
				Type:         "reload",
				BundleSha256: freshSkill.BundleSha256,
				Gen:          gen,
			})
		}
	}

	d.tasks.NoteReload(slot.taskID)
	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:     nowISO(),
		TaskID: slot.taskID,
		Skill:  slot.skill,
		Actor:  contracts.AuditActorSystem,
		Kind:   contracts.AuditKindTask,
		From:   prevState,
		To:     prevState,
		Reason: string(contracts.TaskTransitionReload),
	})
	d.emitStudioEvent(contracts.StudioEventTaskReloaded, map[string]any{
		"taskId":       slot.taskID,
		"skill":        slot.skill,
		"gen":          gen,
		"bundleSha256": freshSkill.BundleSha256,
	})

	return contracts.ApiReloadTaskResponse{
		OK:           true,
		TaskID:       slot.taskID,
		Skill:        slot.skill,
		Gen:          gen,
		BundleSha256: freshSkill.BundleSha256,
	}, nil
}

// --- Snapshots & Clean Reset ---

func (d *Daemon) captureCurrentStateLocked(ctx context.Context, slot *taskRuntimeSlot, taskID string) (any, int, string, bool) {
	currentGen := 0
	if snap, ok := d.tasks.Get(taskID); ok {
		currentGen = snap.Gen
	}
	title := ""
	if slot != nil {
		title = slot.getTitle()
		if leader := d.getLeaderClient(slot); leader != nil {
			if waitErr := leader.waitReady(ctx); waitErr == nil {
				if state, dumpErr := callClient[any](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
					return contracts.RpcDaemonToClient{Type: "vm_dump", ID: id}
				}); dumpErr == nil {
					return state, currentGen, title, true
				}
			}
		}
	}
	if saved, err := d.saves.Load(ctx, taskID); err == nil && saved != nil {
		if saved.Gen > currentGen {
			currentGen = saved.Gen
		}
		if title == "" {
			title = saved.Title
		}
		return saved.State, currentGen, title, true
	}
	return nil, currentGen, title, false
}

func (d *Daemon) restartOrReloadSlotLocked(ctx context.Context, slot *taskRuntimeSlot, skill contracts.DiscoveredSkill, gen int, reason string) error {
	currentSnap, hasSnap := d.tasks.Get(slot.taskID)
	if hasSnap && currentSnap.State == contracts.TaskStateHeadless {
		slot.mu.Lock()
		toStop := slot.headlessInstance
		slot.headlessInstance = nil
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			clients = append(clients, c)
		}
		slot.clients = make(map[string]*connectedClient)
		slot.mu.Unlock()

		if toStop != nil {
			stopCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			_ = toStop.Stop(stopCtx)
			cancel()
		}
		for _, c := range clients {
			c.close(websocket.StatusNormalClosure, reason)
		}

		d.tasks.CloseTask(slot.taskID, contracts.TaskTransitionReload)
		d.tasks.SetGen(slot.taskID, gen)
		slot.mu.Lock()
		slot.loadedFromDisk = true
		slot.mu.Unlock()

		_, bootErr := d.ensureLeaderLocked(ctx, slot, skill)
		return bootErr
	}

	if hasSnap && currentSnap.State == contracts.TaskStateBrowser {
		slot.mu.Lock()
		slot.reloading = true
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			clients = append(clients, c)
		}
		slot.mu.Unlock()

		for _, c := range clients {
			c.send(contracts.RpcDaemonToClient{
				Type:         "reload",
				BundleSha256: skill.BundleSha256,
				Gen:          gen,
			})
		}
	}
	return nil
}

// ListSnapshots lists snapshots for an explicit taskId (active or saved).
func (d *Daemon) ListSnapshots(ctx context.Context, taskOrSkill, projectDir string) (contracts.ApiListSnapshotsResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	_, skill, targetID, err := d.resolveTaskTarget(ctx, taskOrSkill, projectDir, false)
	if err != nil {
		return contracts.ApiListSnapshotsResponse{}, err
	}
	list, err := d.snapshots.List(ctx, targetID)
	if err != nil {
		return contracts.ApiListSnapshotsResponse{}, err
	}
	if list == nil {
		list = []contracts.TaskSnapshotMeta{}
	}
	skillName := taskOrSkill
	if skill != nil {
		skillName = skill.Name
	}
	return contracts.ApiListSnapshotsResponse{
		TaskID:    targetID,
		Skill:     skillName,
		Snapshots: list,
	}, nil
}

// SaveSnapshot captures a manual snapshot of the current live or saved state.
func (d *Daemon) SaveSnapshot(ctx context.Context, taskOrSkill string, req contracts.ApiSaveSnapshotRequest) (contracts.ApiSaveSnapshotResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, skill, targetID, err := d.resolveTaskTarget(ctx, taskOrSkill, req.ProjectDir, false)
	if err != nil {
		return contracts.ApiSaveSnapshotResponse{}, err
	}
	if slot != nil {
		if err := slot.acquire(ctx); err != nil {
			return contracts.ApiSaveSnapshotResponse{}, err
		}
		defer slot.release()
	}

	state, currentGen, title, hasState := d.captureCurrentStateLocked(ctx, slot, targetID)
	if !hasState {
		return contracts.ApiSaveSnapshotResponse{}, fmt.Errorf(`nothing to snapshot yet for "%s"`, taskOrSkill)
	}

	projDir := req.ProjectDir
	if slot != nil && slot.getProjectDir() != "" {
		projDir = slot.getProjectDir()
	}
	if projDir == "" {
		projDir = d.defaultProjectDir
	}

	skillName := taskOrSkill
	if skill != nil {
		skillName = skill.Name
	}

	meta, err := d.snapshots.Save(ctx, contracts.TaskSnapshotFile{
		SchemaVersion: 1,
		Meta: contracts.TaskSnapshotMeta{
			TaskID:     targetID,
			Skill:      skillName,
			ProjectDir: projDir,
			Label:      strings.TrimSpace(req.Label),
			Auto:       false,
			Title:      title,
			Gen:        currentGen,
			CreatedAt:  nowISO(),
		},
		State: state,
	})
	if err != nil {
		return contracts.ApiSaveSnapshotResponse{}, err
	}

	d.emitStudioEvent(contracts.StudioEventSnapshotsChanged, map[string]any{"taskId": targetID, "skill": skillName})
	d.emitStudioEvent(contracts.StudioEventTasksChanged, map[string]any{"taskId": targetID})

	return contracts.ApiSaveSnapshotResponse{
		OK:       true,
		TaskID:   targetID,
		Skill:    skillName,
		Snapshot: meta,
	}, nil
}

// RestoreSnapshot auto-snapshots current state, replaces save.json with the target snapshot at a monotonic gen, and reloads active runtimes.
func (d *Daemon) RestoreSnapshot(ctx context.Context, taskOrSkill, snapshotID string, req contracts.ApiRestoreSnapshotRequest) (contracts.ApiRestoreSnapshotResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, skill, targetID, err := d.resolveTaskTarget(ctx, taskOrSkill, req.ProjectDir, false)
	if err != nil {
		return contracts.ApiRestoreSnapshotResponse{}, err
	}
	if slot == nil || skill == nil {
		return contracts.ApiRestoreSnapshotResponse{}, fmt.Errorf(`Task "%s" not found`, taskOrSkill)
	}

	snapFile, err := d.snapshots.Load(ctx, targetID, snapshotID)
	if err != nil {
		return contracts.ApiRestoreSnapshotResponse{}, err
	}
	if snapFile == nil {
		return contracts.ApiRestoreSnapshotResponse{}, fmt.Errorf(`Snapshot "%s" not found for "%s"`, snapshotID, taskOrSkill)
	}

	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiRestoreSnapshotResponse{}, err
	}
	defer slot.release()

	curState, currentGen, curTitle, hasCur := d.captureCurrentStateLocked(ctx, slot, targetID)
	var autoSnap *contracts.TaskSnapshotMeta
	if hasCur {
		savedMeta, saveErr := d.snapshots.Save(ctx, contracts.TaskSnapshotFile{
			SchemaVersion: 1,
			Meta: contracts.TaskSnapshotMeta{
				TaskID:     targetID,
				Skill:      skill.Name,
				ProjectDir: slot.getProjectDir(),
				Label:      "Before restore",
				Auto:       true,
				Title:      curTitle,
				Gen:        currentGen,
				CreatedAt:  nowISO(),
			},
			State: curState,
		})
		if saveErr == nil {
			autoSnap = &savedMeta
		}
	}

	nextGen := currentGen
	if snapFile.Meta.Gen > nextGen {
		nextGen = snapFile.Meta.Gen
	}
	nextGen++

	if err := d.saves.Save(ctx, contracts.SaveEnvelope{
		SchemaVersion: 1,
		TaskID:        targetID,
		Skill:         skill.Name,
		Title:         snapFile.Meta.Title,
		ProjectDir:    slot.getProjectDir(),
		Gen:           nextGen,
		SavedAt:       nowISO(),
		State:         snapFile.State,
	}); err != nil {
		return contracts.ApiRestoreSnapshotResponse{}, err
	}

	d.cursors.ClearTask(targetID)
	d.tasks.SetGen(targetID, nextGen)
	slot.mu.Lock()
	slot.loadedFromDisk = true
	slot.mu.Unlock()
	if snapFile.Meta.Title != "" {
		slot.setTitle(snapFile.Meta.Title)
	} else {
		slot.clearTitle()
	}

	if err := d.restartOrReloadSlotLocked(ctx, slot, *skill, nextGen, "snapshot restored"); err != nil {
		return contracts.ApiRestoreSnapshotResponse{}, err
	}

	curSnap, _ := d.tasks.Get(targetID)
	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:     nowISO(),
		TaskID: targetID,
		Skill:  skill.Name,
		Actor:  contracts.AuditActorSystem,
		Kind:   contracts.AuditKindTask,
		From:   curSnap.State,
		To:     curSnap.State,
		Reason: "restore_snapshot:" + snapshotID,
	})
	d.emitStudioEvent(contracts.StudioEventSnapshotsChanged, map[string]any{"taskId": targetID, "skill": skill.Name})
	d.emitStudioEvent(contracts.StudioEventTasksChanged, map[string]any{"taskId": targetID})

	return contracts.ApiRestoreSnapshotResponse{
		OK:           true,
		TaskID:       targetID,
		Skill:        skill.Name,
		Gen:          nextGen,
		Restored:     snapFile.Meta,
		AutoSnapshot: autoSnap,
	}, nil
}

// ResetTask auto-snapshots current state, clears save.json, advances gen monotonically, and reloads any active runtime cleanly.
func (d *Daemon) ResetTask(ctx context.Context, taskOrSkill string, req contracts.ApiResetTaskRequest) (contracts.ApiResetTaskResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, skill, targetID, err := d.resolveTaskTarget(ctx, taskOrSkill, req.ProjectDir, false)
	if err != nil {
		return contracts.ApiResetTaskResponse{}, err
	}
	if skill == nil {
		return contracts.ApiResetTaskResponse{}, fmt.Errorf(`Skill for "%s" not found`, taskOrSkill)
	}

	if slot != nil {
		if err := slot.acquire(ctx); err != nil {
			return contracts.ApiResetTaskResponse{}, err
		}
		defer slot.release()
	}

	existingSave, _ := d.saves.Load(ctx, targetID)
	curState, currentGen, curTitle, hasCur := d.captureCurrentStateLocked(ctx, slot, targetID)

	var autoSnap *contracts.TaskSnapshotMeta
	if hasCur && (currentGen > 0 || existingSave != nil) {
		projDir := req.ProjectDir
		if slot != nil && slot.getProjectDir() != "" {
			projDir = slot.getProjectDir()
		}
		if projDir == "" {
			projDir = d.defaultProjectDir
		}
		savedMeta, saveErr := d.snapshots.Save(ctx, contracts.TaskSnapshotFile{
			SchemaVersion: 1,
			Meta: contracts.TaskSnapshotMeta{
				TaskID:     targetID,
				Skill:      skill.Name,
				ProjectDir: projDir,
				Label:      "Before reset",
				Auto:       true,
				Title:      curTitle,
				Gen:        currentGen,
				CreatedAt:  nowISO(),
			},
			State: curState,
		})
		if saveErr == nil {
			autoSnap = &savedMeta
		}
	}

	nextGen := 0
	if existingSave != nil || currentGen > 0 {
		nextGen = currentGen + 1
	}

	if err := d.saves.Remove(ctx, targetID); err != nil {
		return contracts.ApiResetTaskResponse{}, err
	}
	d.cursors.ClearTask(targetID)

	if slot != nil {
		slot.clearTitle()
		d.tasks.SetGen(targetID, nextGen)
		slot.mu.Lock()
		slot.loadedFromDisk = true
		slot.mu.Unlock()
		if err := d.restartOrReloadSlotLocked(ctx, slot, *skill, nextGen, "task reset"); err != nil {
			return contracts.ApiResetTaskResponse{}, err
		}
		curSnap, _ := d.tasks.Get(targetID)
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:     nowISO(),
			TaskID: targetID,
			Skill:  skill.Name,
			Actor:  contracts.AuditActorSystem,
			Kind:   contracts.AuditKindTask,
			From:   curSnap.State,
			To:     curSnap.State,
			Reason: "reset",
		})
	}

	d.emitStudioEvent(contracts.StudioEventSnapshotsChanged, map[string]any{"taskId": targetID, "skill": skill.Name})
	d.emitStudioEvent(contracts.StudioEventTasksChanged, map[string]any{"taskId": targetID})

	return contracts.ApiResetTaskResponse{
		OK:           true,
		TaskID:       targetID,
		Skill:        skill.Name,
		Gen:          nextGen,
		AutoSnapshot: autoSnap,
	}, nil
}

// DeleteSnapshot deletes a single snapshot belonging to an explicit taskId.
func (d *Daemon) DeleteSnapshot(ctx context.Context, taskOrSkill, snapshotID, projectDir string) (contracts.ApiDeleteSnapshotResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	_, skill, targetID, err := d.resolveTaskTarget(ctx, taskOrSkill, projectDir, false)
	if err != nil {
		return contracts.ApiDeleteSnapshotResponse{}, err
	}
	removed, err := d.snapshots.Remove(ctx, targetID, snapshotID)
	if err != nil {
		return contracts.ApiDeleteSnapshotResponse{}, err
	}
	skillName := taskOrSkill
	if skill != nil {
		skillName = skill.Name
	}
	d.emitStudioEvent(contracts.StudioEventSnapshotsChanged, map[string]any{"taskId": targetID, "skill": skillName})
	d.emitStudioEvent(contracts.StudioEventTasksChanged, map[string]any{"taskId": targetID})

	return contracts.ApiDeleteSnapshotResponse{
		OK:         true,
		TaskID:     targetID,
		SnapshotID: snapshotID,
		Removed:    removed,
	}, nil
}

// PerformView executes view(route) on the task leader and returns a full/diff/unchanged ViewReadResult.
func (d *Daemon) PerformView(ctx context.Context, req contracts.ApiViewRequest) (contracts.ApiViewResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	slot, skill, err := d.resolveSlotForExistingOrSaved(ctx, req.TaskID, req.ProjectDir)
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}

	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiViewResponse{}, err
	}
	defer slot.release()

	start := time.Now()
	leader, err := d.ensureLeaderForOp(ctx, slot, skill)
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}

	route := req.Route
	if route == "" {
		route = "/"
	}

	snapshot, err := callClient[contracts.ViewSnapshot](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{
			Type:  "vm_view",
			ID:    id,
			Route: route,
		}
	})
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}
	normalizeViewSnapshot(&snapshot)
	slot.setTitle(snapshot.Title)
	if snapshot.Route == "" {
		snapshot.Route = route
	}

	gen := 0
	if snap, ok := d.tasks.Get(slot.taskID); ok {
		gen = snap.Gen
	}
	d.tasks.SetRoute(slot.taskID, snapshot.Route)

	read := d.cursors.Read(slot.taskID, snapshot, gen, req.Full)
	notices := d.tasks.DrainNotices()
	metrics := core.InspectViewMetrics(snapshot)

	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:                  nowISO(),
		TaskID:              slot.taskID,
		Skill:               slot.skill,
		Actor:               contracts.AuditActorAgent,
		BundleSha256:        bundleShaOf(skill),
		Kind:                contracts.AuditKindView,
		Route:               snapshot.Route,
		Gen:                 gen,
		ViewBytes:           jsonByteLength(snapshot),
		DiffBytes:           jsonByteLength(read),
		MaxFactBytes:        metrics.MaxFactBytes,
		MaxFactDepth:        metrics.MaxFactDepth,
		FactsHash:           metrics.FactsHash,
		UndocumentedHandles: metrics.UndocumentedHandles,
		FullRead:            req.Full,
		LatencyMs:           math.Round(float64(time.Since(start).Milliseconds())),
	})

	return contracts.ApiViewResponse{
		TaskID:  slot.taskID,
		Skill:   slot.skill,
		Notices: notices,
		Result:  read,
	}, nil
}

// PerformAct enforces --gen optimistic concurrency, executes act(handle, payload), auto-checkpoints, and pushes view updates.
func (d *Daemon) PerformAct(ctx context.Context, req contracts.ApiActRequest) (contracts.ApiActResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	slot, skill, err := d.resolveSlotForExistingOrSaved(ctx, req.TaskID, req.ProjectDir)
	if err != nil {
		return contracts.ApiActResponse{}, err
	}

	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiActResponse{}, err
	}
	defer slot.release()

	start := time.Now()
	leader, err := d.ensureLeaderForOp(ctx, slot, skill)
	if err != nil {
		return contracts.ApiActResponse{}, err
	}

	currentGen := 0
	if snap, ok := d.tasks.Get(slot.taskID); ok {
		currentGen = snap.Gen
	}

	genCheck := core.CheckGen(req.Gen, currentGen)
	notices := d.tasks.DrainNotices()

	if !genCheck.OK {
		route := req.Route
		if route == "" {
			route = "/"
		}
		latestView, viewErr := callClient[contracts.ViewSnapshot](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
			return contracts.RpcDaemonToClient{
				Type:  "vm_view",
				ID:    id,
				Route: route,
			}
		})
		if viewErr != nil {
			return contracts.ApiActResponse{}, viewErr
		}
		normalizeViewSnapshot(&latestView)
		diff, _ := d.cursors.DiffAgainstCursor(slot.taskID, latestView)

		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:           nowISO(),
			TaskID:       slot.taskID,
			Skill:        slot.skill,
			Actor:        contracts.AuditActorAgent,
			BundleSha256: bundleShaOf(skill),
			Kind:         contracts.AuditKindAct,
			Handle:       req.Handle,
			Route:        route,
			GenBefore:    req.Gen,
			GenAfter:     currentGen,
			Status:       409,
			Quiet:        false,
			LatencyMs:    math.Round(float64(time.Since(start).Milliseconds())),
		})

		viewCopy := latestView
		return contracts.ApiActResponse{
			OK:            false,
			Status:        409,
			TaskID:        slot.taskID,
			Skill:         slot.skill,
			ExpectedGen:   genCheck.ExpectedGen,
			CurrentGen:    genCheck.CurrentGen,
			Diff:          diff,
			ViewSnap:      &viewCopy,
			Notices:       notices,
			JournalInvite: d.observeAgentAct(ctx, slot, req.Handle, 409),
		}, nil
	}

	lookupRoute := req.Route
	if lookupRoute == "" {
		if snap, ok := d.tasks.Get(slot.taskID); ok && snap.Route != "" {
			lookupRoute = snap.Route
		} else {
			lookupRoute = "/"
		}
	}
	var offeredPtr *bool
	var handleHasParamsPtr *bool
	if cursor, ok := d.cursors.Get(slot.taskID, lookupRoute); ok {
		found := false
		hasParams := false
		for _, h := range cursor.LastView.Handles {
			if h.Name == req.Handle {
				found = true
				hasParams = len(h.Params) > 0
				break
			}
		}
		offeredPtr = &found
		if found {
			handleHasParamsPtr = &hasParams
		}
	}

	result, err := callClient[contracts.ActResult](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{
			Type:    "vm_act",
			ID:      id,
			Handle:  req.Handle,
			Payload: req.Payload,
			Route:   req.Route,
		}
	})
	if err != nil {
		return contracts.ApiActResponse{}, err
	}

	if !result.OK {
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:              nowISO(),
			TaskID:          slot.taskID,
			Skill:           slot.skill,
			Actor:           contracts.AuditActorAgent,
			BundleSha256:    bundleShaOf(skill),
			Kind:            contracts.AuditKindAct,
			Handle:          req.Handle,
			Route:           lookupRoute,
			GenBefore:       currentGen,
			GenAfter:        currentGen,
			Status:          422,
			Quiet:           false,
			Offered:         offeredPtr,
			HandleHasParams: handleHasParamsPtr,
			Reason:          result.Reason,
			LatencyMs:       math.Round(float64(time.Since(start).Milliseconds())),
		})

		return contracts.ApiActResponse{
			OK:            false,
			Status:        422,
			TaskID:        slot.taskID,
			Skill:         slot.skill,
			Gen:           currentGen,
			Reason:        result.Reason,
			Notices:       notices,
			JournalInvite: d.observeAgentAct(ctx, slot, req.Handle, 422),
		}, nil
	}

	genAfter := currentGen
	if !result.Quiet {
		nextGen, advErr := d.tasks.AdvanceGen(slot.taskID)
		if advErr != nil {
			return contracts.ApiActResponse{}, advErr
		}
		genAfter = nextGen
		if saveErr := d.persistCheckpoint(ctx, slot, leader, genAfter); saveErr != nil {
			return contracts.ApiActResponse{}, saveErr
		}
		d.emitStudioEvent(contracts.StudioEventTasksChanged, map[string]any{"taskId": slot.taskID})
	}

	targetRoute := result.Route
	if targetRoute == "" {
		targetRoute = req.Route
	}
	if targetRoute == "" {
		targetRoute = "/"
	}
	d.tasks.SetRoute(slot.taskID, targetRoute)

	updatedView, err := callClient[contracts.ViewSnapshot](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{
			Type:  "vm_view",
			ID:    id,
			Route: targetRoute,
		}
	})
	if err != nil {
		return contracts.ApiActResponse{}, err
	}
	normalizeViewSnapshot(&updatedView)
	slot.setTitle(updatedView.Title)
	if updatedView.Route == "" {
		updatedView.Route = targetRoute
	}

	read := d.cursors.Read(slot.taskID, updatedView, genAfter, false)
	updatedViewBytes := jsonByteLength(updatedView)
	updatedDiffBytes := 0
	if read.Kind == contracts.ViewReadKindDiff {
		updatedDiffBytes = jsonByteLength(read)
	}
	emptyDiff := !result.Quiet && read.Kind == contracts.ViewReadKindUnchanged
	emptySummary := strings.TrimSpace(result.Summary) == ""

	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:              nowISO(),
		TaskID:          slot.taskID,
		Skill:           slot.skill,
		Actor:           contracts.AuditActorAgent,
		BundleSha256:    bundleShaOf(skill),
		Kind:            contracts.AuditKindAct,
		Handle:          req.Handle,
		Route:           targetRoute,
		GenBefore:       currentGen,
		GenAfter:        genAfter,
		Status:          200,
		Quiet:           result.Quiet,
		Offered:         offeredPtr,
		HandleHasParams: handleHasParamsPtr,
		EmptySummary:    emptySummary,
		EmptyDiff:       emptyDiff,
		ViewBytes:       updatedViewBytes,
		DiffBytes:       updatedDiffBytes,
		LatencyMs:       math.Round(float64(time.Since(start).Milliseconds())),
	})
	d.observeAgentAct(ctx, slot, req.Handle, 200)

	d.pushViewToFollowers(slot, genAfter, updatedView, "")

	readCopy := read
	return contracts.ApiActResponse{
		OK:      true,
		Status:  200,
		TaskID:  slot.taskID,
		Skill:   slot.skill,
		Gen:     genAfter,
		Quiet:   result.Quiet,
		Route:   result.Route,
		Summary: result.Summary,
		Notices: notices,
		View:    &readCopy,
	}, nil
}

// PerformBatch executes a sequence of view and act steps, halting on first refusal, conflict, or error.
func (d *Daemon) PerformBatch(ctx context.Context, req contracts.ApiBatchRequest) contracts.ApiBatchResponse {
	if ctx == nil {
		ctx = context.Background()
	}

	results := make([]contracts.ApiBatchStepResult, 0, len(req.Steps))
	allNotices := make([]contracts.TaskNotice, 0)
	expectedGenByTask := make(map[string]int)

	if req.StartGen != nil && len(req.Steps) > 0 {
		firstTarget := req.Steps[0].TaskID
		if _, _, resolvedID, resolveErr := d.resolveTaskTarget(ctx, firstTarget, req.ProjectDir, false); resolveErr == nil && resolvedID != "" {
			firstTarget = resolvedID
		}
		expectedGenByTask[firstTarget] = *req.StartGen
	}

	ok := true

	for i, step := range req.Steps {
		targetID := step.TaskID
		if _, _, resolvedID, resolveErr := d.resolveTaskTarget(ctx, step.TaskID, req.ProjectDir, false); resolveErr == nil && resolvedID != "" {
			targetID = resolvedID
		}

		if step.Kind == "view" {
			res, err := d.PerformView(ctx, contracts.ApiViewRequest{
				TaskID:     targetID,
				Route:      step.Route,
				Full:       step.Full,
				ProjectDir: req.ProjectDir,
			})
			if err != nil {
				ok = false
				results = append(results, contracts.ApiBatchStepResult{
					Index:  i,
					Step:   step,
					OK:     false,
					Status: 500,
					Error: &contracts.SurfaceErrorShape{
						Code:    contracts.E_INTERNAL,
						Message: err.Error(),
					},
				})
				break
			}
			allNotices = append(allNotices, res.Notices...)
			expectedGenByTask[res.TaskID] = res.Result.Gen
			genVal := res.Result.Gen
			viewVal := res.Result
			results = append(results, contracts.ApiBatchStepResult{
				Index:  i,
				Step:   step,
				OK:     true,
				Status: 200,
				Gen:    &genVal,
				View:   &viewVal,
			})
			continue
		}

		expectedGen, hasExpected := expectedGenByTask[targetID]
		if !hasExpected {
			if req.StartGen != nil {
				expectedGen = *req.StartGen
			} else if snap, found := d.tasks.Get(targetID); found {
				expectedGen = snap.Gen
			} else if saved, loadErr := d.saves.Load(ctx, targetID); loadErr == nil && saved != nil {
				expectedGen = saved.Gen
			}
		}

		res, err := d.PerformAct(ctx, contracts.ApiActRequest{
			TaskID:     targetID,
			Handle:     step.Handle,
			Payload:    step.Payload,
			Gen:        expectedGen,
			Route:      step.Route,
			ProjectDir: req.ProjectDir,
		})
		if err != nil {
			ok = false
			results = append(results, contracts.ApiBatchStepResult{
				Index:  i,
				Step:   step,
				OK:     false,
				Status: 500,
				Error: &contracts.SurfaceErrorShape{
					Code:    contracts.E_INTERNAL,
					Message: err.Error(),
				},
			})
			break
		}
		allNotices = append(allNotices, res.Notices...)
		actCopy := res

		if res.OK {
			expectedGenByTask[res.TaskID] = res.Gen
			genVal := res.Gen
			results = append(results, contracts.ApiBatchStepResult{
				Index:  i,
				Step:   step,
				OK:     true,
				Status: 200,
				Gen:    &genVal,
				Act:    &actCopy,
			})
		} else {
			ok = false
			genVal := res.Gen
			if res.Status == 409 {
				genVal = res.CurrentGen
			}
			results = append(results, contracts.ApiBatchStepResult{
				Index:  i,
				Step:   step,
				OK:     false,
				Status: res.Status,
				Gen:    &genVal,
				Act:    &actCopy,
			})
			break
		}
	}

	return contracts.ApiBatchResponse{
		OK:      ok,
		Notices: allNotices,
		Results: results,
	}
}

// --- Skills, Tasks, Permissions ---

func (d *Daemon) resolveProjectDirFromParams(ctx context.Context, projectSlug, projectDir string) string {
	if strings.TrimSpace(projectDir) != "" {
		return absCleanPath(strings.TrimSpace(projectDir))
	}
	if strings.TrimSpace(projectSlug) != "" {
		if rec, err := d.projects.GetBySlug(ctx, strings.TrimSpace(projectSlug)); err == nil && rec != nil {
			return rec.Path
		}
	}
	return ""
}

// ListSkills returns discovered skills enriched with 3-layer permission status.
func (d *Daemon) ListSkills(ctx context.Context, projectDir, scope string) (contracts.ApiSkillsResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	discovered, err := d.registry.Discover(ctx, projectDir)
	if err != nil {
		return contracts.ApiSkillsResponse{}, err
	}
	userPerms, err := d.permissions.LoadLayer(ctx, contracts.LayerUser, "")
	if err != nil {
		return contracts.ApiSkillsResponse{}, err
	}
	projectPerms, err := d.permissions.LoadLayer(ctx, contracts.LayerProject, projectDir)
	if err != nil {
		return contracts.ApiSkillsResponse{}, err
	}
	localPerms, err := d.permissions.LoadLayer(ctx, contracts.LayerLocal, projectDir)
	if err != nil {
		return contracts.ApiSkillsResponse{}, err
	}

	skills := make([]contracts.ApiSkillSummary, 0, len(discovered))
	for _, skill := range discovered {
		if scope == "user" && skill.Source != contracts.SkillSourceGlobal {
			continue
		}
		if scope == "project" && skill.Source != contracts.SkillSourceProject {
			continue
		}

		resolved := core.ResolveSkillPermission(skill.Name, skill.Source, core.PermissionLayerInputs{
			User:    &userPerms,
			Project: &projectPerms,
			Local:   &localPerms,
		})

		grantStatus := contracts.GrantStatusNone
		if resolved.Grant != nil {
			if resolved.Grant.BundleSha256 == skill.BundleSha256 {
				grantStatus = contracts.GrantStatusGranted
			} else {
				grantStatus = contracts.GrantStatusStale
			}
		}

		var caps contracts.CapabilityDeclarations
		if skill.Manifest.Capabilities != nil {
			caps = *skill.Manifest.Capabilities
		}

		summary := contracts.ApiSkillSummary{
			Name:           skill.Name,
			Description:    skill.Manifest.Description,
			Version:        skill.Manifest.Version,
			Source:         skill.Source,
			Mode:           skill.Mode,
			HasUI:          skill.UIPath != "",
			HasSettings:    skill.Manifest.Settings && skill.UIPath != "",
			BundleSha256:   skill.BundleSha256,
			Capabilities:   caps,
			GrantStatus:    grantStatus,
			GrantLayer:     resolved.EffectiveLayer,
			RevokedLocally: resolved.RevokedLocally,
		}
		if len(resolved.ByLayer) > 0 {
			summary.ByLayer = resolved.ByLayer
		}
		if resolved.Grant != nil {
			summary.GrantedAt = resolved.Grant.GrantedAt
			summary.GrantedSha256 = resolved.Grant.BundleSha256
			grantedCaps := resolved.Grant.Capabilities
			summary.GrantedCapabilities = &grantedCaps
		}

		skills = append(skills, summary)
	}

	return contracts.ApiSkillsResponse{Skills: skills}, nil
}

// ListTasks lists live (and optionally closed/saved) tasks along with queued human-first notices.
func (d *Daemon) ListTasks(ctx context.Context, includeClosed, drainNotices bool) (contracts.ApiTasksResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	savedList, err := d.saves.List(ctx)
	if err != nil {
		return contracts.ApiTasksResponse{}, err
	}

	savedByTask := make(map[string]contracts.SaveEnvelope, len(savedList))
	for _, env := range savedList {
		savedByTask[env.TaskID] = env
	}

	byID := make(map[string]contracts.ApiTaskSummary)
	port := d.Port()
	openSet := d.openTaskIDSet()

	for _, snap := range d.tasks.List(includeClosed) {
		savedEnv, hasSave := savedByTask[snap.TaskID]
		title := savedEnv.Title
		if slot := d.getSlot(snap.TaskID); slot != nil {
			if liveTitle := slot.getTitle(); liveTitle != "" {
				title = liveTitle
			}
		}
		snapCount, _ := d.snapshots.Count(ctx, snap.TaskID)
		_, isOpen := openSet[snap.TaskID]
		byID[snap.TaskID] = contracts.ApiTaskSummary{
			TaskID:        snap.TaskID,
			Skill:         snap.Skill,
			Title:         title,
			ProjectDir:    snap.ProjectDir,
			Runtime:       snap.Runtime,
			Open:          isOpen,
			Gen:           snap.Gen,
			Route:         snap.Route,
			URL:           fmt.Sprintf("http://%s.%s.localhost:%d/", snap.Skill, snap.TaskID, port),
			StudioURL:     fmt.Sprintf("http://localhost:%d/tasks/%s", port, url.PathEscape(snap.TaskID)),
			UpdatedAt:     snap.UpdatedAt,
			HasSave:       hasSave,
			SnapshotCount: snapCount,
		}
	}

	if includeClosed {
		for _, rec := range d.snapshotOpenTasks() {
			if existing, exists := byID[rec.TaskID]; exists {
				existing.Open = true
				byID[rec.TaskID] = existing
				continue
			}
			savedEnv, hasSave := savedByTask[rec.TaskID]
			title := rec.Title
			projectDir := rec.ProjectDir
			gen := 0
			updatedAt := rec.OpenedAt
			if hasSave {
				if savedEnv.Title != "" {
					title = savedEnv.Title
				}
				if savedEnv.ProjectDir != "" {
					projectDir = savedEnv.ProjectDir
				}
				gen = savedEnv.Gen
				if savedEnv.SavedAt != "" {
					updatedAt = savedEnv.SavedAt
				}
			}
			snapCount, _ := d.snapshots.Count(ctx, rec.TaskID)
			byID[rec.TaskID] = contracts.ApiTaskSummary{
				TaskID:        rec.TaskID,
				Skill:         rec.Skill,
				Title:         title,
				ProjectDir:    projectDir,
				Runtime:       contracts.TaskRuntimeClosed,
				Open:          true,
				Gen:           gen,
				Route:         "/",
				URL:           fmt.Sprintf("http://%s.%s.localhost:%d/", rec.Skill, rec.TaskID, port),
				StudioURL:     fmt.Sprintf("http://localhost:%d/tasks/%s", port, url.PathEscape(rec.TaskID)),
				UpdatedAt:     updatedAt,
				HasSave:       hasSave,
				SnapshotCount: snapCount,
			}
		}

		for _, env := range savedList {
			if _, exists := byID[env.TaskID]; !exists {
				snapCount, _ := d.snapshots.Count(ctx, env.TaskID)
				byID[env.TaskID] = contracts.ApiTaskSummary{
					TaskID:        env.TaskID,
					Skill:         env.Skill,
					Title:         env.Title,
					ProjectDir:    env.ProjectDir,
					Runtime:       contracts.TaskRuntimeClosed,
					Gen:           env.Gen,
					Route:         "/",
					URL:           fmt.Sprintf("http://%s.%s.localhost:%d/", env.Skill, env.TaskID, port),
					StudioURL:     fmt.Sprintf("http://localhost:%d/tasks/%s", port, url.PathEscape(env.TaskID)),
					UpdatedAt:     env.SavedAt,
					HasSave:       true,
					SnapshotCount: snapCount,
				}
			}
		}
	}

	tasks := make([]contracts.ApiTaskSummary, 0, len(byID))
	for _, p := range byID {
		tasks = append(tasks, p)
	}
	sort.Slice(tasks, func(i, j int) bool {
		if tasks[i].UpdatedAt != tasks[j].UpdatedAt {
			return tasks[i].UpdatedAt > tasks[j].UpdatedAt
		}
		return tasks[i].TaskID < tasks[j].TaskID
	})

	var notices []contracts.TaskNotice
	if drainNotices {
		notices = d.tasks.DrainNotices()
	} else {
		notices = d.tasks.PeekNotices()
	}

	return contracts.ApiTasksResponse{
		Notices: notices,
		Tasks:   tasks,
	}, nil
}

// PermitSkill approves a SHA-256-pinned capability grant for a skill in the appropriate config layer.
func (d *Daemon) PermitSkill(ctx context.Context, req contracts.ApiPermitRequest) (contracts.ApiPermitResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	d.invalidateSkillRegistryCache()

	resolvedDir := d.resolveProjectDirFromParams(ctx, req.Project, req.ProjectDir)
	if resolvedDir == "" {
		resolvedDir = d.defaultProjectDir
	}

	skill, err := d.resolveSkillForRuntime(ctx, resolvedDir, req.Skill)
	if err != nil {
		return contracts.ApiPermitResponse{}, err
	}
	if skill == nil {
		return contracts.ApiPermitResponse{}, fmt.Errorf(`Skill "%s" not found in %s`, req.Skill, resolvedDir)
	}

	targetLayer := contracts.LayerLocal
	if skill.Source == contracts.SkillSourceGlobal {
		targetLayer = contracts.LayerUser
	} else if req.Layer == contracts.LayerProject || req.Layer == contracts.LayerLocal {
		targetLayer = req.Layer
	}

	if targetLayer == contracts.LayerProject && skill.Mode == contracts.SkillBundleDev {
		return contracts.ApiPermitResponse{}, fmt.Errorf(
			`Cannot save unpinned dev-mode grant for "%s" to git-tracked project permissions. Pack the task first or approve in the Local layer.`,
			skill.Name,
		)
	}

	var caps contracts.CapabilityDeclarations
	if req.Capabilities != nil {
		caps = *req.Capabilities
	} else if skill.Manifest.Capabilities != nil {
		caps = *skill.Manifest.Capabilities
	}

	grantedAt := nowISO()
	grant := contracts.PermissionGrant{
		BundleSha256: skill.BundleSha256,
		GrantedAt:    grantedAt,
		Mode:         skill.Mode,
		Capabilities: caps,
	}
	if skill.Mode == contracts.SkillBundleDev {
		grant.WorkspaceRoot = resolvedDir
	}

	if err := d.permissions.SetLayerGrant(ctx, targetLayer, skill.Name, grant, resolvedDir); err != nil {
		return contracts.ApiPermitResponse{}, err
	}

	if targetLayer == contracts.LayerProject {
		if localData, loadErr := d.permissions.LoadLayer(ctx, contracts.LayerLocal, resolvedDir); loadErr == nil {
			if localGrant, exists := localData.Grants[skill.Name]; exists && localGrant.Revoked {
				_ = d.permissions.DeleteLayerGrant(ctx, contracts.LayerLocal, skill.Name, resolvedDir)
			}
		}
	}

	d.clearPermissionAlerts(skill.Name)
	d.emitStudioEvent(contracts.StudioEventPermissionsChanged, map[string]any{
		"skill": skill.Name,
		"layer": targetLayer,
	})

	return contracts.ApiPermitResponse{
		Skill:        skill.Name,
		BundleSha256: skill.BundleSha256,
		Mode:         skill.Mode,
		Layer:        targetLayer,
		Capabilities: caps,
		GrantedAt:    grantedAt,
	}, nil
}

// RevokeSkill revokes a skill grant or writes a local revocation tombstone when overriding a git-tracked project grant.
func (d *Daemon) RevokeSkill(ctx context.Context, req contracts.ApiRevokeRequest) (contracts.ApiRevokeResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	resolvedDir := d.resolveProjectDirFromParams(ctx, req.Project, req.ProjectDir)
	targetLayer := req.Layer
	if targetLayer == "" {
		if resolvedDir != "" {
			targetLayer = contracts.LayerLocal
		} else {
			targetLayer = contracts.LayerUser
		}
	}

	switch {
	case targetLayer == contracts.LayerUser || resolvedDir == "":
		if err := d.permissions.DeleteLayerGrant(ctx, contracts.LayerUser, req.Skill, ""); err != nil {
			return contracts.ApiRevokeResponse{}, err
		}
	case targetLayer == contracts.LayerProject:
		if err := d.permissions.DeleteLayerGrant(ctx, contracts.LayerProject, req.Skill, resolvedDir); err != nil {
			return contracts.ApiRevokeResponse{}, err
		}
	default:
		if req.ResetLocal {
			if err := d.permissions.DeleteLayerGrant(ctx, contracts.LayerLocal, req.Skill, resolvedDir); err != nil {
				return contracts.ApiRevokeResponse{}, err
			}
		} else {
			tracked, err := d.permissions.LoadLayer(ctx, contracts.LayerProject, resolvedDir)
			if err != nil {
				return contracts.ApiRevokeResponse{}, err
			}
			if trackedGrant, exists := tracked.Grants[req.Skill]; exists && !trackedGrant.Revoked {
				tombstone := trackedGrant
				tombstone.GrantedAt = nowISO()
				tombstone.Revoked = true
				if err := d.permissions.SetLayerGrant(ctx, contracts.LayerLocal, req.Skill, tombstone, resolvedDir); err != nil {
					return contracts.ApiRevokeResponse{}, err
				}
			} else {
				if err := d.permissions.DeleteLayerGrant(ctx, contracts.LayerLocal, req.Skill, resolvedDir); err != nil {
					return contracts.ApiRevokeResponse{}, err
				}
			}
		}
	}

	d.emitStudioEvent(contracts.StudioEventPermissionsChanged, map[string]any{
		"skill": req.Skill,
		"layer": targetLayer,
	})

	return contracts.ApiRevokeResponse{
		OK:    true,
		Skill: req.Skill,
		Layer: targetLayer,
	}, nil
}

// ListPermissions returns skills with effective grants, backing layer files, and pending denied alerts.
func (d *Daemon) ListPermissions(ctx context.Context, projectDir string, opts ListPermissionsOptions) (contracts.ApiPermissionsResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	scope := opts.Scope
	if scope == "" && opts.ProjectSlug != "" {
		scope = "project"
	}

	skillsRes, err := d.ListSkills(ctx, projectDir, scope)
	if err != nil {
		return contracts.ApiPermissionsResponse{}, err
	}

	absProj := absCleanPath(projectDir)
	d.pendingMu.RLock()
	pending := make([]contracts.PendingPermissionAlert, 0, len(d.pendingPermissions))
	for _, alert := range d.pendingPermissions {
		if scope == "user" {
			if alert.Source != contracts.SkillSourceGlobal {
				continue
			}
		} else if scope == "project" {
			if alert.Source == contracts.SkillSourceGlobal {
				continue
			}
			if alert.ProjectDir != "" && absCleanPath(alert.ProjectDir) != absProj {
				continue
			}
		}
		pending = append(pending, alert)
	}
	d.pendingMu.RUnlock()

	filesProject := projectDir
	if scope == "user" {
		filesProject = ""
	}
	allFiles := d.permissions.LayerFiles(filesProject)
	var files *contracts.PermissionLayerFiles
	switch scope {
	case "user":
		files = &contracts.PermissionLayerFiles{User: allFiles.User}
	case "project":
		files = &contracts.PermissionLayerFiles{Project: allFiles.Project, Local: allFiles.Local}
	default:
		files = &contracts.PermissionLayerFiles{User: allFiles.User, Project: allFiles.Project, Local: allFiles.Local}
	}

	return contracts.ApiPermissionsResponse{
		Scope:       scope,
		ProjectSlug: opts.ProjectSlug,
		Files:       files,
		Skills:      skillsRes.Skills,
		Pending:     pending,
	}, nil
}

// --- Audit & Diagnostics ---

// GetLayeredAuditSettings merges user, project, and local audit settings layers.
func (d *Daemon) GetLayeredAuditSettings(ctx context.Context, projectDir string) (contracts.LayeredAuditSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	user, err := d.auditSettings.LoadLayer(ctx, contracts.LayerUser, "")
	if err != nil {
		return contracts.LayeredAuditSettings{}, err
	}
	inputs := core.AuditSettingsLayerInputs{User: &user}
	if projectDir != "" {
		if proj, pErr := d.auditSettings.LoadLayer(ctx, contracts.LayerProject, projectDir); pErr == nil {
			inputs.Project = &proj
		}
		if loc, lErr := d.auditSettings.LoadLayer(ctx, contracts.LayerLocal, projectDir); lErr == nil {
			inputs.Local = &loc
		}
	}
	return core.MergeAuditSettingsLayers(inputs, d.auditSettings.LayerFiles(projectDir)), nil
}

// UpdateAuditSettings updates or resets a config layer of audit settings.
func (d *Daemon) UpdateAuditSettings(ctx context.Context, req contracts.ApiAuditSettingsPatchRequest) (contracts.LayeredAuditSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	resolvedDir := d.resolveProjectDirFromParams(ctx, req.Project, req.ProjectDir)
	layer := req.Layer
	if layer == "" {
		if resolvedDir != "" {
			layer = contracts.LayerLocal
		} else {
			layer = contracts.LayerUser
		}
	}
	if layer != contracts.LayerUser && resolvedDir == "" {
		return contracts.LayeredAuditSettings{}, fmt.Errorf(`Project is required to update "%s" audit settings`, layer)
	}

	if req.Reset {
		if _, err := d.auditSettings.ResetLayer(ctx, layer, resolvedDir); err != nil {
			return contracts.LayeredAuditSettings{}, err
		}
	} else {
		if _, err := d.auditSettings.PatchLayer(ctx, layer, req.AuditSettingsPatch, resolvedDir); err != nil {
			return contracts.LayeredAuditSettings{}, err
		}
	}

	updated, err := d.GetLayeredAuditSettings(ctx, resolvedDir)
	if err != nil {
		return contracts.LayeredAuditSettings{}, err
	}

	d.emitStudioEvent(contracts.StudioEventAuditEvent, contracts.AuditEvent{
		TS:     nowISO(),
		TaskID: "studio",
		Skill:  "babavoss",
		Actor:  contracts.AuditActorPerson,
		Kind:   contracts.AuditKindTask,
		From:   contracts.TaskStateClosed,
		To:     contracts.TaskStateClosed,
		Reason: "closed",
	})
	return updated, nil
}

func thresholdsToPatch(t contracts.DiagnosticThresholds) *contracts.DiagnosticThresholdsPatch {
	f := func(v int) *float64 {
		x := float64(v)
		return &x
	}
	return &contracts.DiagnosticThresholdsPatch{
		MaxViewBytes:        f(t.MaxViewBytes),
		RefusalLoopCount:    f(t.RefusalLoopCount),
		ConflictChurnCount:  f(t.ConflictChurnCount),
		SlowViewMs:          f(t.SlowViewMs),
		SlowActMs:           f(t.SlowActMs),
		SlowSyscallMs:       f(t.SlowSyscallMs),
		CapabilityDenyCount: f(t.CapabilityDenyCount),
	}
}

// ReadAudit reads and filters audit events and computes the self-diagnostics report.
func (d *Daemon) ReadAudit(ctx context.Context, opts ReadAuditOptions) (contracts.ApiAuditResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	rawEvents, err := d.audit.Read(ctx, opts.TaskID)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}

	scope := opts.Scope
	if scope == "" {
		if opts.ProjectDir != "" {
			scope = "project"
		} else {
			scope = "all"
		}
	}
	targetProjectDir := ""
	if opts.ProjectDir != "" {
		targetProjectDir = absCleanPath(opts.ProjectDir)
	}

	events := make([]contracts.AuditEvent, 0, len(rawEvents))
	for _, ev := range rawEvents {
		if opts.Skill != "" && ev.Skill != opts.Skill {
			continue
		}
		if scope == "user" {
			if ev.Scope != "user" {
				continue
			}
		} else if scope == "project" && targetProjectDir != "" {
			if ev.ProjectDir == "" || absCleanPath(ev.ProjectDir) != targetProjectDir {
				continue
			}
		}
		events = append(events, ev)
	}

	auditProjectDir := ""
	if scope == "project" {
		auditProjectDir = targetProjectDir
	}
	auditSettings, err := d.GetLayeredAuditSettings(ctx, auditProjectDir)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}

	var perms contracts.PermissionStoreData
	if scope == "project" && targetProjectDir != "" {
		projPerms, _ := d.permissions.LoadLayer(ctx, contracts.LayerProject, targetProjectDir)
		locPerms, _ := d.permissions.LoadLayer(ctx, contracts.LayerLocal, targetProjectDir)
		perms = core.MergePermissionStoreData(contracts.SkillSourceProject, core.PermissionLayerInputs{
			Project: &projPerms,
			Local:   &locPerms,
		})
	} else {
		perms, _ = d.permissions.Load(ctx)
	}

	report := core.AnalyzeAuditEvents(events, core.DiagnoseOptions{
		Permissions: &perms,
		Thresholds:  thresholdsToPatch(auditSettings.Effective.Thresholds),
	})

	// The journal rides along with its skill's audit: telemetry says what went wrong, the journal says why.
	journal, err := d.readJournalEntries(ctx, auditProjectDir, opts.Skill, opts.TaskID)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}

	return contracts.ApiAuditResponse{
		TaskID:      opts.TaskID,
		Skill:       opts.Skill,
		Scope:       scope,
		ProjectSlug: opts.ProjectSlug,
		Events:      events,
		Journal:     journal,
		Report:      report,
		Settings:    &auditSettings,
	}, nil
}

// Diagnose runs self-diagnostics over audit events (globally or for a single taskId).
func (d *Daemon) Diagnose(ctx context.Context, taskID string) (contracts.ApiDiagnoseResponse, error) {
	res, err := d.ReadAudit(ctx, ReadAuditOptions{TaskID: taskID})
	if err != nil {
		return contracts.ApiDiagnoseResponse{}, err
	}
	return contracts.ApiDiagnoseResponse{
		TaskID: taskID,
		Report: res.Report,
	}, nil
}

// --- Settings ---

// GetLayeredSettings merges user, project, and local Studio settings layers with provenance.
func (d *Daemon) GetLayeredSettings(ctx context.Context, projectDir string) (contracts.LayeredSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	files := d.settings.LayerFiles(projectDir)
	user, err := d.settings.LoadLayer(ctx, contracts.LayerUser, "")
	if err != nil {
		return contracts.LayeredSettingsSnapshot{}, err
	}
	inputs := core.SettingsLayerInputs{User: &user}
	if projectDir != "" {
		if proj, pErr := d.settings.LoadLayer(ctx, contracts.LayerProject, projectDir); pErr == nil {
			inputs.Project = &proj
		}
		if loc, lErr := d.settings.LoadLayer(ctx, contracts.LayerLocal, projectDir); lErr == nil {
			inputs.Local = &loc
		}
	}
	return core.MergeSettingsLayers(inputs, files), nil
}

// GetSettings returns the effective StudioSettings (optionally merged for projectDir).
func (d *Daemon) GetSettings(ctx context.Context, projectDir string) (contracts.StudioSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if projectDir == "" {
		return d.settings.Load(ctx)
	}
	layered, err := d.GetLayeredSettings(ctx, projectDir)
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}
	return layered.Effective, nil
}

func (d *Daemon) pushAppearanceToSlots(settings contracts.StudioSettings, onlyProjectDir string) {
	target := ""
	if onlyProjectDir != "" {
		target = absCleanPath(onlyProjectDir)
	}

	d.slotsMu.RLock()
	slots := make([]*taskRuntimeSlot, 0, len(d.slots))
	for _, s := range d.slots {
		slots = append(slots, s)
	}
	d.slotsMu.RUnlock()

	settingsCopy := settings
	for _, slot := range slots {
		if target != "" && absCleanPath(slot.getProjectDir()) != target {
			continue
		}
		slot.mu.Lock()
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			if c.role == contracts.ClientRoleBrowser {
				clients = append(clients, c)
			}
		}
		slot.mu.Unlock()

		for _, c := range clients {
			c.send(contracts.RpcDaemonToClient{
				Type:     "appearance_push",
				Settings: &settingsCopy,
			})
		}
	}

	d.settingsClientsMu.Lock()
	scList := make([]*settingsSocketClient, 0, len(d.settingsClients))
	for _, sc := range d.settingsClients {
		if target != "" && absCleanPath(sc.projectDir) != target {
			continue
		}
		scList = append(scList, sc)
	}
	d.settingsClientsMu.Unlock()

	for _, sc := range scList {
		sc.send(contracts.RpcDaemonToClient{
			Type:     "appearance_push",
			Settings: &settingsCopy,
		})
	}
}

func (d *Daemon) reloadSettingsClients(skill string) {
	d.settingsClientsMu.Lock()
	targets := make([]*settingsSocketClient, 0)
	for _, sc := range d.settingsClients {
		if sc.skill == skill {
			targets = append(targets, sc)
		}
	}
	d.settingsClientsMu.Unlock()

	for _, sc := range targets {
		sc.send(contracts.RpcDaemonToClient{Type: "reload"})
	}
}

// GetLayeredSkillSettings merges per-skill settings in user -> project -> local order with provenance.
func (d *Daemon) GetLayeredSkillSettings(ctx context.Context, skill, projectDir string) (contracts.LayeredSkillSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if !core.IsValidSlug(skill) {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf("invalid skill name %q", skill)
	}
	files := d.settings.LayerFiles(projectDir)
	user, err := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerUser, "")
	if err != nil {
		return contracts.LayeredSkillSettingsSnapshot{}, err
	}
	inputs := core.SkillSettingsLayerInputs{User: user}
	if projectDir != "" {
		if proj, pErr := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerProject, projectDir); pErr == nil && proj != nil {
			inputs.Project = proj
		}
		if loc, lErr := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerLocal, projectDir); lErr == nil && loc != nil {
			inputs.Local = loc
		}
	}
	return core.MergeSkillSettingsLayers(skill, inputs, files), nil
}

func (d *Daemon) pushSkillSettings(ctx context.Context, skill, onlyProjectDir string) {
	target := ""
	if onlyProjectDir != "" {
		target = absCleanPath(onlyProjectDir)
	}

	d.slotsMu.RLock()
	slots := make([]*taskRuntimeSlot, 0, len(d.slots))
	for _, s := range d.slots {
		if s.skill == skill {
			slots = append(slots, s)
		}
	}
	d.slotsMu.RUnlock()

	cache := make(map[string]contracts.LayeredSkillSettingsSnapshot)
	resolveFor := func(dir string) (contracts.LayeredSkillSettingsSnapshot, bool) {
		key := ""
		if dir != "" {
			key = absCleanPath(dir)
		}
		if snap, ok := cache[key]; ok {
			return snap, true
		}
		snap, err := d.GetLayeredSkillSettings(ctx, skill, key)
		if err != nil {
			return contracts.LayeredSkillSettingsSnapshot{}, false
		}
		cache[key] = snap
		return snap, true
	}

	for _, slot := range slots {
		slotDir := slot.getProjectDir()
		normDir := ""
		if slotDir != "" {
			normDir = absCleanPath(slotDir)
		}
		if target != "" && normDir != target {
			continue
		}
		snap, ok := resolveFor(normDir)
		if !ok {
			continue
		}
		slot.mu.Lock()
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			if c.role == contracts.ClientRoleBrowser {
				clients = append(clients, c)
			}
		}
		slot.mu.Unlock()
		snapCopy := snap
		for _, c := range clients {
			c.send(contracts.RpcDaemonToClient{
				Type:          "skill_settings_push",
				SkillSettings: &snapCopy,
			})
		}
	}

	d.settingsClientsMu.Lock()
	scList := make([]*settingsSocketClient, 0, len(d.settingsClients))
	for _, sc := range d.settingsClients {
		if sc.skill == skill {
			scList = append(scList, sc)
		}
	}
	d.settingsClientsMu.Unlock()

	for _, sc := range scList {
		normDir := ""
		if sc.projectDir != "" {
			normDir = absCleanPath(sc.projectDir)
		}
		if target != "" && normDir != target {
			continue
		}
		snap, ok := resolveFor(normDir)
		if !ok {
			continue
		}
		snapCopy := snap
		sc.send(contracts.RpcDaemonToClient{
			Type:          "skill_settings_push",
			SkillSettings: &snapCopy,
		})
	}
}

// UpdateSkillSettings persists per-skill settings changes in the requested layer and pushes live updates to connected tabs/settings frames.
func (d *Daemon) UpdateSkillSettings(ctx context.Context, skill string, req contracts.ApiSkillSettingsPatchRequest) (contracts.LayeredSkillSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if !core.IsValidSlug(skill) {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf("invalid skill name %q", skill)
	}
	resolvedDir := d.resolveProjectDirFromParams(ctx, req.Project, req.ProjectDir)
	layer := req.Layer
	if layer == "" {
		if resolvedDir != "" {
			layer = contracts.LayerLocal
		} else {
			layer = contracts.LayerUser
		}
	}
	if layer != contracts.LayerUser && resolvedDir == "" {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf(`Project is required to update "%s" settings`, layer)
	}

	if req.Reset {
		if _, err := d.settings.ResetSkillLayer(ctx, skill, layer, req.Keys, resolvedDir); err != nil {
			return contracts.LayeredSkillSettingsSnapshot{}, err
		}
	} else if len(req.Values) > 0 {
		if _, err := d.settings.PatchSkillLayer(ctx, skill, layer, req.Values, resolvedDir); err != nil {
			return contracts.LayeredSkillSettingsSnapshot{}, err
		}
	}

	next, err := d.GetLayeredSkillSettings(ctx, skill, resolvedDir)
	if err != nil {
		return contracts.LayeredSkillSettingsSnapshot{}, err
	}
	if layer == contracts.LayerUser {
		d.pushSkillSettings(ctx, skill, "")
	} else {
		d.pushSkillSettings(ctx, skill, resolvedDir)
	}
	d.emitStudioEvent(contracts.StudioEventSettingsChanged, map[string]any{"skill": skill})
	return next, nil
}

func applyPatchInMemory(base contracts.StudioSettings, patch contracts.StudioSettingsPatch) contracts.StudioSettings {
	clean := core.SanitizeSettingsPatch(&patch)
	out := base
	out.SchemaVersion = 1
	if clean.Mode != nil {
		out.Mode = *clean.Mode
	}
	if clean.Theme != nil {
		out.Theme = *clean.Theme
	}
	if clean.Hue != nil {
		out.Hue = *clean.Hue
	}
	if clean.Tint != nil {
		out.Tint = *clean.Tint
	}
	if clean.Vivid != nil {
		out.Vivid = *clean.Vivid
	}
	if clean.Side != nil {
		out.Side = *clean.Side
	}
	if clean.Motion != nil {
		out.Motion = *clean.Motion
	}
	if clean.Scale != nil {
		out.Scale = *clean.Scale
	}
	if clean.Guardrails != nil {
		out.Guardrails = *clean.Guardrails
	}
	if clean.WorkspaceIcon != nil {
		out.WorkspaceIcon = *clean.WorkspaceIcon
	}
	if clean.WorkspaceColor != nil {
		out.WorkspaceColor = *clean.WorkspaceColor
	}
	if clean.WorkspaceIconColor != nil {
		out.WorkspaceIconColor = *clean.WorkspaceIconColor
	}
	return out
}

func isSettingsPatchEmpty(p contracts.StudioSettingsPatch) bool {
	return p.Mode == nil &&
		p.Theme == nil &&
		p.Hue == nil &&
		p.Tint == nil &&
		p.Vivid == nil &&
		p.Side == nil &&
		p.Motion == nil &&
		p.Scale == nil &&
		p.Guardrails == nil &&
		p.WorkspaceIcon == nil &&
		p.WorkspaceColor == nil &&
		p.WorkspaceIconColor == nil
}

// PreviewSettings broadcasts live appearance_push over WS without persisting to disk.
func (d *Daemon) PreviewSettings(ctx context.Context, patch contracts.StudioSettingsPatch, projectDir string) (contracts.StudioSettings, error) {
	current, err := d.GetSettings(ctx, projectDir)
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}
	merged := applyPatchInMemory(current, patch)
	d.pushAppearanceToSlots(merged, projectDir)
	return merged, nil
}

// UpdateSettings persists settings changes in the target layer, pushes appearance_push to browsers, and emits settings_changed SSE.
func (d *Daemon) UpdateSettings(ctx context.Context, req SettingsUpdateRequest) (contracts.StudioSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	resolvedDir := d.resolveProjectDirFromParams(ctx, req.Project, req.ProjectDir)
	layer := req.Layer
	if layer == "" {
		layer = contracts.LayerUser
	}
	if layer != contracts.LayerUser && resolvedDir == "" {
		return contracts.DefaultStudioSettings, fmt.Errorf(`Project is required to update "%s" settings`, layer)
	}

	if req.ResetKeys != nil {
		if _, err := d.settings.ResetLayer(ctx, layer, *req.ResetKeys, resolvedDir); err != nil {
			return contracts.DefaultStudioSettings, err
		}
	}
	if !isSettingsPatchEmpty(req.StudioSettingsPatch) {
		if _, err := d.settings.PatchLayer(ctx, layer, req.StudioSettingsPatch, resolvedDir); err != nil {
			return contracts.DefaultStudioSettings, err
		}
	}

	next, err := d.GetSettings(ctx, resolvedDir)
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}

	if layer == contracts.LayerUser {
		seenDirs := make(map[string]struct{})
		d.slotsMu.RLock()
		for _, s := range d.slots {
			seenDirs[absCleanPath(s.getProjectDir())] = struct{}{}
		}
		d.slotsMu.RUnlock()
		d.settingsClientsMu.Lock()
		for _, sc := range d.settingsClients {
			if sc.projectDir == "" {
				seenDirs[""] = struct{}{}
			} else {
				seenDirs[absCleanPath(sc.projectDir)] = struct{}{}
			}
		}
		d.settingsClientsMu.Unlock()
		for dir := range seenDirs {
			if effectiveForDir, dirErr := d.GetSettings(ctx, dir); dirErr == nil {
				d.pushAppearanceToSlots(effectiveForDir, dir)
			}
		}
	} else {
		d.pushAppearanceToSlots(next, resolvedDir)
	}
	d.emitStudioEvent(contracts.StudioEventSettingsChanged, next)
	return next, nil
}

// --- Projects & Status ---

func (d *Daemon) touchProjectIfDir(ctx context.Context, dir, name string) {
	normalized := absCleanPath(dir)
	info, err := os.Stat(normalized)
	if err != nil || !info.IsDir() {
		return
	}
	existing, _ := d.projects.GetByPath(ctx, normalized)
	if _, err := d.projects.Touch(ctx, normalized, name); err == nil && existing == nil {
		d.emitStudioEvent(contracts.StudioEventProjectsChanged, map[string]any{"path": normalized})
	}
}

func (d *Daemon) resolveRequestProjectDir(ctx context.Context, u *url.URL) string {
	slug := strings.TrimSpace(u.Query().Get("project"))
	if slug != "" {
		if found, err := d.projects.GetBySlug(ctx, slug); err == nil && found != nil {
			return found.Path
		}
	}

	explicitDir := strings.TrimSpace(u.Query().Get("projectDir"))
	if explicitDir != "" {
		resolvedDir := absCleanPath(explicitDir)
		d.touchProjectIfDir(ctx, resolvedDir, "")
		return resolvedDir
	}

	return d.defaultProjectDir
}

// ListProjects returns all registered project workspaces enriched with skill and task counts.
func (d *Daemon) ListProjects(ctx context.Context) (contracts.ApiProjectsResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	records, err := d.projects.List(ctx)
	if err != nil {
		return contracts.ApiProjectsResponse{}, err
	}
	saved, _ := d.saves.List(ctx)
	live := d.tasks.List(false)

	summaries := make([]contracts.ApiProjectSummary, 0, len(records))
	defaultAbs := absCleanPath(d.defaultProjectDir)
	defaultSlug := ""
	homeDir, _ := os.UserHomeDir()

	for _, rec := range records {
		normalized := absCleanPath(rec.Path)
		info, statErr := os.Stat(normalized)
		exists := statErr == nil && info.IsDir()

		skillCount := 0
		if exists {
			if discovered, discErr := d.registry.Discover(ctx, normalized); discErr == nil {
				skillCount = len(discovered)
			}
		}

		openIDs := make(map[string]struct{})
		for _, p := range live {
			if p.Runtime != contracts.TaskRuntimeClosed && absCleanPath(p.ProjectDir) == normalized {
				openIDs[p.TaskID] = struct{}{}
			}
		}
		for _, rec := range d.snapshotOpenTasks() {
			if absCleanPath(rec.ProjectDir) == normalized {
				openIDs[rec.TaskID] = struct{}{}
			}
		}
		openTasks := len(openIDs)
		savedTasks := 0
		for _, s := range saved {
			if absCleanPath(s.ProjectDir) == normalized {
				savedTasks++
			}
		}

		if normalized == defaultAbs {
			defaultSlug = rec.Slug
		}

		var gitMeta fspicker.GitMetadata
		if exists {
			gitMeta = fspicker.InspectGit(normalized)
		}
		var wsIcon, wsColor, wsIconColor string
		if projSettings, err := d.GetSettings(ctx, normalized); err == nil {
			wsIcon = projSettings.WorkspaceIcon
			wsColor = projSettings.WorkspaceColor
			wsIconColor = projSettings.WorkspaceIconColor
		}

		summaries = append(summaries, contracts.ApiProjectSummary{
			ProjectRecord: rec,
			DisplayPath:   fspicker.ShortenHomePath(normalized, homeDir),
			IsGit:         gitMeta.IsGit,
			IsWorktree:    gitMeta.IsWorktree,
			Branch:        gitMeta.Branch,
			RepoRoot:      gitMeta.RepoRoot,
			Icon:          wsIcon,
			IconColor:     wsColor,
			IconFgColor:   wsIconColor,
			Exists:        exists,
			SkillCount:    skillCount,
			OpenTasks:     openTasks,
			SavedTasks:    savedTasks,
		})
	}

	return contracts.ApiProjectsResponse{
		Projects:           summaries,
		DefaultProjectSlug: defaultSlug,
	}, nil
}

// AddProject registers an existing local directory as a project workspace.
func (d *Daemon) AddProject(ctx context.Context, req contracts.ApiAddProjectRequest) (contracts.ApiProjectSummary, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	rawPath := strings.TrimSpace(req.Path)
	if rawPath == "" {
		return contracts.ApiProjectSummary{}, fmt.Errorf("Project directory path is required")
	}

	homeDir, _ := os.UserHomeDir()
	normalized := fspicker.ExpandUserPath(rawPath, homeDir)
	info, err := os.Stat(normalized)
	if err != nil || !info.IsDir() {
		return contracts.ApiProjectSummary{}, fmt.Errorf("Directory not found: %s", normalized)
	}

	rec, err := d.projects.Touch(ctx, normalized, req.Name)
	if err != nil {
		return contracts.ApiProjectSummary{}, err
	}
	d.emitStudioEvent(contracts.StudioEventProjectsChanged, map[string]any{"slug": rec.Slug})

	all, err := d.ListProjects(ctx)
	if err == nil {
		for _, p := range all.Projects {
			if p.Slug == rec.Slug {
				return p, nil
			}
		}
	}

	return contracts.ApiProjectSummary{
		ProjectRecord: rec,
		Exists:        true,
	}, nil
}

// GetStatus returns host daemon status, runtime health metrics, and OS service inspection.
func (d *Daemon) GetStatus(ctx context.Context) (contracts.ApiStatusResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	var svcStatus contracts.ServiceStatus
	if d.customServiceManager == nil {
		d.serviceCacheMu.Lock()
		if !d.cachedServiceAt.IsZero() && time.Since(d.cachedServiceAt) < 5*time.Second {
			svcStatus = d.cachedService
			d.serviceCacheMu.Unlock()
		} else {
			d.serviceCacheMu.Unlock()
			inspected, err := d.getServiceManager().Inspect(ctx)
			if err != nil {
				return contracts.ApiStatusResponse{}, err
			}
			svcStatus = inspected
			d.serviceCacheMu.Lock()
			d.cachedService = inspected
			d.cachedServiceAt = time.Now()
			d.serviceCacheMu.Unlock()
		}
	} else {
		var err error
		svcStatus, err = d.getServiceManager().Inspect(ctx)
		if err != nil {
			return contracts.ApiStatusResponse{}, err
		}
	}

	d.stateMu.RLock()
	startedAt := d.startedAt
	d.stateMu.RUnlock()

	uptimeMs := int64(0)
	if !startedAt.IsZero() {
		uptimeMs = max(0, time.Since(startedAt).Milliseconds())
	}

	return contracts.ApiStatusResponse{
		PID:             os.Getpid(),
		Port:            d.Port(),
		Version:         DaemonVersion,
		Home:            d.paths.Root,
		UptimeMs:        uptimeMs,
		HeadlessBackend: d.headless.Name(),
		Mode:            d.mode,
		Service:         svcStatus,
		Health:          d.sampleHealth(),
	}, nil
}

// Helper for filepath.Dir in fs/discover
func dirOf(p string) string {
	return filepath.Dir(p)
}
