// Sleeping: a baba's VM stops, and only its folder is left, or nothing when nothing in it ever changed.
package voss

import (
	"context"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// asleepReason is what a screen is told when its baba falls asleep. The page script knows it.
const asleepReason = "baba asleep"

// closeBaba saves a baba and puts it to sleep. It can be opened again, unless nothing in it ever changed: then nothing
// is left of it.
func (v *Voss) closeBaba(ctx context.Context, target string) (contracts.ApiCloseBabaResponse, error) {
	baba, err := v.findBaba(ctx, target)
	if err != nil {
		return contracts.ApiCloseBabaResponse{}, err
	}
	if err := v.acquireToEnd(ctx, baba, asleepReason); err != nil {
		if v.liveBaba(baba.id) != baba { // that ended the start of a new baba, and nothing is left of it
			return contracts.ApiCloseBabaResponse{OK: true, BabaID: baba.id}, nil
		}
		return contracts.ApiCloseBabaResponse{}, err
	}
	defer baba.release()
	gen, kept := v.sleep(ctx, baba, contracts.BabaTransitionClose)
	return contracts.ApiCloseBabaResponse{OK: true, BabaID: baba.id, Gen: gen, Saved: kept}, nil
}

// deleteBaba stops a baba and removes its folder.
func (v *Voss) deleteBaba(ctx context.Context, babaID string) (deletedBaba, error) {
	removed := v.saves.Has(babaID)

	if baba := v.liveBaba(babaID); baba != nil {
		removed = true
		if err := v.checkHere(baba); err != nil {
			return deletedBaba{}, err
		}
		if err := v.acquireToEnd(ctx, baba, "baba deleted"); err != nil {
			return deletedBaba{}, err
		}
		defer baba.release()
		v.endRun(ctx, baba, "baba deleted")
	} else if removed {
		if err := runsElsewhere(babaID, v.claimElsewhere(babaID)); err != nil {
			return deletedBaba{}, err
		}
	}
	if err := v.saves.Remove(ctx, babaID); err != nil {
		return deletedBaba{}, err
	}
	removed = v.open.remove(babaID) || removed
	v.forget(babaID)
	v.tellBabaChanged(babaID)
	return deletedBaba{OK: true, BabaID: babaID, Removed: removed}, nil
}

// deletedBaba answers DELETE /__api/babas/<babaId>.
type deletedBaba struct {
	OK      bool   `json:"ok"`
	BabaID  string `json:"babaId"`
	Removed bool   `json:"removed"`
}

// acquireToEnd takes the turn of a baba that is about to end. One that is busy or stuck is stopped first.
func (v *Voss) acquireToEnd(ctx context.Context, baba *liveBaba, reason string) error {
	if baba.acquireWithin(500 * time.Millisecond) {
		return nil
	}
	v.endRun(ctx, baba, reason)
	return baba.acquire(ctx)
}

// endRun stops the baba's VM, closes every screen, and drops the pages that were served for them.
func (v *Voss) endRun(ctx context.Context, baba *liveBaba, reason string) {
	v.stopVM(ctx, baba)
	baba.stopLeaveTimer()
	baba.mu.Lock()
	screens := baba.screens
	baba.screens = make(map[*screen]bool)
	baba.mu.Unlock()
	for s := range screens {
		s.close(websocket.StatusNormalClosure, reason)
	}
	v.pages.forget(baba.id)
}

// sleep saves a baba, stops its VM, and closes its screens. It reports the baba's gen and whether anything of it is
// kept. Caller has the turn.
func (v *Voss) sleep(ctx context.Context, baba *liveBaba, reason contracts.BabaTransitionReason) (gen int, kept bool) {
	v.saveBeforeSleep(ctx, baba)
	v.endRun(ctx, baba, asleepReason)
	baba.learn(func(known *facts) {
		if known.waits != nil {
			known.waits = &waiting{reason: known.waits.reason, version: known.waits.version} // it no longer wants to wake
		}
	})
	if effect, _ := v.babas.Sleep(baba.id, reason); effect != nil {
		v.recordStatus(ctx, baba, effect.From, effect.To, reason, contracts.AuditActorSystem)
	}

	_, _ = v.readFolder(ctx, baba)
	gen, kept = v.gen(baba.id), v.settle(ctx, baba.id)
	v.open.remove(baba.id)
	v.tellBabaChanged(baba.id)
	if !kept {
		v.forget(baba.id)
	}
	return gen, kept
}

// stopBaba puts a baba to sleep because the voss stops. It stays on the list of open ones. A busy baba keeps its last
// save.
func (v *Voss) stopBaba(ctx context.Context, baba *liveBaba) {
	free := baba.acquireWithin(100 * time.Millisecond)
	if free {
		saveCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
		v.saveBeforeSleep(saveCtx, baba)
		cancel()
	}
	v.endRun(ctx, baba, "voss shutdown")
	if free || baba.acquireWithin(500*time.Millisecond) { // an operation cut off just now may still be saving
		v.babas.Sleep(baba.id, contracts.BabaTransitionShutdown)
		v.settle(ctx, baba.id)
		baba.release()
	}
}

// settle ends a baba's run on this voss. A baba in which nothing changed leaves nothing behind; any other is free for
// the next voss. It reports whether the baba still has a folder. Caller has the turn, unless the voss does not know the
// baba yet.
func (v *Voss) settle(ctx context.Context, babaID string) bool {
	if v.awake(babaID) {
		return true
	}
	if !v.saves.Has(babaID) {
		return false
	}
	claim := v.saves.Claim(babaID)
	if v.claimElsewhere(babaID) != nil {
		return true
	}
	removed, err := v.saves.RemoveUnchanged(ctx, babaID)
	if err != nil { // a state that cannot be read is not an empty one
		v.logf("the baba %s is left as it is: %v", babaID, err)
	}
	if removed {
		return false
	}
	if claim != nil { // with none to clear, a claim there now is one another voss has just made
		_ = v.saves.SetClaim(babaID, nil)
	}
	return true
}

// tidyAll clears what a voss that ended without closing its babas left: claims, and babas in which nothing changed.
func (v *Voss) tidyAll(ctx context.Context) {
	stored, err := v.saves.List(ctx)
	if err != nil {
		return
	}
	for _, one := range stored {
		if one.Claim != nil || !one.Save.Changed() {
			v.settle(ctx, one.BabaID)
		}
	}
}

// rest puts babas to sleep that nobody looks at and nobody used for a while, so that awake means in use.
func (v *Voss) rest() {
	every := max(v.restAfter/4, 10*time.Millisecond)
	ticker := time.NewTicker(min(every, time.Minute))
	defer ticker.Stop()
	for {
		select {
		case <-v.closing:
			return
		case <-ticker.C:
		}
		for _, baba := range v.liveBabas() {
			v.restIfUnused(baba)
		}
	}
}

func (v *Voss) restIfUnused(baba *liveBaba) {
	unused := func() bool {
		return v.status(baba.id) == contracts.BabaAwake && baba.unusedFor() >= v.restAfter &&
			len(baba.openScreens()) == 0 && len(v.held.of(baba.id)) == 0
	}
	if !unused() || v.isStopped() || !baba.acquireWithin(50*time.Millisecond) {
		return
	}
	defer baba.release()
	if unused() && !baba.hasOps() {
		v.sleep(context.Background(), baba, contracts.BabaTransitionUnused)
	}
}
