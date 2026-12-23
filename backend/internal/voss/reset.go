// Reset: a baba gets a clean state, and keeps the one it had for one undo.
package voss

import (
	"context"
	"fmt"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// current is a baba as it is now: from its VM, or from its folder while it sleeps or cannot answer.
func (v *Voss) current(ctx context.Context, baba *liveBaba, saved *contracts.SavedBaba) contracts.SavedBaba {
	body := foundIn(saved)
	if vm := v.vmOf(baba); vm != nil {
		if dumped, err := v.dumpBody(ctx, baba, vm); err == nil {
			body = dumped
		}
	}
	return baba.envelope(v.gen(baba.id), body)
}

// resetBaba gives a baba a clean state and keeps the one it had for one undo. Its name stays, and gen moves on.
func (v *Voss) resetBaba(ctx context.Context, target, homeDir string) (contracts.ApiResetBabaResponse, error) {
	baba, err := v.findBaba(ctx, target, homeDir)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	saved, err := v.takeTurn(ctx, baba)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	defer baba.release()
	current := v.current(ctx, baba, saved)
	kept, err := v.saves.LoadReset(ctx, baba.id)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}

	nextGen := 0
	if current.Gen > 0 {
		nextGen = current.Gen + 1
		// A reset of a baba nobody touched since the last one keeps what that one kept.
		if workedSince(kept, current.Gen) {
			kept = &current
		}
		undo := *kept
		undo.Gen, undo.HomeDir = current.Gen, current.HomeDir
		if err := v.saves.SaveReset(ctx, undo); err != nil {
			return contracts.ApiResetBabaResponse{}, fmt.Errorf("keep the state for undo: %w", err)
		}
	}
	clean := contracts.SavedBaba{Gen: nextGen} // it holds no body, so the next run boots with none
	if err := v.replaceState(ctx, baba, clean, contracts.BabaTransitionReset); err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	v.tellBabaChanged(baba.id)
	return contracts.ApiResetBabaResponse{
		OK:      true,
		BabaID:  baba.id,
		Skill:   baba.skill,
		Gen:     nextGen,
		CanUndo: kept != nil,
	}, nil
}

// undoReset puts back the state the last reset cleared and keeps any work done since in its place, so a second undo returns to it.
func (v *Voss) undoReset(ctx context.Context, target, homeDir string) (contracts.ApiUndoResetResponse, error) {
	baba, err := v.findBaba(ctx, target, homeDir)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	saved, err := v.takeTurn(ctx, baba)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	defer baba.release()
	kept, err := v.saves.LoadReset(ctx, baba.id)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if kept == nil {
		return contracts.ApiUndoResetResponse{}, fmt.Errorf(`no reset to undo for "%s"`, baba.id)
	}
	current := v.current(ctx, baba, saved)
	swap := workedSince(kept, current.Gen)
	// Two on, so a reset right after this undo sees work to keep.
	restored := *kept
	restored.Gen = max(current.Gen, kept.Gen+1) + 2

	// The new undo is written last: until then a failure leaves the kept state where it was.
	if err := v.replaceState(ctx, baba, restored, contracts.BabaTransitionUndoReset); err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if swap {
		err = v.saves.SaveReset(ctx, current)
	} else {
		err = v.saves.RemoveReset(ctx, baba.id)
	}
	v.tellBabaChanged(baba.id)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	return contracts.ApiUndoResetResponse{
		OK:      true,
		BabaID:  baba.id,
		Skill:   baba.skill,
		Gen:     restored.Gen,
		CanUndo: swap,
	}, nil
}

// workedSince says whether a baba at gen holds work done after the reset that kept a state, which left it one generation on.
func workedSince(kept *contracts.SavedBaba, gen int) bool {
	return kept == nil || gen > kept.Gen+1
}

// replaceState gives a baba the gen, body, title, and last change of next, saves it, and starts the baba again from it.
func (v *Voss) replaceState(ctx context.Context, baba *liveBaba, next contracts.SavedBaba, reason contracts.BabaTransitionReason) error {
	before := baba.facts()
	baba.learn(func(known *facts) { known.title, known.change = next.Title, next.Change })
	if err := v.save(ctx, baba, baba.envelope(next.Gen, foundIn(&next))); err != nil {
		baba.learn(func(known *facts) { known.title, known.change = before.title, before.change })
		return err
	}
	v.cursors.ClearBaba(baba.id)
	v.babas.SetGen(baba.id, next.Gen)
	if err := v.restartVM(ctx, baba); err != nil {
		return err
	}
	v.settle(ctx, baba.id)
	status := v.status(baba.id)
	v.recordStatus(ctx, baba, status, status, reason, contracts.AuditActorSystem)
	return nil
}
