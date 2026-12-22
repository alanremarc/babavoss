// Baba lifecycle operations, view/act/batch execution, skills/settings/audit/projects services, and skill watcher hooks.
package daemon

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/adapters/fspicker"
	"github.com/alanremarc/babavoss/backend/internal/adapters/headless"
	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// DeleteBabaResponse is returned by DELETE /__api/babas/<babaId>.
type DeleteBabaResponse struct {
	OK      bool   `json:"ok"`
	BabaID  string `json:"babaId"`
	Removed bool   `json:"removed"`
}

// ReadAuditOptions configures filtering for ReadAudit.
type ReadAuditOptions struct {
	BabaID   string
	Skill    string
	HomeDir  string
	HomeSlug string
	Scope    string
}

// SettingsUpdateRequest extends StudioSettingsPatch with layer, home, and reset controls.
type SettingsUpdateRequest struct {
	contracts.StudioSettingsPatch
	Layer     contracts.ConfigLayer         `json:"layer,omitempty"`
	Home      string                        `json:"home,omitempty"`
	HomeDir   string                        `json:"homeDir,omitempty"`
	ResetKeys *[]contracts.StudioSettingKey `json:"resetKeys,omitempty"`
	Layered   bool                          `json:"layered,omitempty"`
}

// --- Open Babas & Audit ---

func (d *Daemon) recordOpenBaba(babaID, skill, homeDir, title string) {
	if strings.TrimSpace(babaID) == "" || strings.TrimSpace(skill) == "" {
		return
	}
	d.openBabasMu.Lock()
	existing, exists := d.openBabas[babaID]
	rec := contracts.OpenBabaRecord{
		BabaID:   babaID,
		Skill:    skill,
		HomeDir:  absCleanPath(homeDir),
		Title:    title,
		OpenedAt: nowISO(),
	}
	if exists {
		if rec.HomeDir == "" {
			rec.HomeDir = existing.HomeDir
		}
		if rec.Title == "" {
			rec.Title = existing.Title
		}
		rec.OpenedAt = existing.OpenedAt
		if rec == existing {
			d.openBabasMu.Unlock()
			return
		}
	} else {
		d.openBabaOrder = append(d.openBabaOrder, babaID)
	}
	d.openBabas[babaID] = rec
	ordered := make([]contracts.OpenBabaRecord, 0, len(d.openBabaOrder))
	for _, id := range d.openBabaOrder {
		if r, ok := d.openBabas[id]; ok {
			ordered = append(ordered, r)
		}
	}
	d.openBabasMu.Unlock()
	_ = stores.WriteOpenBabas(d.paths, ordered)
}

func (d *Daemon) removeOpenBaba(babaID string) bool {
	d.openBabasMu.Lock()
	if _, exists := d.openBabas[babaID]; !exists {
		d.openBabasMu.Unlock()
		return false
	}
	delete(d.openBabas, babaID)
	nextOrder := make([]string, 0, len(d.openBabaOrder))
	ordered := make([]contracts.OpenBabaRecord, 0, len(d.openBabaOrder))
	for _, id := range d.openBabaOrder {
		if id == babaID {
			continue
		}
		if r, ok := d.openBabas[id]; ok {
			nextOrder = append(nextOrder, id)
			ordered = append(ordered, r)
		}
	}
	d.openBabaOrder = nextOrder
	d.openBabasMu.Unlock()
	_ = stores.WriteOpenBabas(d.paths, ordered)
	return true
}

func (d *Daemon) getOpenBaba(babaID string) (contracts.OpenBabaRecord, bool) {
	d.openBabasMu.RLock()
	defer d.openBabasMu.RUnlock()
	rec, ok := d.openBabas[babaID]
	return rec, ok
}

func (d *Daemon) openBabaIDSet() map[string]struct{} {
	d.openBabasMu.RLock()
	defer d.openBabasMu.RUnlock()
	out := make(map[string]struct{}, len(d.openBabas))
	for id := range d.openBabas {
		out[id] = struct{}{}
	}
	return out
}

