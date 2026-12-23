// Waking: a baba gets a VM that runs its code from its saved state.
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

	vm, err := v.wakeFromFolder(ctx, baba)
	if err != nil {
		v.logf("starting %s (%s) failed: %v", baba.id, baba.skill, err)
		v.stopVM(ctx, baba)
		v.babas.DropVM(baba.id, "", contracts.BabaTransitionStopped)
		if len(baba.openScreens()) == 0 {
			v.settle(ctx, baba.id)
		}
		return nil, err
	}
	return vm, nil
}

// prepare claims a baba, reads its state, and brings its code up to date, ready for a VM to start. Caller has the turn.
func (v *Voss) prepare(ctx context.Context, baba *liveBaba) (*contracts.SavedBaba, error) {
	saved, err := v.readFolder(ctx, baba)
	if err != nil {
		return nil, err
	}
	if err := v.claim(baba); err != nil {
		return nil, err
	}
	v.giveBirth(ctx, baba)
	_, err = v.followFirmware(ctx, baba, func() (*contracts.Found, error) { return foundIn(saved), nil }, false)
	return saved, err
}

// prepareForPage brings a baba's code up to date before a page loads from it, and wakes the baba meanwhile.
func (v *Voss) prepareForPage(ctx context.Context, baba *liveBaba) error {
	ready := func() bool { return v.awake(baba.id) && v.ownProgram(baba) != nil }
	if ready() {
		return nil
	}
	if err := baba.acquire(ctx); err != nil {
		return err
	}
	if ready() {
		baba.release()
		return nil
	}
	if _, err := v.prepare(ctx, baba); err != nil {
		v.settle(ctx, baba.id)
		baba.release()
		return err
	}
	go func() { // the page fetches its files while the VM starts, and its connection waits for the turn
		defer baba.release()
		_, _ = v.wake(context.Background(), baba)
	}()
	return nil
}

func (v *Voss) wakeFromFolder(ctx context.Context, baba *liveBaba) (contracts.VM, error) {
	saved, err := v.prepare(ctx, baba)
	if err != nil {
		return nil, err
	}
	program := baba.facts().program
	if program == nil {
		return nil, fmt.Errorf("baba %s has no code", baba.id)
	}
	vm, err := v.startVM(ctx, baba, program)
	if err != nil {
		return nil, err
	}
	baba.learn(func(known *facts) { known.onlyHot = false })
	found := foundIn(saved)
	// A program that refuses at boot must not run on: its next action would write over the state it refused.
	if err := v.askBoot(ctx, vm, found); err != nil {
		shape := errorShape(err)
		if found == nil {
			shape.Message = fmt.Sprintf("This baba cannot make its first state: %s. Reload the baba when its blueprint is fixed.", shape.Message)
		} else {
			shape.Message = fmt.Sprintf("This baba cannot read its saved state: %s. The state is kept: reload the baba when its blueprint is fixed, or reset it to start over.", shape.Message)
		}
		return nil, contracts.ProgramError{Shape: shape}
	}
	return vm, nil
}

// startVM gives a sleeping baba to a new VM and returns once its program is ready to boot. Caller has the turn; stopVM ends the
// start without it.
func (v *Voss) startVM(ctx context.Context, baba *liveBaba, program *contracts.DiscoveredSkill) (contracts.VM, error) {
	code, err := v.codeOf(program)
	if err != nil {
		return nil, err
	}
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
		v.tellStatusChanged(baba.id)
	}
	vm, err := v.vms.Launch(ctx, contracts.VMSpec{
		ID:     id,
		BabaID: baba.id,
		Skill:  *program,
		Code:   code,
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
	v.logf("the program of %s (%s) stopped by itself", baba.id, baba.skill)
	v.stopVM(ctx, baba)
	v.noteStatus(ctx, baba, effect, contracts.AuditActorSystem)
	if len(baba.openScreens()) == 0 {
		v.settle(ctx, baba.id)
	}
}

// restartVM starts an awake baba again from its saved state, and has its pages load again. A sleeping one stays asleep.
// Caller has the turn.
func (v *Voss) restartVM(ctx context.Context, baba *liveBaba) error {
	if !v.awake(baba.id) {
		return nil
	}
	v.stopVM(ctx, baba)
	v.babas.DropVM(baba.id, "", contracts.BabaTransitionReload)
	if _, err := v.wake(ctx, baba); err != nil {
		return err
	}
	v.reloadScreens(baba)
	return nil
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
