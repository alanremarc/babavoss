// Snapshots: cold copies of a baba's state, and the version of the firmware that opens each one.
package voss

import (
	"context"
	"fmt"
	"slices"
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
func (v *Voss) listSnapshots(ctx context.Context, target, homeDir string) (contracts.ApiSnapshotsResponse, error) {
	baba, err := v.findBaba(ctx, target, homeDir)
	if err != nil {
		return contracts.ApiSnapshotsResponse{}, err
	}
	snapshots, err := v.saves.Snapshots(ctx, baba.id)
	if err != nil {
		return contracts.ApiSnapshotsResponse{}, err
	}
	v.skills.Refresh()
	res := contracts.ApiSnapshotsResponse{BabaID: baba.id, Snapshots: make([]contracts.ApiSnapshot, 0, len(snapshots))}
	found := make(map[string]bool) // most snapshots share a version
	for _, one := range snapshots {
		if _, asked := found[one.Version]; !asked {
			if found[one.Version], err = v.canFind(ctx, baba, one); err != nil {
				return contracts.ApiSnapshotsResponse{}, err
			}
		}
		res.Snapshots = append(res.Snapshots, describeSnapshot(one, found[one.Version]))
	}
	return res, nil
}

func describeSnapshot(one contracts.Snapshot, found bool) contracts.ApiSnapshot {
	return contracts.ApiSnapshot{Gen: one.Gen, TakenAt: one.TakenAt, Reason: one.Reason, Version: one.Version, Found: found}
}

// lookFor looks for a version in the file the baba's code came from, and then in all firmware the home knows. The name does not matter, since a baba can have been given other firmware since. It
// returns nil when none of them holds the version now, and the files.
func (v *Voss) lookFor(ctx context.Context, baba *liveBaba, version string) (*contracts.DiscoveredSkill, []string, error) {
	home := baba.facts().homeDir
	var known []contracts.DiscoveredSkill
	var files []string
	if code, _ := v.saves.Code(home, baba.id); code != nil && code.Path != "" {
		files = append(files, code.Path)
		skill, err := v.skills.Read(ctx, home, code.Path)
		if err != nil {
			return nil, nil, err
		}
		if skill != nil {
			known = append(known, *skill)
		}
	}
	all, err := v.skills.All(ctx, home)
	if err != nil {
		return nil, nil, err
	}
	for _, skill := range append(known, all...) {
		if skill.Version == version && skill.Broken == "" {
			return &skill, nil, nil
		}
		if !slices.Contains(files, skill.File) {
			files = append(files, skill.File)
		}
	}
	return nil, files, nil
}

// canFind says whether the version that wrote a snapshot is the baba's own, or can be found.
func (v *Voss) canFind(ctx context.Context, baba *liveBaba, snapshot contracts.Snapshot) (bool, error) {
	if snapshot.Version == "" {
		return false, nil
	}
	if code, _ := v.saves.Code(baba.facts().homeDir, baba.id); code != nil && code.Version == snapshot.Version {
		return true, nil
	}
	known, files, err := v.lookFor(ctx, baba, snapshot.Version)
	if known != nil || err != nil {
		return known != nil, err
	}
	return slices.ContainsFunc(files, func(file string) bool { return v.history.Holds(ctx, file, snapshot.Version) }), nil
}

// takeVersion finds the version that wrote a snapshot: in a file the voss knows, or else in the git
// repository around one. It returns nil when the version is the baba's own already, or is not to be found. remove
// deletes what git gave, and is never nil.
func (v *Voss) takeVersion(ctx context.Context, baba *liveBaba, snapshot contracts.Snapshot) (version *contracts.DiscoveredSkill, remove func(), err error) {
	remove = func() {}
	code, _ := v.saves.Code(baba.facts().homeDir, baba.id)
	if snapshot.Version == "" || code != nil && code.Version == snapshot.Version {
		return nil, remove, nil
	}
	known, files, err := v.lookFor(ctx, baba, snapshot.Version)
	if known != nil || err != nil {
		return known, remove, err
	}
	for _, file := range files {
		taken, removeTaken := v.history.Take(ctx, file, snapshot.Version)
		if taken == "" {
			continue
		}
		skill, err := v.skills.Read(ctx, baba.facts().homeDir, taken)
		if err != nil {
			return nil, removeTaken, err
		}
		if skill != nil && skill.Broken == "" && skill.Version == snapshot.Version {
			skill.File = file // the baba goes on following the file, and not the copy
			return skill, removeTaken, nil
		}
		removeTaken()
	}
	return nil, remove, ctx.Err()
}