func (d *Daemon) snapshotOpenBabas() []contracts.OpenBabaRecord {
	d.openBabasMu.RLock()
	defer d.openBabasMu.RUnlock()
	out := make([]contracts.OpenBabaRecord, 0, len(d.openBabaOrder))
	for _, id := range d.openBabaOrder {
		if rec, ok := d.openBabas[id]; ok {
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

	homeDir := event.HomeDir
	if homeDir == "" {
		if slot := d.getSlot(event.BabaID); slot != nil {
			homeDir = slot.getHomeDir()
		}
	}

	if auditCfg, err := d.GetLayeredAuditSettings(ctx, homeDir); err == nil {
		if !auditCfg.Effective.Enabled {
			return nil
		}
	}

	scope := event.Scope
	bundleSha := event.BundleSha256
	if scope == "" {
		if slot := d.getSlot(event.BabaID); slot != nil {
			switch slot.getSkillSource() {
			case contracts.SkillSourceGlobal:
				scope = "user"
			case contracts.SkillSourceHome:
				scope = "home"
			}
		}
		if scope == "" && homeDir != "" {
			if skill, err := d.registry.Find(ctx, homeDir, event.Skill); err == nil && skill != nil {
				if skill.Source == contracts.SkillSourceGlobal {
					scope = "user"
				} else {
					scope = "home"
				}
				if bundleSha == "" {
					bundleSha = skill.BundleSha256
				}
			}
		}
	}

	enriched := event
	enriched.HomeDir = homeDir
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

func (d *Daemon) resolveSkillForRuntime(ctx context.Context, homeDir, skillName string) (*contracts.DiscoveredSkill, error) {
	discovered, err := d.registry.Find(ctx, homeDir, skillName)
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

	active := d.babas.FindBySkill(skillName, false)
	if len(active) == 0 {
		d.reloadSettingsClients(skillName)
		d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": skillName})
		return
	}

	d.reloadSettingsClients(skillName)
	for _, baba := range active {
		if _, reloadErr := d.ReloadBaba(ctx, contracts.ApiReloadBabaRequest{BabaID: baba.BabaID}); reloadErr != nil {
			d.logf("live reload %s (%s) failed: %v", baba.BabaID, skillName, reloadErr)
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

func (d *Daemon) hydrateGenFromDisk(ctx context.Context, slot *babaRuntimeSlot) (*contracts.SaveEnvelope, error) {
	saved, err := d.saves.Load(ctx, slot.babaID)
	if err != nil {
		return nil, err
	}

	slot.mu.Lock()
	alreadyLoaded := slot.loadedFromDisk
	slot.loadedFromDisk = true
	slot.mu.Unlock()

	if !alreadyLoaded && saved != nil {
		d.babas.SetGen(slot.babaID, saved.Gen)
		if saved.Title != "" {
			slot.setTitle(saved.Title)
		}
	} else if !alreadyLoaded {
		// A baba that was reset has no checkpoint, but its generation still goes on from the reset.
		if kept, err := d.resets.Load(ctx, slot.babaID); err == nil && kept != nil {
			d.babas.SetGen(slot.babaID, kept.Gen+1)
		}
	}
	return saved, nil
}

func (d *Daemon) persistCheckpoint(ctx context.Context, slot *babaRuntimeSlot, leader *connectedClient, gen int) error {
	state, err := callClient[any](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{Type: "vm_dump", ID: id}
	})
	if err != nil {
		return err
	}
	return d.saves.Save(ctx, contracts.SaveEnvelope{
		SchemaVersion: 1,
		BabaID:        slot.babaID,
		Skill:         slot.skill,
		Title:         slot.getTitle(),
		HomeDir:       slot.getHomeDir(),
		Gen:           gen,
		SavedAt:       nowISO(),
		State:         state,
	})
}

// ensureLeaderLocked ensures slot has a ready leader client, launching a headless VM if closed.
// Caller MUST hold slot.opSem.
func (d *Daemon) ensureLeaderLocked(ctx context.Context, slot *babaRuntimeSlot, skill contracts.DiscoveredSkill) (*connectedClient, error) {
	if existing := d.getLeaderClient(slot); existing != nil {
		if err := existing.waitReady(ctx); err != nil {
			return nil, err
		}
		return existing, nil
	}

	saved, _ := d.hydrateGenFromDisk(ctx, slot)
	launchToken := d.mintLaunchToken(slot.babaID, slot.skill, slot.getHomeDir(), true, false)
	port := d.Port()
	babaURL := fmt.Sprintf("http://%s.%s.localhost:%d/", skill.Name, slot.babaID, port)
	rpcURL := fmt.Sprintf(
		"ws://127.0.0.1:%d/__baba/rpc?token=%s&skill=%s&babaId=%s",
		port,
		url.QueryEscape(launchToken),
		url.QueryEscape(skill.Name),
		url.QueryEscape(slot.babaID),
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
		BabaID:          slot.babaID,
		Skill:           skill,
		BabaURL:         babaURL,
		RPCURL:          rpcURL,
		LaunchToken:     launchToken,
		EntryBundleCode: entryBundleCode,
	})
	if err != nil {
		removeWaiter()
		d.logf("headless launch failed for %s (%s): %v", skill.Name, slot.babaID, err)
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
		waitErr := fmt.Errorf("Timed out waiting for headless VM for %s (%s) to connect", skill.Name, slot.babaID)
		d.logf("%v", waitErr)
		return nil, waitErr
	}

	leader := d.getLeaderClient(slot)
	if leader == nil {
		return nil, fmt.Errorf("Headless VM for %s (%s) connected without acquiring baba", skill.Name, slot.babaID)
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

func (d *Daemon) ensureLeaderForOp(ctx context.Context, slot *babaRuntimeSlot, skill *contracts.DiscoveredSkill) (*connectedClient, error) {
	if existing := d.getLeaderClient(slot); existing != nil {
		if err := existing.waitReady(ctx); err != nil {
			return nil, err
		}
		return existing, nil
	}
	if skill == nil {
		resolved, err := d.resolveSkillForRuntime(ctx, slot.getHomeDir(), slot.skill)
		if err != nil {
			return nil, err
		}
		if resolved == nil {
			return nil, fmt.Errorf(`Skill "%s" for baba "%s" not found`, slot.skill, slot.babaID)
		}
		slot.setSkillSource(resolved.Source)
		skill = resolved
	}
	return d.ensureLeaderLocked(ctx, slot, *skill)
}

func (d *Daemon) resolveSlotForExistingOrSaved(ctx context.Context, babaOrSkill, homeDir string) (*babaRuntimeSlot, *contracts.DiscoveredSkill, error) {
	resolvedDir := absCleanPath(strings.TrimSpace(homeDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultHomeDir
	}
	if existing := d.getSlot(babaOrSkill); existing != nil {
		if d.getLeaderClient(existing) != nil {
			return existing, nil, nil
		}
	}
	slot, skill, _, err := d.resolveBabaTarget(ctx, babaOrSkill, resolvedDir, true)
	return slot, skill, err
}

func (d *Daemon) generateUniqueBabaID(ctx context.Context, skill string) string {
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
		if _, open := d.getOpenBaba(candidate); open {
			continue
		}
		return candidate
	}
	return fmt.Sprintf("%s-%d", base, time.Now().UnixNano())
}

func (d *Daemon) resolveBabaTarget(ctx context.Context, babaOrSkill, homeDir string, _ bool) (*babaRuntimeSlot, *contracts.DiscoveredSkill, string, error) {
	resolvedDir := absCleanPath(strings.TrimSpace(homeDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultHomeDir
	}

	if existing := d.getSlot(babaOrSkill); existing != nil {
		skill, err := d.resolveSkillForRuntime(ctx, existing.getHomeDir(), existing.skill)
		if err != nil {
			return nil, nil, existing.babaID, err
		}
		if skill == nil {
			return nil, nil, existing.babaID, fmt.Errorf(`Skill "%s" for baba "%s" not found`, existing.skill, existing.babaID)
		}
		existing.setSkillSource(skill.Source)
		return existing, skill, existing.babaID, nil
	}

	if saved, err := d.saves.Load(ctx, babaOrSkill); err != nil {
		return nil, nil, "", err
	} else if saved != nil {
		projDir := saved.HomeDir
		if projDir == "" {
			projDir = resolvedDir
		}
		skill, err := d.resolveSkillForRuntime(ctx, projDir, saved.Skill)
		if err != nil {
			return nil, nil, saved.BabaID, err
		}
		if skill == nil {
			return nil, nil, saved.BabaID, fmt.Errorf(`Skill "%s" for saved baba "%s" not found`, saved.Skill, saved.BabaID)
		}
		slot := d.getOrCreateSlot(saved.BabaID, saved.Skill, projDir)
		slot.setSkillSource(skill.Source)
		d.babas.SetGen(saved.BabaID, saved.Gen)
		slot.mu.Lock()
		slot.loadedFromDisk = true
		slot.mu.Unlock()
		return slot, skill, saved.BabaID, nil
	}

	if openRec, ok := d.getOpenBaba(babaOrSkill); ok {
		projDir := openRec.HomeDir
		if projDir == "" {
			projDir = resolvedDir
		}
		skill, err := d.resolveSkillForRuntime(ctx, projDir, openRec.Skill)
		if err != nil {
			return nil, nil, openRec.BabaID, err
		}
		if skill == nil {
			return nil, nil, openRec.BabaID, fmt.Errorf(`Skill "%s" for open baba "%s" not found`, openRec.Skill, openRec.BabaID)
		}
		slot := d.getOrCreateSlot(openRec.BabaID, openRec.Skill, projDir)
		slot.setSkillSource(skill.Source)
		if openRec.Title != "" {
			slot.setTitle(openRec.Title)
		}
		return slot, skill, openRec.BabaID, nil
	}

	// Never silently fall back to a bare skill name; program available tabs so agents address babas explicitly.
	if skill, err := d.resolveSkillForRuntime(ctx, resolvedDir, babaOrSkill); err == nil && skill != nil {
		tabs := make(map[string]string)
		for _, p := range d.babas.FindBySkill(skill.Name, true) {
			if resolvedDir != "" && p.HomeDir != "" && absCleanPath(p.HomeDir) != resolvedDir {
				continue
			}
			title := ""
			if s := d.getSlot(p.BabaID); s != nil {
				title = s.getTitle()
			}
			tabs[p.BabaID] = title
		}
		if savedList, listErr := d.saves.List(ctx); listErr == nil {
			for _, env := range savedList {
				if env.Skill != skill.Name {
					continue
				}
				if resolvedDir != "" && env.HomeDir != "" && absCleanPath(env.HomeDir) != resolvedDir {
					continue
				}
				if _, ok := tabs[env.BabaID]; !ok {
					tabs[env.BabaID] = env.Title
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
			return nil, skill, "", fmt.Errorf(`%q is a skill name, not a babaId. Available tabs: %s — pass an explicit babaId or run "baba open %s"`, babaOrSkill, strings.Join(labels, ", "), skill.Name)
		}
		return nil, skill, "", fmt.Errorf(`%q is a skill name, not a babaId. Run "baba open %s" to create a tab first`, babaOrSkill, skill.Name)
	}

	return nil, nil, "", fmt.Errorf(`Baba %q not found (run "baba list" or "baba open <skill>")`, babaOrSkill)
}

func (d *Daemon) resolveBabaSlot(ctx context.Context, babaOrSkill, homeDir string) (*babaRuntimeSlot, *contracts.DiscoveredSkill, error) {
	slot, skill, _, err := d.resolveBabaTarget(ctx, babaOrSkill, homeDir, false)
	if err != nil {
		return nil, nil, err
	}
	if slot == nil {
		return nil, nil, fmt.Errorf(`Baba "%s" not found (run "baba list" or "baba open %s")`, babaOrSkill, babaOrSkill)
	}
	return slot, skill, nil
}

func (d *Daemon) stopSlotRuntimes(ctx context.Context, slot *babaRuntimeSlot, closeReason string) {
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
		_ = d.capabilities.CloseWatches(ctx, slot.babaID)
	}
}

func (d *Daemon) acquireSlotForTeardown(ctx context.Context, slot *babaRuntimeSlot, closeReason string) error {
	if slot.acquireWithTimeout(500 * time.Millisecond) {
		return nil
	}
	d.stopSlotRuntimes(ctx, slot, closeReason)
	return slot.acquire(ctx)
}

// --- Public Baba & Control Operations ---

// OpenBaba creates a new multi-instance skill baba tab, or resumes an existing one when an explicit BabaID is provided.
func (d *Daemon) OpenBaba(ctx context.Context, req contracts.ApiOpenBabaRequest) (contracts.ApiOpenBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	homeDir := d.defaultHomeDir
	if strings.TrimSpace(req.HomeDir) != "" {
		homeDir = absCleanPath(req.HomeDir)
	}

	skill, err := d.resolveSkillForRuntime(ctx, homeDir, req.Skill)
	if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	if skill == nil {
		return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`Skill "%s" not found in %s`, req.Skill, homeDir)
	}

	requestedID := strings.TrimSpace(req.BabaID)
	var babaID string
	var saved *contracts.SaveEnvelope
	resumed := false

	if requestedID != "" {
		if !core.IsValidSlug(requestedID) {
			return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`Invalid babaId %q: expected lowercase alphanumeric slug with hyphens`, requestedID)
		}
		babaID = requestedID
		if existing := d.getSlot(babaID); existing != nil {
			if existing.skill != skill.Name {
				return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`babaId %q belongs to skill %q, not %q`, babaID, existing.skill, skill.Name)
			}
			resumed = true
		}
		saved, err = d.saves.Load(ctx, babaID)
		if err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		if saved != nil {
			if saved.Skill != skill.Name {
				return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`babaId %q belongs to skill %q, not %q`, babaID, saved.Skill, skill.Name)
			}
			resumed = true
		}
	} else {
		babaID = d.generateUniqueBabaID(ctx, skill.Name)
	}

	slot := d.getOrCreateSlot(babaID, skill.Name, homeDir)
	slot.setSkillSource(skill.Source)

	if saved != nil {
		d.babas.SetGen(babaID, saved.Gen)
		slot.mu.Lock()
		slot.loadedFromDisk = true
		slot.mu.Unlock()
	}

	if req.Headless {
		if err := slot.acquire(ctx); err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		_, bootErr := d.ensureLeaderLocked(ctx, slot, *skill)
		slot.release()
		if bootErr != nil {
			return contracts.ApiOpenBabaResponse{}, bootErr
		}
	}

	snap, _ := d.babas.Get(babaID)
	openTitle := ""
	if saved != nil {
		openTitle = saved.Title
	}
	d.recordOpenBaba(babaID, skill.Name, homeDir, openTitle)
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"babaId": babaID})

	return contracts.ApiOpenBabaResponse{
		BabaID:    babaID,
		Skill:     skill.Name,
		Runtime:   snap.Runtime,
		Gen:       snap.Gen,
		URL:       fmt.Sprintf("http://%s.%s.localhost:%d/", skill.Name, babaID, d.Port()),
		StudioURL: d.studioBabaURL(ctx, homeDir, babaID),
		Resumed:   resumed,
	}, nil
}

// SuspendHome checkpoints a home's babas before the browser tab hosting them moves to another home.
// It covers what quiet acts left out of the last save. The babas stay open, so the home returns as it was.
func (d *Daemon) SuspendHome(ctx context.Context, homeDir string) contracts.ApiSuspendHomeResponse {
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	want := absCleanPath(homeDir)

	d.slotsMu.RLock()
	slots := make([]*babaRuntimeSlot, 0, len(d.slots))
	for _, slot := range d.slots {
		if absCleanPath(slot.getHomeDir()) == want {
			slots = append(slots, slot)
		}
	}
	d.slotsMu.RUnlock()

	var saved atomic.Int32
	var wg sync.WaitGroup
	for _, slot := range slots {
		wg.Add(1)
		go func() {
			defer wg.Done()
			// A baba busy past the deadline keeps its last save, which already holds every acknowledged change.
			if slot.acquire(ctx) != nil {
				return
			}
			defer slot.release()
			leader := d.getLeaderClient(slot)
			snap, ok := d.babas.Get(slot.babaID)
			if leader == nil || !ok {
				return
			}
			if d.persistCheckpoint(ctx, slot, leader, snap.Gen) == nil {
				saved.Add(1)
			}
		}()
	}
	wg.Wait()

	return contracts.ApiSuspendHomeResponse{OK: true, Saved: int(saved.Load())}
}

// CloseBaba checkpoints and shuts down an active baba while keeping its save checkpoint resumable.
func (d *Daemon) CloseBaba(ctx context.Context, req contracts.ApiCloseBabaRequest) (contracts.ApiCloseBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	slot, _, targetID, err := d.resolveBabaTarget(ctx, req.BabaID, req.HomeDir, false)
	if err != nil {
		return contracts.ApiCloseBabaResponse{}, err
	}
	babaID := req.BabaID
	if targetID != "" {
		babaID = targetID
	}
	if slot != nil {
		slot.cancelDisconnectTimer()
	}
	_, hasSnap := d.babas.Get(babaID)

	if slot == nil || !hasSnap {
		wasOpen := d.removeOpenBaba(babaID)
		saved, err := d.saves.Load(ctx, babaID)
		if err != nil {
			return contracts.ApiCloseBabaResponse{}, err
		}
		if saved == nil && !wasOpen {
			return contracts.ApiCloseBabaResponse{}, fmt.Errorf(`Baba "%s" not found`, req.BabaID)
		}
		if wasOpen {
			d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
			d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"babaId": babaID})
		}
		gen := 0
		if saved != nil {
			gen = saved.Gen
		}
		return contracts.ApiCloseBabaResponse{
			OK:     true,
			BabaID: babaID,
			Gen:    gen,
			Saved:  saved != nil,
		}, nil
	}

	if err := d.acquireSlotForTeardown(ctx, slot, "baba closed"); err != nil {
		return contracts.ApiCloseBabaResponse{}, err
	}
	defer slot.release()

	currentGen := 0
	if snap, ok := d.babas.Get(babaID); ok {
		currentGen = snap.Gen
	}

	leader := d.getLeaderClient(slot)
	savedNow := false
	if leader != nil {
		if err := d.persistCheckpoint(ctx, slot, leader, currentGen); err == nil {
			savedNow = true
		}
	}

	d.stopSlotRuntimes(ctx, slot, "baba closed")

	closed := d.babas.CloseBaba(babaID, contracts.BabaTransitionClose)
	if closed.Effect != nil {
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:     nowISO(),
			BabaID: babaID,
			Skill:  slot.skill,
			Actor:  contracts.AuditActorSystem,
			Kind:   contracts.AuditKindBaba,
			From:   closed.Effect.From,
			To:     closed.Effect.To,
			Reason: string(contracts.BabaTransitionClose),
		})
	}

	hasSaved := savedNow
	if !hasSaved {
		if existingSave, err := d.saves.Load(ctx, babaID); err == nil && existingSave != nil {
			hasSaved = true
		}
	}
	if !hasSaved {
		d.babas.Remove(babaID)
		d.slotsMu.Lock()
		delete(d.slots, babaID)
		d.slotsMu.Unlock()
	}

	d.removeOpenBaba(babaID)
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"babaId": babaID})

	return contracts.ApiCloseBabaResponse{
		OK:     true,
		BabaID: babaID,
		Gen:    currentGen,
		Saved:  hasSaved,
	}, nil
}

