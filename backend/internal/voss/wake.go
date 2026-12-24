// Waking: a run begins. A VM boots the firmware at the baba's path on its saved state.
package voss

import (
	"context"
	"fmt"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// vmOf returns the VM that runs the baba, or nil while it sleeps or starts, and when the VM ended.
func (v *Voss) vmOf(baba *liveBaba) contracts.VM {
	info, _ := v.babas.Get(baba.id)
	baba.mu.Lock()
	defer baba.mu.Unlock()
	if info.VMID == nil || baba.vm == nil || baba.vm.ID() != *info.VMID {
		return nil
	}
	select {
	case <-baba.vm.Done():
		return nil
	default:
		return baba.vm
	}
}

// wake returns the VM that runs the baba, and starts one when the baba sleeps. Caller has the turn.
func (v *Voss) wake(ctx context.Context, baba *liveBaba) (contracts.VM, error) {
	baba.touch()
	defer baba.touch() // waking takes time, and the rest time counts from its end
	if vm := v.vmOf(baba); vm != nil {
		return vm, nil
	}
	// A VM that just ended may still be on record.
	v.babas.DropVM(baba.id, "", contracts.BabaTransitionStopped)

	vm, err := v.startRun(ctx, baba)
	if err != nil {
		v.logf("starting %s (%s) failed: %v", baba.id, baba.tool(), err)
		v.stopVM(ctx, baba)
		v.babas.DropVM(baba.id, "", contracts.BabaTransitionStopped)
		if len(baba.openScreens()) == 0 {
			v.settle(ctx, baba.id)
		}
		return nil, v.noteWaits(baba, err)
	}
	baba.learn(func(known *facts) { known.waits = nil })
	return vm, nil
}

// prepare claims a baba, reads its state, and reads the firmware at its path, ready for a VM to start. Caller has the turn.
func (v *Voss) prepare(ctx context.Context, baba *liveBaba) (*contracts.SavedBaba, *contracts.DiscoveredTool, error) {
	saved, err := v.readFolder(ctx, baba)
	if err != nil {
		return nil, nil, err
	}
	if err := v.claim(baba); err != nil {
		return nil, nil, err
	}
	if file := baba.facts().firmware; file != "" {
		v.watch(file) // also when nothing is there, for then the baba waits for it
	}
	firmware, err := v.firmwareOf(ctx, baba)
	if err != nil {
		return nil, nil, err
	}
	baba.learn(func(known *facts) { known.loaded, known.tool = firmware, firmware.Name })
	v.babas.SetTool(baba.id, firmware.Name)
	v.giveBirth(ctx, baba)
	return saved, firmware, nil
}

// prepareForPage reads the firmware of a sleeping baba before a page loads its screen, and wakes the baba meanwhile.
func (v *Voss) prepareForPage(ctx context.Context, baba *liveBaba) error {
	if v.awake(baba.id) {
		return nil
	}
	if err := baba.acquire(ctx); err != nil {
		return err
	}
	if v.awake(baba.id) {
		baba.release()
		return nil
	}
	if _, _, err := v.prepare(ctx, baba); err != nil {
		if len(baba.openScreens()) == 0 {
			v.settle(ctx, baba.id)
		}
		baba.release()
		return v.noteWaits(baba, err)
	}
	go func() { // the page fetches its files while the VM starts, and its connection waits for the turn
		defer baba.release()
		_, _ = v.wake(context.Background(), baba)
	}()
	return nil
}

// startRun loads a baba's firmware and state, and boots the one on the other. It fails with cannotRun when the firmware is
// what keeps the baba from waking.
func (v *Voss) startRun(ctx context.Context, baba *liveBaba) (contracts.VM, error) {
	saved, firmware, err := v.prepare(ctx, baba)
	if err != nil {
		return nil, err
	}
	vm, err := v.startVM(ctx, baba, firmware)
	if err != nil {
		return nil, err
	}
	baba.learn(func(known *facts) { known.onlyHot = false })
	found := foundIn(saved)
	// Firmware that refuses at boot must not run on: its next action would write over the state it refused.
	if err := v.askBoot(ctx, vm, found); err != nil {
		baba.mu.Lock()
		ended := baba.vm != vm
		baba.mu.Unlock()
		if ended || ctx.Err() != nil { // somebody ended the run, and that says nothing about the firmware
			return nil, err
		}
		return nil, didNotBoot(firmware, found, err)
	}
	return vm, nil
}

// startVM gives a sleeping baba to a new VM and returns once its firmware is ready to boot. Caller has the turn; stopVM ends the
// start without it.
func (v *Voss) startVM(ctx context.Context, baba *liveBaba, firmware *contracts.DiscoveredTool) (contracts.VM, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	id := "vm-" + randomHex(4)
	effect, _, err := v.babas.Wake(baba.id, id)
	if err != nil {
		return nil, err
	}
	baba.mu.Lock()
	baba.cancelStart = cancel
	baba.mu.Unlock()
	seed, startedAt := newSeed(), time.Now()
	if effect != nil {
		v.record(context.WithoutCancel(ctx), baba, contracts.AuditEvent{
			TS: iso(startedAt), Actor: contracts.AuditActorSystem, Kind: contracts.AuditKindBaba,
			From: effect.From, To: effect.To, Reason: string(effect.Reason), Seed: seed,
		})
		v.tellBabaChanged(baba.id)
	}
	vm, err := v.vms.Launch(ctx, contracts.VMSpec{
		ID:     id,
		BabaID: baba.id,
		Tool:   *firmware,
		Code:   firmware.Code,
		Calls:  babaCalls{v: v, babaID: baba.id},

		Seed:      seed,
		StartedAt: startedAt,
	})

	baba.mu.Lock()
	baba.cancelStart = nil
	stopped := ctx.Err() != nil || v.isStopped()
	if err == nil && !stopped {
		baba.vm = vm
	}
	baba.mu.Unlock()
	if err != nil && !stopped {
		return nil, didNotStart(firmware, err)
	}
	if err != nil {
		return nil, err
	}
	if stopped {
		endVM(vm)
		return nil, fmt.Errorf("the VM %s was stopped while it started", id)
	}
	go v.followVM(baba, vm)
	return vm, nil
}

// followVM waits for a VM to end. One the voss stopped itself has already lost the baba, and nothing is left to do.
// One that ended by itself leaves the baba asleep, with its screens waiting: the next request starts a new VM from the
// last save.
func (v *Voss) followVM(baba *liveBaba, vm contracts.VM) {
	<-vm.Done()
	ctx := context.Background()
	if v.liveBaba(baba.id) != baba || v.isStopped() || baba.acquire(ctx) != nil {
		return
	}
	defer baba.release()
	if v.isStopped() {
		return
	}
	effect := v.babas.DropVM(baba.id, vm.ID(), contracts.BabaTransitionStopped)
	if effect == nil {
		return
	}
	v.logf("the firmware of %s (%s) stopped by itself", baba.id, baba.tool())
	v.stopVM(ctx, baba)
	v.noteStatus(ctx, baba, effect, contracts.AuditActorSystem)
	if len(baba.openScreens()) == 0 {
		v.settle(ctx, baba.id)
	}
}

// nextRun ends the run of a baba, starts the next one from its saved state, and has its pages load again. A baba that waits
// tries again, and one that is asleep stays asleep. Caller has the turn.
func (v *Voss) nextRun(ctx context.Context, baba *liveBaba) error {
	if !v.awake(baba.id) && !baba.isWanted() {
		return nil
	}
	v.stopVM(ctx, baba)
	v.babas.DropVM(baba.id, "", contracts.BabaTransitionReload)
	_, err := v.wake(ctx, baba)
	v.reloadScreens(baba) // a page of a baba that waits says why
	return err
}

// reloadScreens has a baba's pages load again.
func (v *Voss) reloadScreens(baba *liveBaba) {
	screens := baba.openScreens()
	if len(screens) > 0 {
		baba.mu.Lock()
		baba.reloading = true
		baba.mu.Unlock()
	}
	for _, s := range screens {
		s.send(contracts.VossToScreen{Type: "reload"})
	}
}

// stopVM ends the VM that runs a baba, also one that is still starting. Its screens stay connected.
func (v *Voss) stopVM(ctx context.Context, baba *liveBaba) {
	baba.mu.Lock()
	running := baba.vm
	baba.vm = nil
	if baba.cancelStart != nil {
		baba.cancelStart()
	}
	baba.mu.Unlock()

	if running != nil {
		endVM(running)
	}
	_ = v.hostCalls.CloseWatches(ctx, baba.id)
}

func endVM(vm contracts.VM) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = vm.Stop(ctx)
}
