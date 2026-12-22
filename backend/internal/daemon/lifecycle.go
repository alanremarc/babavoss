// How a baba is found, opened, woken, put to sleep, and deleted.
package daemon

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// DeleteBabaResponse is returned by DELETE /__api/babas/<babaId>.
type DeleteBabaResponse struct {
	OK      bool   `json:"ok"`
	BabaID  string `json:"babaId"`
	Removed bool   `json:"removed"`
}

func (d *Daemon) awake(babaID string) bool {
	snap, ok := d.babas.Get(babaID)
	return ok && snap.State != contracts.BabaStateClosed
}

func stateOf(env *contracts.SaveEnvelope) any {
	if env == nil {
		return nil
	}
	return env.State
}

// hydrate reads what the baba's folder holds. A sleeping baba takes its gen, names, and home from there, since another
// host or a moved folder may have changed them. An awake one knows better itself. Caller holds the slot.
func (d *Daemon) hydrate(ctx context.Context, slot *babaRuntimeSlot) (*contracts.SaveEnvelope, error) {
	if !d.awake(slot.babaID) {
		if home := d.saves.Find(ctx, slot.babaID); home != "" {
			d.setHome(slot, home)
		}
	}
	saved, err := d.saves.Load(ctx, slot.babaID)
	if err != nil {
		return nil, err
	}
	if !d.awake(slot.babaID) {
		slot.take(saved)
		gen := 0
		if saved != nil {
			gen = saved.Gen
		}
		if snap, _ := d.babas.Get(slot.babaID); snap.Gen != gen {
			d.babas.SetGen(slot.babaID, gen)
		}
	}
	return saved, nil
}

func (d *Daemon) setHome(slot *babaRuntimeSlot, homeDir string) {
	if homeDir == slot.getHomeDir() {
		return
	}
	slot.setHomeDir(homeDir)
	d.babas.Register(slot.babaID, slot.skill, homeDir, 0)
}

// save writes a baba's state into its home, or into the place the home was moved to.
func (d *Daemon) save(ctx context.Context, slot *babaRuntimeSlot, env contracts.SaveEnvelope) error {
	err := d.saves.Save(ctx, env)
	if !errors.Is(err, contracts.ErrHomeGone) {
		return err
	}
	home := d.saves.Find(ctx, env.BabaID)
	if home == "" {
		return err
	}
	d.setHome(slot, home)
	env.HomeDir = home
	return d.saves.Save(ctx, env)
}

func (d *Daemon) persistCheckpoint(ctx context.Context, slot *babaRuntimeSlot, leader *connectedClient, gen int) error {
	state, err := callClient[any](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{Type: "vm_dump", ID: id}
	})
	if err != nil {
		return err
	}
	return d.save(ctx, slot, slot.envelope(gen, state))
}

// changed says whether an awake baba holds anything worth keeping. A sleeping one is judged by its folder.
func (d *Daemon) changed(slot *babaRuntimeSlot) bool {
	snap, _ := d.babas.Get(slot.babaID)
	return snap.Gen > 0 || slot.getIdentity().chosen
}

// settle ends a baba's run on this host. A baba in which nothing changed leaves nothing behind; any other is free for
// the next host. It reports whether the baba still has a folder. Caller holds the slot.
func (d *Daemon) settle(ctx context.Context, slot *babaRuntimeSlot) bool {
	if d.awake(slot.babaID) || slot.expectsPage() {
		return true
	}
	return d.tidy(ctx, slot.babaID)
}

func (d *Daemon) tidy(ctx context.Context, babaID string) bool {
	homeDir := d.saves.Find(ctx, babaID)
	if homeDir == "" {
		return false
	}
	claim := d.saves.Claim(homeDir, babaID)
	if d.claimElsewhere(homeDir, babaID) != nil {
		return true
	}
	removed, err := d.saves.RemoveUnchanged(ctx, homeDir, babaID)
	if err != nil { // a state that cannot be read is not an empty one
		d.logf("the baba %s is left as it is: %v", babaID, err)
	}
	if removed {
		return d.saves.Find(ctx, babaID) != ""
	}
	if claim != nil { // with none to clear, a claim there now is one another host has just made
		_ = d.saves.SetClaim(homeDir, babaID, nil)
	}
	return true
}

// tidyAll clears what hosts that ended without closing their babas left: claims, and babas in which nothing changed.
func (d *Daemon) tidyAll(ctx context.Context) {
	stored, err := d.saves.List(ctx)
	if err != nil {
		return
	}
	for _, baba := range stored {
		if baba.Claim != nil || !baba.Save.Changed() {
			d.tidy(ctx, baba.BabaID)
		}
	}
}

