// Forking: a baba starts from the state of another, and goes its own way.
package voss

import (
	"cmp"
	"context"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// forkBaba starts a new baba from the present state of another, or from its snapshot at gen. The two share that state, the
// firmware path, and the folder at that moment, and nothing later. The new one has an id, a name, and an avatar of its own.
func (v *Voss) forkBaba(ctx context.Context, target string, gen *int) (contracts.ApiOpenBabaResponse, error) {
	origin, err := v.findBaba(ctx, target)
	if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	from, err := v.stateToFork(ctx, origin, gen)
	if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}

	fork := v.meet(v.newBabaID(from.Tool), from.Tool, from.Folder, from.Firmware)
	if err := v.layDown(ctx, fork, origin, from); err != nil {
		_ = v.saves.Remove(context.WithoutCancel(ctx), fork.id)
		v.forget(fork.id)
		return contracts.ApiOpenBabaResponse{}, err
	}
	opened, err := v.startBaba(ctx, fork)
	if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	v.recordFork(context.WithoutCancel(ctx), origin, contracts.BabaTransitionForked, fork, from)
	return opened, nil
}

// stateToFork returns the whole state a fork starts from. For the present one of an awake baba, what is hot goes cold first.
func (v *Voss) stateToFork(ctx context.Context, origin *liveBaba, gen *int) (contracts.SavedBaba, error) {
	saved, err := v.takeTurn(ctx, origin)
	if err != nil {
		return contracts.SavedBaba{}, err
	}
	defer origin.release()
	if gen != nil {
		snapshot, err := v.snapshotAt(ctx, origin.id, gen)
		return snapshot.SavedBaba, err
	}
	if vm := v.vmOf(origin); vm != nil {
		if err := v.saveHot(ctx, origin, vm); err != nil {
			return contracts.SavedBaba{}, err
		}
		v.tellBabaChanged(origin.id)
		if saved, err = v.saves.Load(ctx, origin.id); err != nil {
			return contracts.SavedBaba{}, err
		}
	}
	if saved == nil { // nothing in it ever changed
		return origin.envelope(v.gen(origin.id), nil), nil
	}
	return *saved, nil
}

// layDown gives a fork its name and avatar, saves the state it starts from, and begins its log with where that came from.
func (v *Voss) layDown(ctx context.Context, fork, origin *liveBaba, from contracts.SavedBaba) error {
	if err := fork.acquire(ctx); err != nil {
		return err
	}
	defer fork.release()
	v.giveBirth(ctx, fork)
	fork.learn(func(known *facts) { known.title, known.change = from.Title, from.Change })
	if err := v.save(ctx, fork, fork.envelope(from.Gen, foundIn(&from))); err != nil {
		return err
	}
	v.recordFork(ctx, fork, contracts.BabaTransitionFork, origin, from)
	return nil
}

// recordFork writes one end of a fork into the log of a baba. from is the state both have.
func (v *Voss) recordFork(ctx context.Context, baba *liveBaba, reason contracts.BabaTransitionReason, other *liveBaba, from contracts.SavedBaba) {
	status := v.status(baba.id)
	v.record(ctx, baba, contracts.AuditEvent{
		Actor: contracts.AuditActorSystem, Kind: contracts.AuditKindBaba, From: status, To: status, Reason: string(reason),
		Version: cmp.Or(baba.facts().version(), from.Version),
		Other:   &contracts.ForkedBaba{BabaID: other.id, Name: other.facts().name, Gen: from.Gen},
	})
}
