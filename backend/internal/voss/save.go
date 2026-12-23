// Saving: a baba's state in its folder, read and written, and the turn in which somebody changes it.
package voss

import (
	"context"
	"errors"
	"fmt"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// foundIn is the body a saved baba holds, or nil when it holds none and starts clean.
func foundIn(saved *contracts.SavedBaba) *contracts.Found {
	if saved == nil || saved.State == nil {
		return nil
	}
	return &contracts.Found{Form: saved.Form, Version: saved.Version, Body: saved.State}
}

// dumpBody asks the VM for the baba's body as it is now, and names the form and the version that wrote it.
func (v *Voss) dumpBody(ctx context.Context, baba *liveBaba, vm contracts.VM) (*contracts.Found, error) {
	body, err := v.askDump(ctx, vm)
	if err != nil {
		return nil, err
	}
	return &contracts.Found{Form: vm.Describe().Form, Version: baba.facts().bundleSha(), Body: body}, nil
}

// takeTurn waits for a baba's turn and reads its folder, for work that this voss may do only while no other runs the
// baba. The caller releases the turn, unless there is an error.
func (v *Voss) takeTurn(ctx context.Context, baba *liveBaba) (*contracts.SavedBaba, error) {
	if err := baba.acquire(ctx); err != nil {
		return nil, err
	}
	saved, err := v.readFolder(ctx, baba)
	if err == nil {
		err = v.checkHere(baba)
	}
	if err != nil {
		baba.release()
		return nil, err
	}
	return saved, nil
}

// readFolder reads what the baba's folder holds. A sleeping baba takes its gen, names, and home from there, since another
// voss or a moved folder may have changed them. An awake one knows better itself. Caller has the turn.
func (v *Voss) readFolder(ctx context.Context, baba *liveBaba) (*contracts.SavedBaba, error) {
	asleep := !v.awake(baba.id)
	if asleep {
		if home := v.saves.Find(ctx, baba.id); home != "" {
			v.moveTo(baba, home)
		}
	}
	saved, err := v.saves.Load(ctx, baba.id)
	if err != nil {
		return nil, err
	}
	if asleep {
		baba.take(saved)
		gen := 0
		if saved != nil {
			gen = saved.Gen
		}
		if v.gen(baba.id) != gen {
			v.babas.SetGen(baba.id, gen)
		}
	}
	return saved, nil
}

func (v *Voss) moveTo(baba *liveBaba, homeDir string) {
	if homeDir != baba.facts().homeDir {
		baba.learn(func(known *facts) { known.homeDir = homeDir })
		v.babas.Register(baba.id, baba.skill, homeDir, 0)
	}
}

// save writes a baba's state into its home, or into the place the home was moved to.
func (v *Voss) save(ctx context.Context, baba *liveBaba, state contracts.SavedBaba) error {
	err := v.saves.Save(ctx, state)
	if !errors.Is(err, contracts.ErrHomeGone) {
		return err
	}
	home := v.saves.Find(ctx, baba.id)
	if home == "" {
		return err
	}
	v.moveTo(baba, home)
	state.HomeDir = home
	return v.saves.Save(ctx, state)
}

// saveRunning asks the VM for the baba's body and saves it at gen.
func (v *Voss) saveRunning(ctx context.Context, baba *liveBaba, vm contracts.VM, gen int) error {
	body, err := v.dumpBody(ctx, baba, vm)
	if err != nil {
		return err
	}
	return v.save(ctx, baba, baba.envelope(gen, body))
}

// saveChange saves what an accepted action changed as the baba's next gen, and returns that gen. Until the change is
// saved, the baba stays at the gen and the last change it had.
func (v *Voss) saveChange(ctx context.Context, baba *liveBaba, vm contracts.VM, change contracts.BabaChange) (int, error) {
	info, ok := v.babas.Get(baba.id)
	if !ok {
		return 0, fmt.Errorf("unknown babaId: %s", baba.id)
	}
	before, next := baba.facts().change, info.Gen+1
	baba.learn(func(known *facts) { known.change = &change })
	if err := v.saveRunning(ctx, baba, vm, next); err != nil {
		baba.learn(func(known *facts) { known.change = before })
		return info.Gen, err
	}
	v.babas.SetGen(baba.id, next)
	return next, nil
}

// saveBeforeSleep saves what quiet actions changed. A baba too busy to answer keeps its last save, which already holds
// every acknowledged change.
func (v *Voss) saveBeforeSleep(ctx context.Context, baba *liveBaba) {
	if vm := v.vmOf(baba); vm != nil && v.changed(baba) {
		_ = v.saveRunning(ctx, baba, vm, v.gen(baba.id))
	}
}

// changed says whether an awake baba holds anything worth keeping. A sleeping one is judged by its folder.
func (v *Voss) changed(baba *liveBaba) bool {
	return v.gen(baba.id) > 0 || baba.facts().chosen
}