// expectPage keeps a sleeping baba ready for the page that is loading it, and settles it when that page never connects.
func (d *Daemon) expectPage(slot *babaRuntimeSlot) {
	slot.mu.Lock()
	defer slot.mu.Unlock()
	if slot.pageTimer != nil {
		slot.pageTimer.Stop()
	}
	var timer *time.Timer
	timer = time.AfterFunc(d.pageWait, func() {
		if d.isStopped() || slot.acquire(context.Background()) != nil {
			return
		}
		defer slot.release()
		slot.mu.Lock()
		stale := slot.pageTimer != timer
		if !stale {
			slot.pageTimer = nil
			slot.reloading = false
		}
		slot.mu.Unlock()
		if !stale && !d.isStopped() {
			d.settle(context.Background(), slot)
		}
	})
	slot.pageTimer = timer
}

// prepareForPage gives a baba its code before a page loads it.
func (d *Daemon) prepareForPage(ctx context.Context, slot *babaRuntimeSlot) error {
	ready := func() bool { return d.awake(slot.babaID) && d.ownProgram(slot) != nil }
	if ready() {
		return nil
	}
	if err := slot.acquire(ctx); err != nil {
		return err
	}
	defer slot.release()
	if ready() {
		return nil
	}
	if _, err := d.wakeLocked(ctx, slot); err != nil {
		d.settle(ctx, slot)
		return err
	}
	if !d.awake(slot.babaID) {
		d.expectPage(slot)
	}
	return nil
}

// wakeLocked claims a baba, reads its state, and brings its code up to date, ready for a runtime to start.
func (d *Daemon) wakeLocked(ctx context.Context, slot *babaRuntimeSlot) (*contracts.SaveEnvelope, error) {
	saved, err := d.hydrate(ctx, slot)
	if err != nil {
		return nil, err
	}
	if err := d.claim(slot); err != nil {
		return nil, err
	}
	d.bornLocked(ctx, slot)
	_, err = d.followBlueprint(ctx, slot, func() (any, error) { return stateOf(saved), nil }, false)
	return saved, err
}

// ensureLeaderLocked returns the client that runs the baba, starting a headless VM when it sleeps.
// Caller MUST hold slot.opSem.
func (d *Daemon) ensureLeaderLocked(ctx context.Context, slot *babaRuntimeSlot) (*connectedClient, error) {
	if existing := d.getLeaderClient(slot); existing != nil {
		if err := existing.waitReady(ctx); err != nil {
			return nil, err
		}
		return existing, nil
	}
	// The page left and may come back, as on a browser reload. It then takes the baba over from the VM started here.
	d.babas.CloseBaba(slot.babaID, contracts.BabaTransitionReload)

	leader, err := d.startHeadlessLocked(ctx, slot)
	if err != nil {
		d.logf("starting %s (%s) without a browser failed: %v", slot.babaID, slot.skill, err)
		d.stopSlotRuntimes(ctx, slot, "start failed")
		d.babas.CloseBaba(slot.babaID, contracts.BabaTransitionClose)
		d.settle(ctx, slot)
		return nil, err
	}
	return leader, nil
}

func (d *Daemon) startHeadlessLocked(ctx context.Context, slot *babaRuntimeSlot) (*connectedClient, error) {
	saved, err := d.wakeLocked(ctx, slot)
	if err != nil {
		return nil, err
	}
	program := slot.getProgram()
	if program == nil {
		return nil, fmt.Errorf("baba %s has no code", slot.babaID)
	}

	waitCh := make(chan struct{})
	slot.mu.Lock()
	slot.waitingLeaders = append(slot.waitingLeaders, waitCh)
	slot.mu.Unlock()
	defer func() {
		slot.mu.Lock()
		slot.waitingLeaders = slices.DeleteFunc(slot.waitingLeaders, func(ch chan struct{}) bool { return ch == waitCh })
		slot.mu.Unlock()
	}()

	token := d.mintLaunchToken(launchTokenRecord{BabaID: slot.babaID, Skill: slot.skill, HomeDir: slot.getHomeDir(), Headless: true})
	instance, err := d.launchHeadless(ctx, slot, program, token)
	if err != nil {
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
		return nil, ctx.Err()
	case <-timer.C:
		return nil, fmt.Errorf("Timed out waiting for headless VM for %s (%s) to connect", slot.skill, slot.babaID)
	}

	leader := d.getLeaderClient(slot)
	if leader == nil {
		return nil, fmt.Errorf("Headless VM for %s (%s) connected without acquiring baba", slot.skill, slot.babaID)
	}
	if err := leader.waitReady(ctx); err != nil {
		return nil, err
	}
	if state := stateOf(saved); state != nil {
		// A program that refuses its state must not run on: its next action would write over that state.
		if _, err := callClient[any](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
			return contracts.RpcDaemonToClient{Type: "vm_load", ID: id, Snapshot: state}
		}); err != nil {
			return nil, err
		}
	}
	return leader, nil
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
		if d.getSlot(candidate) != nil || d.saves.Find(ctx, candidate) != "" {
			continue
		}
		if _, open := d.getOpenBaba(candidate); open {
			continue
		}
		return candidate
	}
	return fmt.Sprintf("%s-%d", base, time.Now().UnixNano())
}

