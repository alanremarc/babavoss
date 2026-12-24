// Reset and undo: a baba gets a clean state, or one of its snapshots back.
package voss

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// resetBaba gives a baba a clean state, after a snapshot of the one it had. Its name stays, and gen moves on.
func (v *Voss) resetBaba(ctx context.Context, target string) (contracts.ApiResetBabaResponse, error) {
	baba, err := v.findBaba(ctx, target)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	saved, err := v.takeTurn(ctx, baba)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	defer baba.release()
	if v.changed(baba) {
		if saved, err = v.goCold(ctx, baba, saved); err != nil {
			return contracts.ApiResetBabaResponse{}, err
		}
	}
	kept, err := v.takeSnapshot(ctx, saved, contracts.SnapshotBeforeReset)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}

	clean := contracts.SavedBaba{Gen: v.gen(baba.id)} // it holds no body, so the next run boots with none
	if kept || clean.Gen > 0 {
		clean.Gen++
	}
	if err := v.replaceState(ctx, baba, clean); err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	waits, err := waitsIn(v.nextRun(ctx, baba))
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	v.noteReplaced(ctx, baba, contracts.BabaTransitionReset)
	snapshots, err := v.saves.Snapshots(ctx, baba.id)
	return contracts.ApiResetBabaResponse{
		OK:      true,
		BabaID:  baba.id,
		Tool:    baba.tool(),
		Gen:     clean.Gen,
		CanUndo: len(snapshots) > 0,
		Waits:   waits,
	}, err
}

// undo puts back the snapshot taken at gen, or the newest one when gen is nil, after a snapshot of the state it replaces.
// The firmware at the baba's path has to accept it, or nothing changes.
func (v *Voss) undo(ctx context.Context, target string, gen *int) (contracts.ApiUndoResponse, error) {
	baba, err := v.findBaba(ctx, target)
	if err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	saved, err := v.takeTurn(ctx, baba)
	if err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	defer baba.release()
	snapshot, err := v.snapshotAt(ctx, baba.id, gen)
	if err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	firmware, err := v.firmwareOf(ctx, baba)
	if err == nil {
		err = v.tryFirmware(ctx, baba, firmware, foundIn(&snapshot.SavedBaba))
	}
	var cannot cannotRun
	if errors.As(err, &cannot) {
		return contracts.ApiUndoResponse{}, refuse(http.StatusUnprocessableEntity, contracts.E_FIRMWARE_FAILED,
			"%s stays as it is. %s %s", baba.id, cannot.reason, whoWrote(snapshot))
	} else if err != nil {
		return contracts.ApiUndoResponse{}, err
	}

	ctx = context.WithoutCancel(ctx) // from here on the state is replaced, also when nobody waits for the answer any more
	if saved, err = v.goCold(ctx, baba, saved); err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	kept, err := v.takeSnapshot(ctx, saved, contracts.SnapshotBeforeUndo)
	if err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	restored := snapshot.SavedBaba
	restored.Gen = max(v.gen(baba.id), snapshot.Gen) + 1
	if err := v.replaceState(ctx, baba, restored); err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	waits, err := waitsIn(v.nextRun(ctx, baba))
	if err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	v.noteReplaced(ctx, baba, contracts.BabaTransitionUndo)
	return contracts.ApiUndoResponse{
		OK:       true,
		BabaID:   baba.id,
		Tool:     baba.tool(),
		Gen:      restored.Gen,
		Version:  firmware.Version,
		Snapshot: describeSnapshot(snapshot),
		CanUndo:  kept,
		Waits:    waits,
	}, nil
}

// whoWrote says which version wrote a snapshot, and how to get that one back.
func whoWrote(snapshot contracts.Snapshot) string {
	if snapshot.Version == "" {
		return "The snapshot does not name the version that wrote it."
	}
	return fmt.Sprintf("The snapshot of gen %d was written by version %s. If that file was committed, "+
		"`git cat-file -p %s` in the tool's repository gives it back. Put it at the baba's path and undo again.",
		snapshot.Gen, snapshot.Version, snapshot.Version)
}

// replaceState gives a baba the gen, body, title, and last change of next, and saves it. The baba still has to be started
// again from it.
func (v *Voss) replaceState(ctx context.Context, baba *liveBaba, next contracts.SavedBaba) error {
	before := baba.facts()
	baba.learn(func(known *facts) { known.title, known.change = next.Title, next.Change })
	if err := v.save(ctx, baba, baba.envelope(next.Gen, foundIn(&next))); err != nil {
		baba.learn(func(known *facts) { known.title, known.change = before.title, before.change })
		return err
	}
	v.cursors.ClearBaba(baba.id)
	v.babas.SetGen(baba.id, next.Gen)
	return nil
}

// noteReplaced records and tells that a baba goes on from another state.
func (v *Voss) noteReplaced(ctx context.Context, baba *liveBaba, reason contracts.BabaTransitionReason) {
	v.settle(ctx, baba.id)
	status := v.status(baba.id)
	v.recordStatus(ctx, baba, status, status, reason, contracts.AuditActorSystem)
	v.tellBabaChanged(baba.id)
}
