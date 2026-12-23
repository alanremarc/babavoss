// Reset and undo: a baba gets a clean state, or one of its snapshots back.
package voss

import (
	"context"
	"fmt"
	"net/http"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// resetBaba gives a baba a clean state, after a snapshot of the one it had. Its name stays, and gen moves on.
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
	if err := v.restartVM(ctx, baba); err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	v.noteReplaced(ctx, baba, contracts.BabaTransitionReset)
	snapshots, err := v.saves.Snapshots(ctx, baba.id)
	return contracts.ApiResetBabaResponse{
		OK:      true,
		BabaID:  baba.id,
		Skill:   baba.skill,
		Gen:     clean.Gen,
		CanUndo: len(snapshots) > 0,
	}, err
}

// undo puts back the snapshot taken at gen, or the newest one when gen is nil, after a snapshot of the state it replaces.
// The snapshot is opened by the version that wrote it. When that one cannot be found, the version the baba has now must
// accept the snapshot, or nothing changes.
func (v *Voss) undo(ctx context.Context, target, homeDir string, gen *int) (contracts.ApiUndoResponse, error) {
	baba, err := v.findBaba(ctx, target, homeDir)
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

	v.skills.Refresh()
	version, remove, err := v.takeVersion(ctx, baba, snapshot)
	defer remove()
	if err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	own := v.ownProgram(baba)
	isOwn := own != nil && own.Version == snapshot.Version
	if version == nil && !isOwn {
		if err := v.tryOn(ctx, baba, own, snapshot); err != nil {
			return contracts.ApiUndoResponse{}, err
		}
	}

	ctx = context.WithoutCancel(ctx) // code and state are replaced together, also when nobody waits for the answer any more
	if saved, err = v.goCold(ctx, baba, saved); err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	kept, err := v.takeSnapshot(ctx, saved, contracts.SnapshotBeforeUndo)
	if err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	name, left := baba.skill, ""
	if version != nil {
		name = version.Name
		if left, err = v.goBackTo(ctx, baba, version); err != nil {
			return contracts.ApiUndoResponse{}, err
		}
	}
	restored := snapshot.SavedBaba
	restored.Gen = max(v.gen(baba.id), snapshot.Gen) + 1
	if err := v.replaceState(ctx, baba, restored); err != nil {
		if version != nil { // the state stays, so the firmware it follows may take it again
			_ = v.saves.SetFailedUpdate(baba.facts().homeDir, baba.id, nil)
		}
		return contracts.ApiUndoResponse{}, err
	}
	baba, release, err := v.goOnAs(ctx, baba, name)
	defer release()
	if err != nil {
		return contracts.ApiUndoResponse{}, err
	}
	v.noteReplaced(ctx, baba, contracts.BabaTransitionUndo)
	return contracts.ApiUndoResponse{
		OK:           true,
		BabaID:       baba.id,
		Skill:        baba.skill,
		Gen:          restored.Gen,
		Version:      baba.facts().version(),
		Snapshot:     describeSnapshot(snapshot, version != nil || isOwn),
		CanUndo:      kept,
		UpdateFailed: left,
	}, nil
}

// tryOn fails when the program a baba has now does not accept a snapshot, whose own version is not to be found.
func (v *Voss) tryOn(ctx context.Context, baba *liveBaba, program *contracts.DiscoveredSkill, snapshot contracts.Snapshot) error {
	problem := "is missing"
	if program != nil {
		problem = v.tryCode(ctx, baba, program, foundIn(&snapshot.SavedBaba))
	}
	if problem == "" {
		return nil
	}
	if err := ctx.Err(); err != nil {
		return err // nobody waited for the answer
	}
	wrote := "The snapshot does not name the version that wrote it"
	if snapshot.Version != "" {
		wrote = fmt.Sprintf("The version that wrote the snapshot, %s, could not be found", snapshot.Version)
	}
	return refuse(http.StatusUnprocessableEntity, contracts.E_PROGRAM_FAILED,
		"%s stays as it is. %s, and the code it has now %s.", baba.id, wrote, problem)
}

// goBackTo makes an older version the baba's own code. The baba would follow its file straight back, so the version that
// lies there is noted like one that failed: it is tried again only when the file changes or somebody asks. It returns that
// note, or "" when the file holds the version itself.
func (v *Voss) goBackTo(ctx context.Context, baba *liveBaba, version *contracts.DiscoveredSkill) (string, error) {
	if err := v.takeCode(baba, version); err != nil {
		return "", err
	}
	followed, err := v.firmwareAt(ctx, baba, version.Name)
	if err != nil || followed == nil || followed.Version == version.Version {
		return "", err
	}
	reason := "An undo left the new code. It is taken again when its file changes, or when the baba is reloaded."
	return reason, v.saves.SetFailedUpdate(baba.facts().homeDir, baba.id, &contracts.FailedUpdate{Version: followed.Version, Reason: reason})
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
