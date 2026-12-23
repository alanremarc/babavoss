// How a baba is found, opened, woken, put to sleep, and deleted.
package voss

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"sort"
	"strings"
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

func (d *Voss) awake(babaID string) bool {
	info, ok := d.babas.Get(babaID)
	return ok && info.Status != contracts.BabaAsleep
}

func stateOf(env *contracts.SavedBaba) any {
	if env == nil {
		return nil
	}
	return env.State
}

// hydrate reads what the baba's folder holds. A sleeping baba takes its gen, names, and home from there, since another
// voss or a moved folder may have changed them. An awake one knows better itself. Caller holds the slot.
func (d *Voss) hydrate(ctx context.Context, slot *babaRuntimeSlot) (*contracts.SavedBaba, error) {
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
		if info, _ := d.babas.Get(slot.babaID); info.Gen != gen {
			d.babas.SetGen(slot.babaID, gen)
		}
	}
	return saved, nil
}

func (d *Voss) setHome(slot *babaRuntimeSlot, homeDir string) {
	if homeDir == slot.getHomeDir() {
		return
	}
	slot.setHomeDir(homeDir)
	d.babas.Register(slot.babaID, slot.skill, homeDir, 0)
}

// save writes a baba's state into its home, or into the place the home was moved to.
func (d *Voss) save(ctx context.Context, slot *babaRuntimeSlot, env contracts.SavedBaba) error {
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

// saveState asks the VM for the baba's state and saves it at gen.
func (d *Voss) saveState(ctx context.Context, slot *babaRuntimeSlot, vm *vmConnection, gen int) error {
	state, err := askVM[any](ctx, d, vm, func(id string) contracts.VossToVM {
		return contracts.VossToVM{Type: "dump", ID: id}
	})
	if err != nil {
		return err
	}
	return d.save(ctx, slot, slot.envelope(gen, state))
}

// changed says whether an awake baba holds anything worth keeping. A sleeping one is judged by its folder.
func (d *Voss) changed(slot *babaRuntimeSlot) bool {
	info, _ := d.babas.Get(slot.babaID)
	return info.Gen > 0 || slot.getIdentity().chosen
}

// settle ends a baba's run on this voss. A baba in which nothing changed leaves nothing behind; any other is free for
// the next voss. It reports whether the baba still has a folder. Caller holds the slot.
func (d *Voss) settle(ctx context.Context, slot *babaRuntimeSlot) bool {
	if d.awake(slot.babaID) {
		return true
	}
	return d.tidy(ctx, slot.babaID)
}

func (d *Voss) tidy(ctx context.Context, babaID string) bool {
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
	if claim != nil { // with none to clear, a claim there now is one another voss has just made
		_ = d.saves.SetClaim(homeDir, babaID, nil)
	}
	return true
}

// tidyAll clears what a voss that ended without closing its babas left: claims, and babas in which nothing changed.
func (d *Voss) tidyAll(ctx context.Context) {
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

// prepareLocked claims a baba, reads its state, and brings its code up to date, ready for a VM to start.
func (d *Voss) prepareLocked(ctx context.Context, slot *babaRuntimeSlot) (*contracts.SavedBaba, error) {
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

// wakeLocked returns the VM that runs the baba, and starts one when the baba sleeps. Caller holds the slot.
func (d *Voss) wakeLocked(ctx context.Context, slot *babaRuntimeSlot) (*vmConnection, error) {
	slot.touch()
	defer slot.touch() // waking takes time, and the rest time counts from its end
	if vm := d.vmOf(slot); vm != nil {
		if err := vm.waitReady(ctx); err != nil {
			return nil, err
		}
		return vm, nil
	}
	// A VM whose connection just ended may still be on record.
	d.babas.DropVM(slot.babaID, "", contracts.BabaTransitionStopped)

	vm, err := d.startVMLocked(ctx, slot)
	if err != nil {
		d.logf("starting %s (%s) failed: %v", slot.babaID, slot.skill, err)
		d.stopVM(ctx, slot, "start failed")
		d.babas.DropVM(slot.babaID, "", contracts.BabaTransitionStopped)
		if len(slot.openScreens()) == 0 {
			d.settle(ctx, slot)
		}
		return nil, err
	}
	return vm, nil
}

// prepareForPage brings a baba's code up to date before a page loads from it, and starts its VM meanwhile.
func (d *Voss) prepareForPage(ctx context.Context, slot *babaRuntimeSlot) error {
	if d.awake(slot.babaID) && d.ownProgram(slot) != nil {
		return nil
	}
	if err := slot.acquire(ctx); err != nil {
		return err
	}
	if d.awake(slot.babaID) && d.ownProgram(slot) != nil {
		slot.release()
		return nil
	}
	if _, err := d.prepareLocked(ctx, slot); err != nil {
		d.settle(ctx, slot)
		slot.release()
		return err
	}
	go func() { // the page fetches its files while the VM starts, and its connection waits for the slot
		defer slot.release()
		_, _ = d.wakeLocked(context.Background(), slot)
	}()
	return nil
}

func (d *Voss) startVMLocked(ctx context.Context, slot *babaRuntimeSlot) (*vmConnection, error) {
	saved, err := d.prepareLocked(ctx, slot)
	if err != nil {
		return nil, err
	}
	program := slot.getProgram()
	if program == nil {
		return nil, fmt.Errorf("baba %s has no code", slot.babaID)
	}

	waitCh := make(chan struct{})
	slot.mu.Lock()
	slot.vmWaiters = append(slot.vmWaiters, waitCh)
	slot.mu.Unlock()
	defer func() {
		slot.mu.Lock()
		slot.vmWaiters = slices.DeleteFunc(slot.vmWaiters, func(ch chan struct{}) bool { return ch == waitCh })
		slot.mu.Unlock()
	}()

	token := d.mintLaunchToken(launchTokenRecord{BabaID: slot.babaID, Skill: slot.skill, HomeDir: slot.getHomeDir(), ForVM: true})
	instance, err := d.launchVM(ctx, slot, program, token)
	if err != nil {
		return nil, err
	}
	slot.mu.Lock()
	slot.vmInstance = instance
	slot.mu.Unlock()

	timer := time.NewTimer(10 * time.Second)
	defer timer.Stop()
	select {
	case <-waitCh:
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-timer.C:
		return nil, fmt.Errorf("Timed out waiting for the VM of %s (%s) to connect", slot.skill, slot.babaID)
	}

	vm := d.vmOf(slot)
	if vm == nil {
		return nil, fmt.Errorf("The VM for %s (%s) connected without taking the baba", slot.skill, slot.babaID)
	}
	if err := vm.waitReady(ctx); err != nil {
		return nil, err
	}
	if state := stateOf(saved); state != nil {
		// A program that refuses its state must not run on: its next action would write over that state.
		if _, err := askVM[any](ctx, d, vm, func(id string) contracts.VossToVM {
			return contracts.VossToVM{Type: "load", ID: id, State: state}
		}); err != nil {
			shape := errorShape(err)
			shape.Message = fmt.Sprintf("This baba cannot read its saved state: %s. The state is kept: reload the baba when its blueprint is fixed, or reset it to start over.", shape.Message)
			return nil, &rpcRemoteError{shape: shape}
		}
	}
	return vm, nil
}

func (d *Voss) generateUniqueBabaID(ctx context.Context, skill string) string {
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
func (d *Voss) knownBaba(ctx context.Context, babaID string) (*babaRuntimeSlot, error) {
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
func (d *Voss) resolveBaba(ctx context.Context, target, homeDir string) (*babaRuntimeSlot, error) {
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
	skill, err := d.resolveSkill(ctx, resolvedDir, target)
	if err != nil || skill == nil {
		return nil, fmt.Errorf(`Baba %q not found (run "baba list" or "baba open <skill>")`, target)
	}

	siblings := make(map[string]string)
	if all, err := d.ListBabas(ctx, true, false); err == nil {
		for _, baba := range babasIn(all.Babas, resolvedDir) {
			if baba.Skill == skill.Name {
				siblings[baba.BabaID] = displayName(baba.Name, baba.Title)
			}
		}
	}
	if len(siblings) == 0 {
		return nil, fmt.Errorf(`%q is a skill name, not a babaId. Run "baba open %s" to create a baba first`, target, skill.Name)
	}
	labels := make([]string, 0, len(siblings))
	for id, name := range siblings {
		if name != "" {
			id = fmt.Sprintf(`%s ("%s")`, id, name)
		}
		labels = append(labels, id)
	}
	sort.Strings(labels)
	return nil, fmt.Errorf(`%q is a skill name, not a babaId. Its babas here: %s — pass an explicit babaId or run "baba open %s"`, target, strings.Join(labels, ", "), skill.Name)
}

// displayName is what a list calls a baba: its name, and what it is about now.
func displayName(name, title string) string {
	return strings.Trim(strings.TrimSpace(name)+" · "+strings.TrimSpace(title), " ·")
}

// stopVM ends the VM that runs a baba. Its screens stay connected.
func (d *Voss) stopVM(ctx context.Context, slot *babaRuntimeSlot, closeReason string) {
	slot.mu.Lock()
	instance, vm := slot.vmInstance, slot.vm
	slot.vmInstance, slot.vm = nil, nil
	slot.mu.Unlock()

	d.stopInstance(instance)
	if vm != nil {
		vm.close(websocket.StatusNormalClosure, closeReason)
	}
	if d.hostCalls != nil {
		_ = d.hostCalls.CloseWatches(ctx, slot.babaID)
	}
}

// stopVMAndScreens ends the baba's VM and closes the connection of every screen.
func (d *Voss) stopVMAndScreens(ctx context.Context, slot *babaRuntimeSlot, closeReason string) {
	d.stopVM(ctx, slot, closeReason)
	slot.mu.Lock()
	screens := slot.screens
	slot.screens = make(map[string]*screen)
	slot.mu.Unlock()
	for _, tab := range screens {
		tab.close(websocket.StatusNormalClosure, closeReason)
	}
}

func (d *Voss) acquireSlotForTeardown(ctx context.Context, slot *babaRuntimeSlot, closeReason string) error {
	if slot.acquireWithTimeout(500 * time.Millisecond) {
		return nil
	}
	d.stopVMAndScreens(ctx, slot, closeReason)
	return slot.acquire(ctx)
}

// OpenBaba makes a new baba of a skill, or returns to the one named by BabaID, and wakes it.
func (d *Voss) OpenBaba(ctx context.Context, req contracts.ApiOpenBabaRequest) (contracts.ApiOpenBabaResponse, error) {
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
		skill, err := d.resolveSkill(ctx, homeDir, req.Skill)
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
		_, err := d.wakeLocked(ctx, slot)
		slot.release()
		if err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
	}

	homeDir = slot.getHomeDir()
	info, _ := d.babas.Get(babaID)
	d.recordOpenBaba(slot)
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"babaId": babaID})

	return contracts.ApiOpenBabaResponse{
		BabaID:    babaID,
		Skill:     slot.skill,
		Name:      slot.getName(),
		Status:    info.Status,
		Gen:       info.Gen,
		URL:       d.babaURL(slot.skill, babaID),
		StudioURL: d.studioBabaURL(ctx, homeDir, babaID),
		Resumed:   resumed,
	}, nil
}

// CloseBaba saves a baba and stops it. It can be opened again, unless nothing in it ever changed: then nothing is left of it.
func (d *Voss) CloseBaba(ctx context.Context, target string, req contracts.ApiHomeRequest) (contracts.ApiCloseBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, err := d.resolveBaba(ctx, target, req.HomeDir)
	if err != nil {
		return contracts.ApiCloseBabaResponse{}, err
	}
	if err := d.acquireSlotForTeardown(ctx, slot, "baba asleep"); err != nil {
		return contracts.ApiCloseBabaResponse{}, err
	}
	defer slot.release()
	gen, kept := d.sleepLocked(ctx, slot, contracts.BabaTransitionClose)
	return contracts.ApiCloseBabaResponse{OK: true, BabaID: slot.babaID, Gen: gen, Saved: kept}, nil
}

// sleepLocked saves a baba, stops its VM, and closes its screens. It reports the baba's gen and whether anything of it
// is kept. Caller holds the slot.
func (d *Voss) sleepLocked(ctx context.Context, slot *babaRuntimeSlot, reason contracts.BabaTransitionReason) (int, bool) {
	babaID := slot.babaID
	slot.cancelTimers()
	if vm := d.vmOf(slot); vm != nil && d.changed(slot) {
		info, _ := d.babas.Get(babaID)
		// A baba too busy to answer keeps its last save, which already holds every acknowledged change.
		_ = d.saveState(ctx, slot, vm, info.Gen)
	}
	d.stopVMAndScreens(ctx, slot, "baba asleep")
	if effect, _ := d.babas.Sleep(babaID, reason); effect != nil {
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:     nowISO(),
			BabaID: babaID,
			Skill:  slot.skill,
			Actor:  contracts.AuditActorSystem,
			Kind:   contracts.AuditKindBaba,
			From:   effect.From,
			To:     effect.To,
			Reason: string(reason),
		})
	}

	_, _ = d.hydrate(ctx, slot)
	info, _ := d.babas.Get(babaID)
	kept := d.settle(ctx, slot)
	d.removeOpenBaba(babaID)
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"babaId": babaID})
	if !kept {
		d.forgetSlot(babaID)
	}
	return info.Gen, kept
}

