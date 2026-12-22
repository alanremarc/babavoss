// How a baba is found, opened, woken, put to sleep, and deleted.
package daemon

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"net/url"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/adapters/headless"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// DeleteBabaResponse is returned by DELETE /__api/babas/<babaId>.
type DeleteBabaResponse struct {
	OK      bool   `json:"ok"`
	BabaID  string `json:"babaId"`
	Removed bool   `json:"removed"`
}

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