// DeleteBaba shuts down a baba and permanently removes its saved checkpoint and registry record.
func (d *Daemon) DeleteBaba(ctx context.Context, babaID string) (DeleteBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	slot := d.getSlot(babaID)
	hadSlot := slot != nil

	if slot != nil {
		slot.cancelDisconnectTimer()
		if err := d.acquireSlotForTeardown(ctx, slot, "baba deleted"); err != nil {
			return DeleteBabaResponse{}, err
		}

		d.stopSlotRuntimes(ctx, slot, "baba deleted")

		slot.release()

		d.slotsMu.Lock()
		delete(d.slots, babaID)
		d.slotsMu.Unlock()
	}

	d.cursors.ClearBaba(babaID)

	wasOpen := d.removeOpenBaba(babaID)
	saved, _ := d.saves.Load(ctx, babaID)
	hadSave := saved != nil
	_ = d.saves.Remove(ctx, babaID)
	_ = d.resets.Remove(ctx, babaID)
	hadBaba := d.babas.Remove(babaID)

	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"babaId": babaID})

	return DeleteBabaResponse{
		OK:      true,
		BabaID:  babaID,
		Removed: hadSave || hadBaba || hadSlot || wasOpen,
	}, nil
}

// ReloadBaba checkpoints state, re-discovers the skill for a fresh bundle hash, and live-reloads the runtime preserving state & gen.
func (d *Daemon) ReloadBaba(ctx context.Context, req contracts.ApiReloadBabaRequest) (contracts.ApiReloadBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	d.invalidateSkillRegistryCache()

	slot, _, err := d.resolveBabaSlot(ctx, req.BabaID, req.HomeDir)
	if err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}

	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	defer slot.release()

	freshSkill, err := d.resolveSkillForRuntime(ctx, slot.getHomeDir(), slot.skill)
	if err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	if freshSkill == nil {
		return contracts.ApiReloadBabaResponse{}, fmt.Errorf(`Skill "%s" for baba "%s" not found`, slot.skill, slot.babaID)
	}

	currentSnap, hasSnap := d.babas.Get(slot.babaID)
	gen := 0
	prevState := contracts.BabaStateClosed
	if hasSnap {
		gen = currentSnap.Gen
		prevState = currentSnap.State
	}

	if leader := d.getLeaderClient(slot); leader != nil {
		if waitErr := leader.waitReady(ctx); waitErr == nil {
			_ = d.persistCheckpoint(ctx, slot, leader, gen)
		}
	}

	if hasSnap && currentSnap.State == contracts.BabaStateHeadless {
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

		d.babas.CloseBaba(slot.babaID, contracts.BabaTransitionReload)

		if _, bootErr := d.ensureLeaderLocked(ctx, slot, *freshSkill); bootErr != nil {
			return contracts.ApiReloadBabaResponse{}, bootErr
		}
	} else if hasSnap && currentSnap.State == contracts.BabaStateBrowser {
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

	d.babas.NoteReload(slot.babaID)
	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:     nowISO(),
		BabaID: slot.babaID,
		Skill:  slot.skill,
		Actor:  contracts.AuditActorSystem,
		Kind:   contracts.AuditKindBaba,
		From:   prevState,
		To:     prevState,
		Reason: string(contracts.BabaTransitionReload),
	})
	d.emitStudioEvent(contracts.StudioEventBabaReloaded, map[string]any{
		"babaId":       slot.babaID,
		"skill":        slot.skill,
		"gen":          gen,
		"bundleSha256": freshSkill.BundleSha256,
	})

	return contracts.ApiReloadBabaResponse{
		OK:           true,
		BabaID:       slot.babaID,
		Skill:        slot.skill,
		Gen:          gen,
		BundleSha256: freshSkill.BundleSha256,
	}, nil
}