// knownBaba finds a baba by its id: awake or used before, in a home, or open but never changed. It returns nil when no such baba exists.
func (d *Daemon) knownBaba(ctx context.Context, babaID string) (*babaRuntimeSlot, error) {
	if slot := d.getSlot(babaID); slot != nil {
		return slot, nil
	}
	open, isOpen := d.getOpenBaba(babaID)
	if home := d.saves.Find(ctx, babaID); home != "" {
		saved, err := d.saves.Load(ctx, babaID)
		if err != nil {
			return nil, err
		}
		skill := open.Skill
		if saved != nil {
			skill = saved.Skill
		} else if code, _ := d.saves.Code(home, babaID); code != nil {
			skill = code.Manifest.Name
		}
		if skill != "" {
			slot := d.getOrCreateSlot(babaID, skill, home)
			if saved != nil {
				slot.take(saved)
				d.babas.SetGen(babaID, saved.Gen)
			}
			return slot, nil
		}
	}
	if !isOpen {
		return nil, nil
	}
	home := open.HomeDir
	if home == "" {
		home = d.defaultHomeDir
	}
	slot := d.getOrCreateSlot(babaID, open.Skill, home)
	slot.setTitle(open.Title)
	slot.setBirth(open.Birth)
	return slot, nil
}

// resolveBaba finds the baba an agent or a person names. A bare skill name is refused with the babas it could mean.
func (d *Daemon) resolveBaba(ctx context.Context, target, homeDir string) (*babaRuntimeSlot, error) {
	if slot, err := d.knownBaba(ctx, target); slot != nil || err != nil {
		return slot, err
	}
	d.meetHome(ctx, homeDir)
	if slot, err := d.knownBaba(ctx, target); slot != nil || err != nil {
		return slot, err
	}

	resolvedDir := absCleanPath(strings.TrimSpace(homeDir))
	if resolvedDir == "" {
		resolvedDir = d.defaultHomeDir
	}
	skill, err := d.resolveSkillForRuntime(ctx, resolvedDir, target)
	if err != nil || skill == nil {
		return nil, fmt.Errorf(`Baba %q not found (run "baba list" or "baba open <skill>")`, target)
	}

	tabs := make(map[string]string)
	if all, err := d.ListBabas(ctx, true, false); err == nil {
		for _, baba := range babasIn(all.Babas, resolvedDir) {
			if baba.Skill == skill.Name {
				tabs[baba.BabaID] = displayName(baba.Name, baba.Title)
			}
		}
	}
	if len(tabs) == 0 {
		return nil, fmt.Errorf(`%q is a skill name, not a babaId. Run "baba open %s" to create a tab first`, target, skill.Name)
	}
	labels := make([]string, 0, len(tabs))
	for id, name := range tabs {
		if name != "" {
			id = fmt.Sprintf(`%s ("%s")`, id, name)
		}
		labels = append(labels, id)
	}
	sort.Strings(labels)
	return nil, fmt.Errorf(`%q is a skill name, not a babaId. Available tabs: %s — pass an explicit babaId or run "baba open %s"`, target, strings.Join(labels, ", "), skill.Name)
}