// rest puts babas to sleep that nobody looks at and nobody used for a while, so that awake means in use.
func (d *Voss) rest() {
	every := max(d.restAfter/4, 10*time.Millisecond)
	ticker := time.NewTicker(min(every, time.Minute))
	defer ticker.Stop()
	for {
		select {
		case <-d.closingCh:
			return
		case <-ticker.C:
		}
		d.slotsMu.RLock()
		slots := make([]*babaRuntimeSlot, 0, len(d.slots))
		for _, slot := range d.slots {
			slots = append(slots, slot)
		}
		d.slotsMu.RUnlock()
		for _, slot := range slots {
			d.restIfUnused(slot)
		}
	}
}

func (d *Voss) restIfUnused(slot *babaRuntimeSlot) {
	unused := func() bool {
		info, ok := d.babas.Get(slot.babaID)
		return ok && info.Status == contracts.BabaAwake && slot.unusedFor() >= d.restAfter &&
			len(slot.openScreens()) == 0 && len(d.heldFor(slot.babaID)) == 0
	}
	if !unused() || d.isStopped() || !slot.acquireWithTimeout(50*time.Millisecond) {
		return
	}
	defer slot.release()
	if unused() && !slot.hasOps() {
		d.sleepLocked(context.Background(), slot, contracts.BabaTransitionUnused)
	}
}

func (d *Voss) forgetSlot(babaID string) {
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
func (d *Voss) DeleteBaba(ctx context.Context, babaID string) (DeleteBabaResponse, error) {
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
		d.stopVMAndScreens(ctx, slot, "baba deleted")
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