// --- Reset & Undo ---

func (d *Daemon) captureCurrentStateLocked(ctx context.Context, slot *babaRuntimeSlot, babaID string) (any, int, string, bool) {
	currentGen := 0
	if snap, ok := d.babas.Get(babaID); ok {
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
	if saved, err := d.saves.Load(ctx, babaID); err == nil && saved != nil {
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

func (d *Daemon) restartOrReloadSlotLocked(ctx context.Context, slot *babaRuntimeSlot, skill contracts.DiscoveredSkill, gen int, reason string) error {
	currentSnap, hasSnap := d.babas.Get(slot.babaID)
	if hasSnap && currentSnap.State == contracts.BabaStateHeadless {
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

		d.babas.CloseBaba(slot.babaID, contracts.BabaTransitionReload)
		d.babas.SetGen(slot.babaID, gen)
		slot.mu.Lock()
		slot.loadedFromDisk = true
		slot.mu.Unlock()

		_, bootErr := d.ensureLeaderLocked(ctx, slot, skill)
		return bootErr
	}

	if hasSnap && currentSnap.State == contracts.BabaStateBrowser {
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

// ResetBaba keeps the current state for one undo, clears save.json, advances gen monotonically, and reloads any active runtime cleanly.
func (d *Daemon) ResetBaba(ctx context.Context, babaOrSkill string, req contracts.ApiResetBabaRequest) (contracts.ApiResetBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, skill, targetID, err := d.resolveBabaTarget(ctx, babaOrSkill, req.HomeDir, false)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	if skill == nil {
		return contracts.ApiResetBabaResponse{}, fmt.Errorf(`Skill for "%s" not found`, babaOrSkill)
	}

	if slot != nil {
		if err := slot.acquire(ctx); err != nil {
			return contracts.ApiResetBabaResponse{}, err
		}
		defer slot.release()
	}

	if slot != nil {
		_, _ = d.hydrateGenFromDisk(ctx, slot)
	}
	existingSave, _ := d.saves.Load(ctx, targetID)
	curState, currentGen, curTitle, hasCur := d.captureCurrentStateLocked(ctx, slot, targetID)

	kept, err := d.resets.Load(ctx, targetID)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	if hasCur && (currentGen > 0 || existingSave != nil) {
		projDir := req.HomeDir
		if slot != nil && slot.getHomeDir() != "" {
			projDir = slot.getHomeDir()
		}
		if projDir == "" {
			projDir = d.defaultHomeDir
		}
		if workedSince(kept, currentGen) {
			kept = &contracts.SaveEnvelope{
				SchemaVersion: 1,
				BabaID:        targetID,
				Skill:         skill.Name,
				Title:         curTitle,
				HomeDir:       projDir,
				SavedAt:       nowISO(),
				State:         curState,
			}
		}
		// A reset of a baba nobody touched since the last one keeps what that one kept.
		kept.Gen = currentGen
		if err := d.resets.Save(ctx, *kept); err != nil {
			return contracts.ApiResetBabaResponse{}, fmt.Errorf("keep the state for undo: %w", err)
		}
	}

	nextGen := 0
	if existingSave != nil || currentGen > 0 {
		nextGen = currentGen + 1
	}

	if err := d.saves.Remove(ctx, targetID); err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	d.cursors.ClearBaba(targetID)

	if slot != nil {
		slot.clearTitle()
		d.babas.SetGen(targetID, nextGen)
		slot.mu.Lock()
		slot.loadedFromDisk = true
		slot.mu.Unlock()
		if err := d.restartOrReloadSlotLocked(ctx, slot, *skill, nextGen, "baba reset"); err != nil {
			return contracts.ApiResetBabaResponse{}, err
		}
		curSnap, _ := d.babas.Get(targetID)
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:     nowISO(),
			BabaID: targetID,
			Skill:  skill.Name,
			Actor:  contracts.AuditActorSystem,
			Kind:   contracts.AuditKindBaba,
			From:   curSnap.State,
			To:     curSnap.State,
			Reason: "reset",
		})
	}

	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": targetID})

	return contracts.ApiResetBabaResponse{
		OK:      true,
		BabaID:  targetID,
		Skill:   skill.Name,
		Gen:     nextGen,
		CanUndo: kept != nil,
	}, nil
}

// workedSince says whether a baba at gen holds work done after the reset that kept a state, which left it one generation on.
func workedSince(kept *contracts.SaveEnvelope, gen int) bool {
	return kept == nil || gen > kept.Gen+1
}

// UndoReset puts back the state the last reset cleared and keeps any work done since in its place, so a second undo returns to it.
func (d *Daemon) UndoReset(ctx context.Context, babaOrSkill string, req contracts.ApiUndoResetRequest) (contracts.ApiUndoResetResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, skill, targetID, err := d.resolveBabaTarget(ctx, babaOrSkill, req.HomeDir, false)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if slot == nil || skill == nil {
		return contracts.ApiUndoResetResponse{}, fmt.Errorf(`Baba "%s" not found`, babaOrSkill)
	}
	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	defer slot.release()

	kept, err := d.resets.Load(ctx, targetID)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if kept == nil {
		return contracts.ApiUndoResetResponse{}, fmt.Errorf(`no reset to undo for "%s"`, targetID)
	}

	_, _ = d.hydrateGenFromDisk(ctx, slot)
	curState, currentGen, curTitle, hasCur := d.captureCurrentStateLocked(ctx, slot, targetID)
	swap := hasCur && workedSince(kept, currentGen)
	// Two on, so a reset right after this undo sees work to keep.
	nextGen := max(currentGen, kept.Gen+1) + 2

	restored := *kept
	restored.Gen = nextGen
	restored.SavedAt = nowISO()
	restored.HomeDir = slot.getHomeDir()
	replaced := contracts.SaveEnvelope{
		SchemaVersion: 1,
		BabaID:        targetID,
		Skill:         skill.Name,
		Title:         curTitle,
		HomeDir:       slot.getHomeDir(),
		Gen:           currentGen,
		SavedAt:       nowISO(),
		State:         curState,
	}
	if err := d.saves.Save(ctx, restored); err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if swap {
		err = d.resets.Save(ctx, replaced)
	} else {
		err = d.resets.Remove(ctx, targetID)
	}
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}

	d.cursors.ClearBaba(targetID)
	d.babas.SetGen(targetID, nextGen)
	slot.setTitle(restored.Title)
	if restored.Title == "" {
		slot.clearTitle()
	}
	if err := d.restartOrReloadSlotLocked(ctx, slot, *skill, nextGen, "reset undone"); err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}

	curSnap, _ := d.babas.Get(targetID)
	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:     nowISO(),
		BabaID: targetID,
		Skill:  skill.Name,
		Actor:  contracts.AuditActorSystem,
		Kind:   contracts.AuditKindBaba,
		From:   curSnap.State,
		To:     curSnap.State,
		Reason: "undo_reset",
	})
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": targetID})

	return contracts.ApiUndoResetResponse{
		OK:      true,
		BabaID:  targetID,
		Skill:   skill.Name,
		Gen:     nextGen,
		CanUndo: swap,
	}, nil
}

// PerformView executes view(route) on the baba leader and returns a full/diff/unchanged ViewReadResult.
func (d *Daemon) PerformView(ctx context.Context, req contracts.ApiViewRequest) (contracts.ApiViewResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	slot, skill, err := d.resolveSlotForExistingOrSaved(ctx, req.BabaID, req.HomeDir)
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}

	res, held, err := untilHeld(ctx, func(ctx context.Context, onHold func(contracts.HeldCall)) (contracts.ApiViewResponse, error) {
		op, err := slot.beginOp(ctx, contracts.AuditActorAgent, onHold)
		if err != nil {
			return contracts.ApiViewResponse{}, err
		}
		defer op.end()
		return d.performView(ctx, op, skill, req)
	}, func(_ contracts.ApiViewResponse, err error) {
		text := "the view that waited on the person can be read now"
		if err != nil {
			text = "the view that waited on the person failed: " + err.Error()
		}
		d.babas.NoteAnswered(slot.babaID, slot.skill, text)
	})
	if held != nil {
		return contracts.ApiViewResponse{}, contracts.HostErrorShape{
			Code:    contracts.E_WAITING,
			Message: fmt.Sprintf("view of %s: %s", slot.babaID, core.FormatHeldCall(*held)),
		}
	}
	return res, err
}