// displayName is what a list calls a baba: its name, and what it is about now.
func displayName(name, title string) string {
	return strings.Trim(strings.TrimSpace(name)+" · "+strings.TrimSpace(title), " ·")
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

	d.stopInstance(toStop)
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

// OpenBaba starts a new baba of a skill, or returns to the one named by BabaID.
func (d *Daemon) OpenBaba(ctx context.Context, req contracts.ApiOpenBabaRequest) (contracts.ApiOpenBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	homeDir := d.defaultHomeDir
	if strings.TrimSpace(req.HomeDir) != "" {
		homeDir = absCleanPath(req.HomeDir)
	}

	babaID := strings.TrimSpace(req.BabaID)
	var slot *babaRuntimeSlot
	if babaID != "" {
		if !core.IsValidSlug(babaID) {
			return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`Invalid babaId %q: expected lowercase alphanumeric slug with hyphens`, babaID)
		}
		known, err := d.knownBaba(ctx, babaID)
		if err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		if known != nil && known.skill != req.Skill {
			return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`babaId %q belongs to skill %q, not %q`, babaID, known.skill, req.Skill)
		}
		slot = known
	}
	resumed := slot != nil
	if slot == nil || d.ownProgram(slot) == nil { // a baba with its own code opens even when its skill is gone
		if slot != nil {
			homeDir = slot.getHomeDir()
		}
		skill, err := d.resolveSkillForRuntime(ctx, homeDir, req.Skill)
		if err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		if skill == nil {
			return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`Skill "%s" not found in %s`, req.Skill, homeDir)
		}
		if slot == nil {
			if babaID == "" {
				babaID = d.generateUniqueBabaID(ctx, skill.Name)
			}
			slot = d.getOrCreateSlot(babaID, skill.Name, homeDir)
		}
		slot.setSkillSource(skill.Source)
	}

	if !d.awake(babaID) {
		if err := slot.acquire(ctx); err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		_, err := d.hydrate(ctx, slot)
		if err == nil {
			err = d.checkHere(slot)
		}
		if err == nil {
			d.bornLocked(ctx, slot)
		}
		if err == nil && req.Headless {
			_, err = d.ensureLeaderLocked(ctx, slot)
		}
		slot.release()
		if err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
	}

	homeDir = slot.getHomeDir()
	snap, _ := d.babas.Get(babaID)
	d.recordOpenBaba(slot)
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"babaId": babaID})

	return contracts.ApiOpenBabaResponse{
		BabaID:    babaID,
		Skill:     slot.skill,
		Name:      slot.getName(),
		Runtime:   snap.Runtime,
		Gen:       snap.Gen,
		URL:       d.babaURL(slot.skill, babaID),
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
			if leader == nil || !ok || !d.changed(slot) {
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

// CloseBaba saves a baba and stops it. It can be opened again, unless nothing in it ever changed: then nothing is left of it.
func (d *Daemon) CloseBaba(ctx context.Context, req contracts.ApiCloseBabaRequest) (contracts.ApiCloseBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, err := d.resolveBaba(ctx, req.BabaID, req.HomeDir)
	if err != nil {
		return contracts.ApiCloseBabaResponse{}, err
	}
	babaID := slot.babaID
	if err := d.acquireSlotForTeardown(ctx, slot, "baba closed"); err != nil {
		return contracts.ApiCloseBabaResponse{}, err
	}
	defer slot.release()
	slot.cancelTimers()

	if leader := d.getLeaderClient(slot); leader != nil && d.changed(slot) {
		snap, _ := d.babas.Get(babaID)
		// A baba too busy to answer keeps its last save, which already holds every acknowledged change.
		_ = d.persistCheckpoint(ctx, slot, leader, snap.Gen)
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

	_, _ = d.hydrate(ctx, slot)
	snap, _ := d.babas.Get(babaID)
	kept := d.settle(ctx, slot)
	d.removeOpenBaba(babaID)
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"babaId": babaID})
	if !kept {
		d.forgetSlot(babaID)
	}

	return contracts.ApiCloseBabaResponse{OK: true, BabaID: babaID, Gen: snap.Gen, Saved: kept}, nil
}

func (d *Daemon) forgetSlot(babaID string) {
	d.slotsMu.Lock()
	slot := d.slots[babaID]
	delete(d.slots, babaID)
	d.slotsMu.Unlock()
	if slot != nil {
		slot.mu.Lock()
		slot.forgotten = true
		slot.mu.Unlock()
	}
	d.babas.Remove(babaID)
}

// DeleteBaba stops a baba and removes its folder.
func (d *Daemon) DeleteBaba(ctx context.Context, babaID string) (DeleteBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	home := d.saves.Find(ctx, babaID)
	removed := home != ""

	if slot := d.getSlot(babaID); slot != nil {
		removed = true
		if err := d.checkHere(slot); err != nil {
			return DeleteBabaResponse{}, err
		}
		if err := d.acquireSlotForTeardown(ctx, slot, "baba deleted"); err != nil {
			return DeleteBabaResponse{}, err
		}
		defer slot.release()
		slot.cancelTimers()
		d.stopSlotRuntimes(ctx, slot, "baba deleted")
	} else if home != "" {
		if err := runsElsewhere(babaID, d.claimElsewhere(home, babaID)); err != nil {
			return DeleteBabaResponse{}, err
		}
	}
	if err := d.saves.Remove(ctx, babaID); err != nil {
		return DeleteBabaResponse{}, err
	}

	d.cursors.ClearBaba(babaID)
	removed = d.removeOpenBaba(babaID) || removed
	d.forgetSlot(babaID)
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"babaId": babaID})

	return DeleteBabaResponse{OK: true, BabaID: babaID, Removed: removed}, nil
}
