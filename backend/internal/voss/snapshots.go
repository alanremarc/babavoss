// Snapshots: cold copies of a baba's state, each with the version of the firmware that wrote it.
package voss

import (
	"context"
	"fmt"
	"strconv"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// takeSnapshot keeps a cold state that is about to be replaced, and reports whether it did. One without a body has nothing
// to keep.
func (v *Voss) takeSnapshot(ctx context.Context, saved *contracts.SavedBaba, reason contracts.SnapshotReason) (bool, error) {
	if foundIn(saved) == nil {
		return false, nil
	}
	if err := v.saves.SaveSnapshot(ctx, contracts.Snapshot{Reason: reason, TakenAt: nowISO(), SavedBaba: *saved}); err != nil {
		return false, fmt.Errorf("take a snapshot of %s: %w", saved.BabaID, err)
	}
	return true, nil
}

// snapshotAt returns the snapshot of a gen, or the newest one when gen is nil.
func (v *Voss) snapshotAt(ctx context.Context, babaID string, gen *int) (contracts.Snapshot, error) {
	snapshots, err := v.saves.Snapshots(ctx, babaID)
	if err != nil {
		return contracts.Snapshot{}, err
	}
	if len(snapshots) == 0 {
		return contracts.Snapshot{}, notFound("%s has no snapshot to put back", babaID)
	}
	if gen == nil {
		return snapshots[0], nil
	}
	var gens []string
	for _, one := range snapshots {
		if one.Gen == *gen {
			return one, nil
		}
		gens = append(gens, strconv.Itoa(one.Gen))
	}
	return contracts.Snapshot{}, notFound("%s has no snapshot of gen %d. It has: %s", babaID, *gen, strings.Join(gens, ", "))
}

// listSnapshots lists the snapshots of a baba, the newest first.
func (v *Voss) listSnapshots(ctx context.Context, target string) (contracts.ApiSnapshotsResponse, error) {
	baba, err := v.findBaba(ctx, target)
	if err != nil {
		return contracts.ApiSnapshotsResponse{}, err
	}
	snapshots, err := v.saves.Snapshots(ctx, baba.id)
	if err != nil {
		return contracts.ApiSnapshotsResponse{}, err
	}
	res := contracts.ApiSnapshotsResponse{BabaID: baba.id, Snapshots: make([]contracts.ApiSnapshot, 0, len(snapshots))}
	for _, one := range snapshots {
		res.Snapshots = append(res.Snapshots, describeSnapshot(one))
	}
	return res, nil
}

func describeSnapshot(one contracts.Snapshot) contracts.ApiSnapshot {
	return contracts.ApiSnapshot{Gen: one.Gen, TakenAt: one.TakenAt, Reason: one.Reason, Version: one.Version}
}