func (d *Daemon) performView(ctx context.Context, op *babaOp, skill *contracts.DiscoveredSkill, req contracts.ApiViewRequest) (contracts.ApiViewResponse, error) {
	slot := op.slot

	start := time.Now()
	leader, err := d.ensureLeaderForOp(ctx, slot, skill)
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}

	route := req.Route
	if route == "" {
		route = "/"
	}

	snapshot, err := callClientFor[contracts.ViewSnapshot](ctx, d, op, leader, func(id string) contracts.RpcDaemonToClient {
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
	if snap, ok := d.babas.Get(slot.babaID); ok {
		gen = snap.Gen
	}
	d.babas.SetRoute(slot.babaID, snapshot.Route)
	if op.held() { // the agent was already told to come back, so this view does not count as read
		return contracts.ApiViewResponse{}, nil
	}

	read := d.cursors.Read(slot.babaID, snapshot, gen, req.Full)
	notices := d.babas.DrainNotices()
	metrics := core.InspectViewMetrics(snapshot)

	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:                  nowISO(),
		BabaID:              slot.babaID,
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
		UndocumentedActions: metrics.UndocumentedActions,
		FullRead:            req.Full,
		LatencyMs:           op.latencyMs(start),
	})

	return contracts.ApiViewResponse{
		BabaID:  slot.babaID,
		Skill:   slot.skill,
		Notices: notices,
		Result:  read,
		Waiting: d.heldFor(slot.babaID),
	}, nil
}

// PerformAct enforces --gen optimistic concurrency, executes act(action, payload), auto-checkpoints, and pushes view updates.
func (d *Daemon) PerformAct(ctx context.Context, req contracts.ApiActRequest) (contracts.ApiActResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	slot, skill, err := d.resolveSlotForExistingOrSaved(ctx, req.BabaID, req.HomeDir)
	if err != nil {
		return contracts.ApiActResponse{}, err
	}

	notices := d.babas.DrainNotices()
	res, held, err := untilHeld(ctx, func(ctx context.Context, onHold func(contracts.HeldCall)) (contracts.ApiActResponse, error) {
		op, err := slot.beginOp(ctx, contracts.AuditActorAgent, onHold)
		if err != nil {
			return contracts.ApiActResponse{}, err
		}
		defer op.end()
		return d.performAct(ctx, op, skill, req)
	}, func(res contracts.ApiActResponse, err error) {
		d.babas.NoteAnswered(slot.babaID, slot.skill, describeLateAct(req.Action, res, err))
	})
	if held == nil {
		res.Notices = notices
		return res, err
	}
	gen := req.Gen
	if snap, ok := d.babas.Get(slot.babaID); ok {
		gen = snap.Gen
	}
	return contracts.ApiActResponse{
		Status:  202,
		BabaID:  slot.babaID,
		Skill:   slot.skill,
		Gen:     gen,
		Waiting: held,
		Notices: notices,
	}, nil
}

// describeLateAct tells an agent how an act ended after it was told the act was waiting on the person.
func describeLateAct(action string, res contracts.ApiActResponse, err error) string {
	switch {
	case err != nil:
		return fmt.Sprintf("act %q did not finish: %v", action, err)
	case !res.OK:
		return fmt.Sprintf("act %q was refused: %s", action, res.Reason)
	case strings.TrimSpace(res.Summary) == "":
		return fmt.Sprintf("act %q finished (gen %d)", action, res.Gen)
	default:
		return fmt.Sprintf("act %q finished (gen %d): %s", action, res.Gen, res.Summary)
	}
}

func (d *Daemon) performAct(ctx context.Context, op *babaOp, skill *contracts.DiscoveredSkill, req contracts.ApiActRequest) (contracts.ApiActResponse, error) {
	slot := op.slot

	start := time.Now()
	leader, err := d.ensureLeaderForOp(ctx, slot, skill)
	if err != nil {
		return contracts.ApiActResponse{}, err
	}

	currentGen := 0
	if snap, ok := d.babas.Get(slot.babaID); ok {
		currentGen = snap.Gen
	}

	genCheck := core.CheckGen(req.Gen, currentGen)

	if !genCheck.OK {
		route := req.Route
		if route == "" {
			route = "/"
		}
		latestView, viewErr := callClientFor[contracts.ViewSnapshot](ctx, d, op, leader, func(id string) contracts.RpcDaemonToClient {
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
		diff, _ := d.cursors.DiffAgainstCursor(slot.babaID, latestView)

		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:           nowISO(),
			BabaID:       slot.babaID,
			Skill:        slot.skill,
			Actor:        contracts.AuditActorAgent,
			BundleSha256: bundleShaOf(skill),
			Kind:         contracts.AuditKindAct,
			Action:       req.Action,
			Route:        route,
			GenBefore:    req.Gen,
			GenAfter:     currentGen,
			Status:       409,
			Quiet:        false,
			LatencyMs:    op.latencyMs(start),
		})

		viewCopy := latestView
		return contracts.ApiActResponse{
			OK:            false,
			Status:        409,
			BabaID:        slot.babaID,
			Skill:         slot.skill,
			ExpectedGen:   genCheck.ExpectedGen,
			CurrentGen:    genCheck.CurrentGen,
			Diff:          diff,
			ViewSnap:      &viewCopy,
			JournalInvite: d.observeAgentAct(ctx, slot, req.Action, 409),
		}, nil
	}

	lookupRoute := req.Route
	if lookupRoute == "" {
		if snap, ok := d.babas.Get(slot.babaID); ok && snap.Route != "" {
			lookupRoute = snap.Route
		} else {
			lookupRoute = "/"
		}
	}
	var offeredPtr *bool
	var actionHasParamsPtr *bool
	if cursor, ok := d.cursors.Get(slot.babaID, lookupRoute); ok {
		found := false
		hasParams := false
		for _, h := range cursor.LastView.Actions {
			if h.Name == req.Action {
				found = true
				hasParams = len(h.Params) > 0
				break
			}
		}
		offeredPtr = &found
		if found {
			actionHasParamsPtr = &hasParams
		}
	}

	result, err := callClientFor[contracts.ActResult](ctx, d, op, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{
			Type:    "vm_act",
			ID:      id,
			Action:  req.Action,
			Payload: req.Payload,
			Route:   req.Route,
		}
	})
	if err != nil {
		return contracts.ApiActResponse{}, err
	}

	if op.held() { // the baba may have moved on while the person decided
		if snap, ok := d.babas.Get(slot.babaID); ok {
			currentGen = snap.Gen
		}
	}

	if !result.OK {
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:              nowISO(),
			BabaID:          slot.babaID,
			Skill:           slot.skill,
			Actor:           contracts.AuditActorAgent,
			BundleSha256:    bundleShaOf(skill),
			Kind:            contracts.AuditKindAct,
			Action:          req.Action,
			Route:           lookupRoute,
			GenBefore:       currentGen,
			GenAfter:        currentGen,
			Status:          422,
			Quiet:           false,
			Offered:         offeredPtr,
			ActionHasParams: actionHasParamsPtr,
			Reason:          result.Reason,
			LatencyMs:       op.latencyMs(start),
		})

		return contracts.ApiActResponse{
			OK:            false,
			Status:        422,
			BabaID:        slot.babaID,
			Skill:         slot.skill,
			Gen:           currentGen,
			Reason:        result.Reason,
			JournalInvite: d.observeAgentAct(ctx, slot, req.Action, 422),
		}, nil
	}

	genAfter := currentGen
	if !result.Quiet {
		nextGen, advErr := d.babas.AdvanceGen(slot.babaID)
		if advErr != nil {
			return contracts.ApiActResponse{}, advErr
		}
		genAfter = nextGen
		if saveErr := d.persistCheckpoint(ctx, slot, leader, genAfter); saveErr != nil {
			return contracts.ApiActResponse{}, saveErr
		}
		d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
	}

	targetRoute := result.Route
	if targetRoute == "" {
		targetRoute = req.Route
	}
	if targetRoute == "" {
		targetRoute = "/"
	}
	d.babas.SetRoute(slot.babaID, targetRoute)

	updatedView, err := callClientFor[contracts.ViewSnapshot](ctx, d, op, leader, func(id string) contracts.RpcDaemonToClient {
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

	var read contracts.ViewReadResult
	if !op.held() { // an agent that was told to come back has not seen this view
		read = d.cursors.Read(slot.babaID, updatedView, genAfter, false)
	}
	updatedViewBytes := jsonByteLength(updatedView)
	updatedDiffBytes := 0
	if read.Kind == contracts.ViewReadKindDiff {
		updatedDiffBytes = jsonByteLength(read)
	}
	emptyDiff := !result.Quiet && read.Kind == contracts.ViewReadKindUnchanged
	emptySummary := strings.TrimSpace(result.Summary) == ""

	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:              nowISO(),
		BabaID:          slot.babaID,
		Skill:           slot.skill,
		Actor:           contracts.AuditActorAgent,
		BundleSha256:    bundleShaOf(skill),
		Kind:            contracts.AuditKindAct,
		Action:          req.Action,
		Route:           targetRoute,
		GenBefore:       currentGen,
		GenAfter:        genAfter,
		Status:          200,
		Quiet:           result.Quiet,
		Offered:         offeredPtr,
		ActionHasParams: actionHasParamsPtr,
		EmptySummary:    emptySummary,
		EmptyDiff:       emptyDiff,
		ViewBytes:       updatedViewBytes,
		DiffBytes:       updatedDiffBytes,
		LatencyMs:       op.latencyMs(start),
	})
	d.observeAgentAct(ctx, slot, req.Action, 200)

	d.pushViewToFollowers(slot, genAfter, updatedView, "")

	readCopy := read
	return contracts.ApiActResponse{
		OK:      true,
		Status:  200,
		BabaID:  slot.babaID,
		Skill:   slot.skill,
		Gen:     genAfter,
		Quiet:   result.Quiet,
		Route:   result.Route,
		Summary: result.Summary,
		View:    &readCopy,
	}, nil
}

