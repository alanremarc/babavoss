// Changing who a baba is, its name or its avatar, after its birth.
package daemon

import (
	"context"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// RenameBaba names a baba. An empty name brings back the one from birth. The state does not change, so gen stays.
func (d *Daemon) RenameBaba(ctx context.Context, target string, req contracts.ApiRenameBabaRequest) (contracts.ApiRenameBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	name, err := core.CleanName(req.Name)
	if err != nil {
		return contracts.ApiRenameBabaResponse{}, err
	}
	slot, err := d.identify(ctx, target, req.HomeDir, func(ctx context.Context, slot *babaRuntimeSlot) {
		next := identity{name: name, avatar: slot.getAvatar(), chosen: true}
		if name == "" {
			d.birthMu.Lock()
			defer d.birthMu.Unlock()
			birth, _ := d.bear(ctx, slot, slot.babaID)
			next.name, next.chosen = birth.Name, next.avatar != birth.Avatar
		}
		slot.setIdentity(next)
	})
	if err != nil {
		return contracts.ApiRenameBabaResponse{}, err
	}
	return contracts.ApiRenameBabaResponse{OK: true, BabaID: slot.babaID, Name: slot.getName()}, nil
}

// identify changes a baba's name or avatar and saves it, wherever the baba is. A failed save changes nothing.
func (d *Daemon) identify(ctx context.Context, target, homeDir string, change func(context.Context, *babaRuntimeSlot)) (*babaRuntimeSlot, error) {
	slot, err := d.resolveBaba(ctx, target, homeDir)
	if err != nil {
		return nil, err
	}
	if err := slot.acquire(ctx); err != nil {
		return nil, err
	}
	defer slot.release()
	saved, err := d.hydrate(ctx, slot)
	if err != nil {
		return nil, err
	}
	if err := d.checkHere(slot); err != nil {
		return nil, err
	}
	d.bornLocked(ctx, slot)

	before := slot.getIdentity()
	change(ctx, slot)
	if leader := d.getLeaderClient(slot); leader != nil {
		if err = leader.waitReady(ctx); err == nil {
			snap, _ := d.babas.Get(slot.babaID)
			err = d.persistCheckpoint(ctx, slot, leader, snap.Gen)
		}
	} else if slot.getIdentity() != before {
		snap, _ := d.babas.Get(slot.babaID)
		env := slot.envelope(snap.Gen, stateOf(saved))
		if saved != nil { // its work did not change, so it keeps its place in every list
			env.SavedAt = saved.SavedAt
		}
		err = d.save(ctx, slot, env)
	}
	if err != nil {
		slot.setIdentity(before)
		return nil, err
	}
	d.settle(ctx, slot)
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
	return slot, nil
}