// PerformBatch executes a sequence of view and act steps, halting on first refusal, conflict, or error.
func (d *Daemon) PerformBatch(ctx context.Context, req contracts.ApiBatchRequest) contracts.ApiBatchResponse {
	if ctx == nil {
		ctx = context.Background()
	}

	results := make([]contracts.ApiBatchStepResult, 0, len(req.Steps))
	allNotices := make([]contracts.BabaNotice, 0)
	expectedGenByBaba := make(map[string]int)

	if req.StartGen != nil && len(req.Steps) > 0 {
		firstTarget := req.Steps[0].BabaID
		if _, _, resolvedID, resolveErr := d.resolveBabaTarget(ctx, firstTarget, req.HomeDir, false); resolveErr == nil && resolvedID != "" {
			firstTarget = resolvedID
		}
		expectedGenByBaba[firstTarget] = *req.StartGen
	}

	ok := true

	for i, step := range req.Steps {
		targetID := step.BabaID
		if _, _, resolvedID, resolveErr := d.resolveBabaTarget(ctx, step.BabaID, req.HomeDir, false); resolveErr == nil && resolvedID != "" {
			targetID = resolvedID
		}

		if step.Kind == "view" {
			res, err := d.PerformView(ctx, contracts.ApiViewRequest{
				BabaID:  targetID,
				Route:   step.Route,
				Full:    step.Full,
				HomeDir: req.HomeDir,
			})
			if err != nil {
				ok = false
				shape, status := errorShape(err), 500
				if shape.Code == contracts.E_WAITING {
					status = 202
				}
				results = append(results, contracts.ApiBatchStepResult{
					Index:  i,
					Step:   step,
					OK:     false,
					Status: status,
					Error:  &shape,
				})
				break
			}
			allNotices = append(allNotices, res.Notices...)
			expectedGenByBaba[res.BabaID] = res.Result.Gen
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

		expectedGen, hasExpected := expectedGenByBaba[targetID]
		if !hasExpected {
			if req.StartGen != nil {
				expectedGen = *req.StartGen
			} else if snap, found := d.babas.Get(targetID); found {
				expectedGen = snap.Gen
			} else if saved, loadErr := d.saves.Load(ctx, targetID); loadErr == nil && saved != nil {
				expectedGen = saved.Gen
			}
		}

		res, err := d.PerformAct(ctx, contracts.ApiActRequest{
			BabaID:  targetID,
			Action:  step.Action,
			Payload: step.Payload,
			Gen:     expectedGen,
			Route:   step.Route,
			HomeDir: req.HomeDir,
		})
		if err != nil {
			ok = false
			shape := errorShape(err)
			results = append(results, contracts.ApiBatchStepResult{
				Index:  i,
				Step:   step,
				OK:     false,
				Status: 500,
				Error:  &shape,
			})
			break
		}
		allNotices = append(allNotices, res.Notices...)
		actCopy := res

		if res.OK {
			expectedGenByBaba[res.BabaID] = res.Gen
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

// --- Skills & Babas ---

func (d *Daemon) resolveHomeDirFromParams(ctx context.Context, homeSlug, homeDir string) string {
	if strings.TrimSpace(homeDir) != "" {
		return absCleanPath(strings.TrimSpace(homeDir))
	}
	if strings.TrimSpace(homeSlug) != "" {
		if rec, err := d.homes.GetBySlug(ctx, strings.TrimSpace(homeSlug)); err == nil && rec != nil {
			return rec.Path
		}
	}
	return ""
}

// ListSkills returns discovered skills with their manifest summary.
func (d *Daemon) ListSkills(ctx context.Context, homeDir, scope string) (contracts.ApiSkillsResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	discovered, err := d.registry.Discover(ctx, homeDir)
	if err != nil {
		return contracts.ApiSkillsResponse{}, err
	}

	skills := make([]contracts.ApiSkillSummary, 0, len(discovered))
	for _, skill := range discovered {
		if scope == "user" && skill.Source != contracts.SkillSourceGlobal {
			continue
		}
		if scope == "home" && skill.Source != contracts.SkillSourceHome {
			continue
		}

		var caps contracts.CapabilityDeclarations
		if skill.Manifest.Capabilities != nil {
			caps = *skill.Manifest.Capabilities
		}

		summary := contracts.ApiSkillSummary{
			Name:         skill.Name,
			Description:  skill.Manifest.Description,
			Version:      skill.Manifest.Version,
			Source:       skill.Source,
			Mode:         skill.Mode,
			HasUI:        skill.UIPath != "",
			HasSettings:  skill.Manifest.Settings && skill.UIPath != "",
			BundleSha256: skill.BundleSha256,
			Capabilities: caps,
		}
		skills = append(skills, summary)
	}

	return contracts.ApiSkillsResponse{Skills: skills}, nil
}

// ListBabas lists live (and optionally closed/saved) babas along with queued human-first notices.
func (d *Daemon) ListBabas(ctx context.Context, includeClosed, drainNotices bool) (contracts.ApiBabasResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	savedList, err := d.saves.List(ctx)
	if err != nil {
		return contracts.ApiBabasResponse{}, err
	}

	canUndo := make(map[string]bool)
	if keptList, err := d.resets.List(ctx); err == nil {
		for _, env := range keptList {
			canUndo[env.BabaID] = true
		}
	}
	savedByBaba := make(map[string]contracts.SaveEnvelope, len(savedList))
	for _, env := range savedList {
		savedByBaba[env.BabaID] = env
	}

	byID := make(map[string]contracts.ApiBabaSummary)
	port := d.Port()
	openSet := d.openBabaIDSet()

	for _, snap := range d.babas.List(includeClosed) {
		savedEnv, hasSave := savedByBaba[snap.BabaID]
		title := savedEnv.Title
		if slot := d.getSlot(snap.BabaID); slot != nil {
			if liveTitle := slot.getTitle(); liveTitle != "" {
				title = liveTitle
			}
		}
		_, isOpen := openSet[snap.BabaID]
		byID[snap.BabaID] = contracts.ApiBabaSummary{
			BabaID:    snap.BabaID,
			Skill:     snap.Skill,
			Title:     title,
			HomeDir:   snap.HomeDir,
			Runtime:   snap.Runtime,
			Open:      isOpen,
			Gen:       snap.Gen,
			Route:     snap.Route,
			URL:       fmt.Sprintf("http://%s.%s.localhost:%d/", snap.Skill, snap.BabaID, port),
			StudioURL: d.studioBabaURL(ctx, snap.HomeDir, snap.BabaID),
			UpdatedAt: snap.UpdatedAt,
			HasSave:   hasSave,
			CanUndo:   canUndo[snap.BabaID],
		}
	}

	if includeClosed {
		for _, rec := range d.snapshotOpenBabas() {
			if existing, exists := byID[rec.BabaID]; exists {
				existing.Open = true
				byID[rec.BabaID] = existing
				continue
			}
			savedEnv, hasSave := savedByBaba[rec.BabaID]
			title := rec.Title
			homeDir := rec.HomeDir
			gen := 0
			updatedAt := rec.OpenedAt
			if hasSave {
				if savedEnv.Title != "" {
					title = savedEnv.Title
				}
				if savedEnv.HomeDir != "" {
					homeDir = savedEnv.HomeDir
				}
				gen = savedEnv.Gen
				if savedEnv.SavedAt != "" {
					updatedAt = savedEnv.SavedAt
				}
			}
			byID[rec.BabaID] = contracts.ApiBabaSummary{
				BabaID:    rec.BabaID,
				Skill:     rec.Skill,
				Title:     title,
				HomeDir:   homeDir,
				Runtime:   contracts.BabaRuntimeClosed,
				Open:      true,
				Gen:       gen,
				Route:     "/",
				URL:       fmt.Sprintf("http://%s.%s.localhost:%d/", rec.Skill, rec.BabaID, port),
				StudioURL: d.studioBabaURL(ctx, homeDir, rec.BabaID),
				UpdatedAt: updatedAt,
				HasSave:   hasSave,
				CanUndo:   canUndo[rec.BabaID],
			}
		}

		for _, env := range savedList {
			if _, exists := byID[env.BabaID]; !exists {
				byID[env.BabaID] = contracts.ApiBabaSummary{
					BabaID:    env.BabaID,
					Skill:     env.Skill,
					Title:     env.Title,
					HomeDir:   env.HomeDir,
					Runtime:   contracts.BabaRuntimeClosed,
					Gen:       env.Gen,
					Route:     "/",
					URL:       fmt.Sprintf("http://%s.%s.localhost:%d/", env.Skill, env.BabaID, port),
					StudioURL: d.studioBabaURL(ctx, env.HomeDir, env.BabaID),
					UpdatedAt: env.SavedAt,
					HasSave:   true,
					CanUndo:   canUndo[env.BabaID],
				}
			}
		}
	}

	babas := make([]contracts.ApiBabaSummary, 0, len(byID))
	for _, p := range byID {
		babas = append(babas, p)
	}
	sort.Slice(babas, func(i, j int) bool {
		if babas[i].UpdatedAt != babas[j].UpdatedAt {
			return babas[i].UpdatedAt > babas[j].UpdatedAt
		}
		return babas[i].BabaID < babas[j].BabaID
	})

	var notices []contracts.BabaNotice
	if drainNotices {
		notices = d.babas.DrainNotices()
	} else {
		notices = d.babas.PeekNotices()
	}

	return contracts.ApiBabasResponse{
		Notices: notices,
		Babas:   babas,
	}, nil
}

// babasIn keeps the babas of one home, or all of them when homeDir is empty.
func babasIn(babas []contracts.ApiBabaSummary, homeDir string) []contracts.ApiBabaSummary {
	if homeDir == "" {
		return babas
	}
	own := make([]contracts.ApiBabaSummary, 0, len(babas))
	for _, baba := range babas {
		if absCleanPath(baba.HomeDir) == homeDir {
			own = append(own, baba)
		}
	}
	return own
}

// babaHomeDir finds the home a baba belongs to, or "" when no record of the baba is left.
func (d *Daemon) babaHomeDir(ctx context.Context, babaID string) string {
	dir := ""
	if slot := d.getSlot(babaID); slot != nil {
		dir = slot.getHomeDir()
	}
	if dir == "" {
		if rec, ok := d.getOpenBaba(babaID); ok {
			dir = rec.HomeDir
		}
	}
	if dir == "" {
		if saved, err := d.saves.Load(ctx, babaID); err == nil && saved != nil {
			dir = saved.HomeDir
		}
	}
	if dir == "" {
		return ""
	}
	return absCleanPath(dir)
}

// studioURL links to a place inside a home. A folder that is not registered has no address, so it links to the picker.
func (d *Daemon) studioURL(ctx context.Context, homeDir, place string) string {
	base := fmt.Sprintf("http://localhost:%d/", d.Port())
	if strings.TrimSpace(homeDir) == "" {
		return base
	}
	rec, err := d.homes.GetByPath(ctx, absCleanPath(homeDir))
	if err != nil || rec == nil {
		return base
	}
	return base + url.PathEscape(rec.Slug) + place
}

func (d *Daemon) studioBabaURL(ctx context.Context, homeDir, babaID string) string {
	return d.studioURL(ctx, homeDir, "/babas/"+url.PathEscape(babaID))
}

// --- Audit & Diagnostics ---

// GetLayeredAuditSettings merges user, home, and local audit settings layers.
func (d *Daemon) GetLayeredAuditSettings(ctx context.Context, homeDir string) (contracts.LayeredAuditSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	user, err := d.auditSettings.LoadLayer(ctx, contracts.LayerUser, "")
	if err != nil {
		return contracts.LayeredAuditSettings{}, err
	}
	inputs := core.AuditSettingsLayerInputs{User: &user}
	if homeDir != "" {
		if proj, pErr := d.auditSettings.LoadLayer(ctx, contracts.LayerHome, homeDir); pErr == nil {
			inputs.Home = &proj
		}
		if loc, lErr := d.auditSettings.LoadLayer(ctx, contracts.LayerLocal, homeDir); lErr == nil {
			inputs.Local = &loc
		}
	}
	return core.MergeAuditSettingsLayers(inputs, d.auditSettings.LayerFiles(homeDir)), nil
}

// UpdateAuditSettings updates or resets a config layer of audit settings.
func (d *Daemon) UpdateAuditSettings(ctx context.Context, req contracts.ApiAuditSettingsPatchRequest) (contracts.LayeredAuditSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	resolvedDir := d.resolveHomeDirFromParams(ctx, req.Home, req.HomeDir)
	layer := req.Layer
	if layer == "" {
		if resolvedDir != "" {
			layer = contracts.LayerLocal
		} else {
			layer = contracts.LayerUser
		}
	}
	if layer != contracts.LayerUser && resolvedDir == "" {
		return contracts.LayeredAuditSettings{}, fmt.Errorf(`Home is required to update "%s" audit settings`, layer)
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
		BabaID: "studio",
		Skill:  "babavoss",
		Actor:  contracts.AuditActorPerson,
		Kind:   contracts.AuditKindBaba,
		From:   contracts.BabaStateClosed,
		To:     contracts.BabaStateClosed,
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

	rawEvents, err := d.audit.Read(ctx, opts.BabaID)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}

	scope := opts.Scope
	if scope == "" {
		if opts.HomeDir != "" {
			scope = "home"
		} else {
			scope = "all"
		}
	}
	targetHomeDir := ""
	if opts.HomeDir != "" {
		targetHomeDir = absCleanPath(opts.HomeDir)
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
		} else if scope == "home" && targetHomeDir != "" {
			if ev.HomeDir == "" || absCleanPath(ev.HomeDir) != targetHomeDir {
				continue
			}
		}
		events = append(events, ev)
	}

	auditHomeDir := ""
	if scope == "home" {
		auditHomeDir = targetHomeDir
	}
	auditSettings, err := d.GetLayeredAuditSettings(ctx, auditHomeDir)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}

	report := core.AnalyzeAuditEvents(events, core.DiagnoseOptions{
		Thresholds: thresholdsToPatch(auditSettings.Effective.Thresholds),
	})

	// The journal rides along with its skill's audit: telemetry says what went wrong, the journal says why.
	journal, err := d.readJournalEntries(ctx, auditHomeDir, opts.Skill, opts.BabaID)
	if err != nil {
		return contracts.ApiAuditResponse{}, err
	}

	return contracts.ApiAuditResponse{
		BabaID:   opts.BabaID,
		Skill:    opts.Skill,
		Scope:    scope,
		HomeSlug: opts.HomeSlug,
		Events:   events,
		Journal:  journal,
		Report:   report,
		Settings: &auditSettings,
	}, nil
}

// Diagnose runs self-diagnostics over audit events (globally or for a single babaId).
func (d *Daemon) Diagnose(ctx context.Context, babaID string) (contracts.ApiDiagnoseResponse, error) {
	res, err := d.ReadAudit(ctx, ReadAuditOptions{BabaID: babaID})
	if err != nil {
		return contracts.ApiDiagnoseResponse{}, err
	}
	return contracts.ApiDiagnoseResponse{
		BabaID: babaID,
		Report: res.Report,
	}, nil
}

// --- Settings ---

// GetLayeredSettings merges user, home, and local Studio settings layers with provenance.
func (d *Daemon) GetLayeredSettings(ctx context.Context, homeDir string) (contracts.LayeredSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	files := d.settings.LayerFiles(homeDir)
	user, err := d.settings.LoadLayer(ctx, contracts.LayerUser, "")
	if err != nil {
		return contracts.LayeredSettingsSnapshot{}, err
	}
	inputs := core.SettingsLayerInputs{User: &user}
	if homeDir != "" {
		if proj, pErr := d.settings.LoadLayer(ctx, contracts.LayerHome, homeDir); pErr == nil {
			inputs.Home = &proj
		}
		if loc, lErr := d.settings.LoadLayer(ctx, contracts.LayerLocal, homeDir); lErr == nil {
			inputs.Local = &loc
		}
	}
	return core.MergeSettingsLayers(inputs, files), nil
}

// GetSettings returns the effective StudioSettings (optionally merged for homeDir).
func (d *Daemon) GetSettings(ctx context.Context, homeDir string) (contracts.StudioSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if homeDir == "" {
		return d.settings.Load(ctx)
	}
	layered, err := d.GetLayeredSettings(ctx, homeDir)
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}
	return layered.Effective, nil
}

func (d *Daemon) pushAppearanceToSlots(settings contracts.StudioSettings, onlyHomeDir string) {
	target := ""
	if onlyHomeDir != "" {
		target = absCleanPath(onlyHomeDir)
	}

	d.slotsMu.RLock()
	slots := make([]*babaRuntimeSlot, 0, len(d.slots))
	for _, s := range d.slots {
		slots = append(slots, s)
	}
	d.slotsMu.RUnlock()

	settingsCopy := settings
	for _, slot := range slots {
		if target != "" && absCleanPath(slot.getHomeDir()) != target {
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
		if target != "" && absCleanPath(sc.homeDir) != target {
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

// GetLayeredSkillSettings merges per-skill settings in user -> home -> local order with provenance.
func (d *Daemon) GetLayeredSkillSettings(ctx context.Context, skill, homeDir string) (contracts.LayeredSkillSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if !core.IsValidSlug(skill) {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf("invalid skill name %q", skill)
	}
	files := d.settings.LayerFiles(homeDir)
	user, err := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerUser, "")
	if err != nil {
		return contracts.LayeredSkillSettingsSnapshot{}, err
	}
	inputs := core.SkillSettingsLayerInputs{User: user}
	if homeDir != "" {
		if proj, pErr := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerHome, homeDir); pErr == nil && proj != nil {
			inputs.Home = proj
		}
		if loc, lErr := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerLocal, homeDir); lErr == nil && loc != nil {
			inputs.Local = loc
		}
	}
	return core.MergeSkillSettingsLayers(skill, inputs, files), nil
}

func (d *Daemon) pushSkillSettings(ctx context.Context, skill, onlyHomeDir string) {
	target := ""
	if onlyHomeDir != "" {
		target = absCleanPath(onlyHomeDir)
	}

	d.slotsMu.RLock()
	slots := make([]*babaRuntimeSlot, 0, len(d.slots))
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
		slotDir := slot.getHomeDir()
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
		if sc.homeDir != "" {
			normDir = absCleanPath(sc.homeDir)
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
	resolvedDir := d.resolveHomeDirFromParams(ctx, req.Home, req.HomeDir)
	layer := req.Layer
	if layer == "" {
		if resolvedDir != "" {
			layer = contracts.LayerLocal
		} else {
			layer = contracts.LayerUser
		}
	}
	if layer != contracts.LayerUser && resolvedDir == "" {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf(`Home is required to update "%s" settings`, layer)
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
	out.Calls = core.OverlayCallControls(out.Calls, clean.Calls)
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
		p.Calls == nil
}

// PreviewSettings broadcasts live appearance_push over WS without persisting to disk.
func (d *Daemon) PreviewSettings(ctx context.Context, patch contracts.StudioSettingsPatch, homeDir string) (contracts.StudioSettings, error) {
	current, err := d.GetSettings(ctx, homeDir)
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}
	merged := applyPatchInMemory(current, patch)
	d.pushAppearanceToSlots(merged, homeDir)
	return merged, nil
}

// UpdateSettings persists settings changes in the target layer, pushes appearance_push to browsers, and emits settings_changed SSE.
func (d *Daemon) UpdateSettings(ctx context.Context, req SettingsUpdateRequest) (contracts.StudioSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	resolvedDir := d.resolveHomeDirFromParams(ctx, req.Home, req.HomeDir)
	layer := req.Layer
	if layer == "" {
		layer = contracts.LayerUser
	}
	if layer != contracts.LayerUser && resolvedDir == "" {
		return contracts.DefaultStudioSettings, fmt.Errorf(`Home is required to update "%s" settings`, layer)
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
			seenDirs[absCleanPath(s.getHomeDir())] = struct{}{}
		}
		d.slotsMu.RUnlock()
		d.settingsClientsMu.Lock()
		for _, sc := range d.settingsClients {
			if sc.homeDir == "" {
				seenDirs[""] = struct{}{}
			} else {
				seenDirs[absCleanPath(sc.homeDir)] = struct{}{}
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
	// Each open Studio reads its own effective settings; these belong to one home.
	d.emitStudioEvent(contracts.StudioEventSettingsChanged, nil)
	return next, nil
}

// --- Homes & Status ---

func (d *Daemon) touchHomeIfDir(ctx context.Context, dir, name string) {
	normalized := absCleanPath(dir)
	info, err := os.Stat(normalized)
	if err != nil || !info.IsDir() {
		return
	}
	existing, _ := d.homes.GetByPath(ctx, normalized)
	if _, err := d.homes.Touch(ctx, normalized, name); err == nil && existing == nil {
		d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"path": normalized})
	}
}

func (d *Daemon) resolveRequestHomeDir(ctx context.Context, u *url.URL) string {
	slug := strings.TrimSpace(u.Query().Get("home"))
	if slug != "" {
		if found, err := d.homes.GetBySlug(ctx, slug); err == nil && found != nil {
			return found.Path
		}
	}

	explicitDir := strings.TrimSpace(u.Query().Get("homeDir"))
	if explicitDir != "" {
		resolvedDir := absCleanPath(explicitDir)
		d.touchHomeIfDir(ctx, resolvedDir, "")
		return resolvedDir
	}

	return d.defaultHomeDir
}

// ListHomes returns all registered home homes enriched with skill and baba counts.
func (d *Daemon) ListHomes(ctx context.Context) (contracts.ApiHomesResponse, error) {
	return d.listHomesIn(ctx, "")
}

// listHomesIn is ListHomes limited to the home at onlyDir, or every home when onlyDir is empty.
func (d *Daemon) listHomesIn(ctx context.Context, onlyDir string) (contracts.ApiHomesResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	records, err := d.homes.List(ctx)
	if err != nil {
		return contracts.ApiHomesResponse{}, err
	}
	saved, _ := d.saves.List(ctx)
	live := d.babas.List(false)

	summaries := make([]contracts.ApiHomeSummary, 0, len(records))
	defaultAbs := absCleanPath(d.defaultHomeDir)
	defaultSlug := ""
	userHomeDir, _ := os.UserHomeDir()

	for _, rec := range records {
		normalized := absCleanPath(rec.Path)
		if onlyDir != "" && normalized != onlyDir {
			continue
		}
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
			if p.Runtime != contracts.BabaRuntimeClosed && absCleanPath(p.HomeDir) == normalized {
				openIDs[p.BabaID] = struct{}{}
			}
		}
		for _, rec := range d.snapshotOpenBabas() {
			if absCleanPath(rec.HomeDir) == normalized {
				openIDs[rec.BabaID] = struct{}{}
			}
		}
		openBabas := len(openIDs)
		savedBabas := 0
		for _, s := range saved {
			if absCleanPath(s.HomeDir) == normalized {
				savedBabas++
			}
		}

		if normalized == defaultAbs {
			defaultSlug = rec.Slug
		}

		var gitMeta fspicker.GitMetadata
		if exists {
			gitMeta = fspicker.InspectGit(normalized)
		}

		summaries = append(summaries, contracts.ApiHomeSummary{
			HomeRecord:  rec,
			DisplayPath: fspicker.ShortenHomePath(normalized, userHomeDir),
			IsGit:       gitMeta.IsGit,
			IsWorktree:  gitMeta.IsWorktree,
			Branch:      gitMeta.Branch,
			RepoRoot:    gitMeta.RepoRoot,
			Exists:      exists,
			SkillCount:  skillCount,
			OpenBabas:   openBabas,
			SavedBabas:  savedBabas,
		})
	}

	return contracts.ApiHomesResponse{
		Homes:           summaries,
		DefaultHomeSlug: defaultSlug,
	}, nil
}

// AddHome registers an existing local directory as a home home.
func (d *Daemon) AddHome(ctx context.Context, req contracts.ApiAddHomeRequest) (contracts.ApiHomeSummary, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	rawPath := strings.TrimSpace(req.Path)
	if rawPath == "" {
		return contracts.ApiHomeSummary{}, fmt.Errorf("Home directory path is required")
	}

	userHomeDir, _ := os.UserHomeDir()
	normalized := fspicker.ExpandUserPath(rawPath, userHomeDir)
	info, err := os.Stat(normalized)
	if err != nil || !info.IsDir() {
		return contracts.ApiHomeSummary{}, fmt.Errorf("Directory not found: %s", normalized)
	}

	rec, err := d.homes.Touch(ctx, normalized, req.Name)
	if err != nil {
		return contracts.ApiHomeSummary{}, err
	}
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"slug": rec.Slug})

	all, err := d.ListHomes(ctx)
	if err == nil {
		for _, p := range all.Homes {
			if p.Slug == rec.Slug {
				return p, nil
			}
		}
	}

	return contracts.ApiHomeSummary{
		HomeRecord: rec,
		Exists:     true,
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
		DataDir:         d.paths.Root,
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
