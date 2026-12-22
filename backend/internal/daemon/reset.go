// Reset of a baba to a clean state, and the one undo it keeps.
package daemon

import (
	"context"
	"fmt"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// currentLocked is a baba's state as it is now: from its runtime, or from its folder while it sleeps or cannot answer.
func (d *Daemon) currentLocked(ctx context.Context, slot *babaRuntimeSlot) (contracts.SaveEnvelope, error) {
	saved, err := d.hydrate(ctx, slot)
	if err != nil {
		return contracts.SaveEnvelope{}, err
	}
	snap, _ := d.babas.Get(slot.babaID)
	state := stateOf(saved)
	if leader := d.getLeaderClient(slot); leader != nil && leader.waitReady(ctx) == nil {
		if dumped, err := callClient[any](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
			return contracts.RpcDaemonToClient{Type: "vm_dump", ID: id}
		}); err == nil {
			state = dumped
		}
	}
	return slot.envelope(snap.Gen, state), nil
}

// ResetBaba gives a baba a clean state and keeps the one it had for one undo. Its name stays, and gen moves on.
func (d *Daemon) ResetBaba(ctx context.Context, target string, req contracts.ApiResetBabaRequest) (contracts.ApiResetBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, err := d.resolveBaba(ctx, target, req.HomeDir)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	defer slot.release()
	if err := d.checkHere(slot); err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	current, err := d.currentLocked(ctx, slot)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	kept, err := d.saves.LoadReset(ctx, slot.babaID)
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
		if err := d.saves.SaveReset(ctx, undo); err != nil {
			return contracts.ApiResetBabaResponse{}, fmt.Errorf("keep the state for undo: %w", err)
		}
	}
	slot.clearTitle()
	slot.setChange(nil)
	if err := d.replaceStateLocked(ctx, slot, slot.envelope(nextGen, nil), "reset"); err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	return contracts.ApiResetBabaResponse{
		OK:      true,
		BabaID:  slot.babaID,
		Skill:   slot.skill,
		Gen:     nextGen,
		CanUndo: kept != nil,
	}, nil
}

// replaceStateLocked saves another state than the baba runs with, and starts the baba again from it.
func (d *Daemon) replaceStateLocked(ctx context.Context, slot *babaRuntimeSlot, env contracts.SaveEnvelope, reason string) error {
	if err := d.save(ctx, slot, env); err != nil {
		return err
	}
	d.cursors.ClearBaba(slot.babaID)
	d.babas.SetGen(slot.babaID, env.Gen)
	if err := d.restartLocked(ctx, slot, env.Gen, "baba "+reason); err != nil {
		return err
	}
	d.settle(ctx, slot)
	snap, _ := d.babas.Get(slot.babaID)
	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:     nowISO(),
		BabaID: slot.babaID,
		Skill:  slot.skill,
		Actor:  contracts.AuditActorSystem,
		Kind:   contracts.AuditKindBaba,
		From:   snap.State,
		To:     snap.State,
		Reason: reason,
	})
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
	return nil
}

// workedSince says whether a baba at gen holds work done after the reset that kept a state, which left it one generation on.
func workedSince(kept *contracts.SaveEnvelope, gen int) bool {
	return kept == nil || gen > kept.Gen+1
}

// UndoReset puts back the state the last reset cleared and keeps any work done since in its place, so a second undo returns to it.
func (d *Daemon) UndoReset(ctx context.Context, target string, req contracts.ApiUndoResetRequest) (contracts.ApiUndoResetResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, err := d.resolveBaba(ctx, target, req.HomeDir)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	defer slot.release()
	if err := d.checkHere(slot); err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	kept, err := d.saves.LoadReset(ctx, slot.babaID)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if kept == nil {
		return contracts.ApiUndoResetResponse{}, fmt.Errorf(`no reset to undo for "%s"`, slot.babaID)
	}
	current, err := d.currentLocked(ctx, slot)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}

	swap := workedSince(kept, current.Gen)
	// Two on, so a reset right after this undo sees work to keep.
	nextGen := max(current.Gen, kept.Gen+1) + 2
	slot.clearTitle()
	slot.setTitle(kept.Title)
	slot.setChange(kept.Change)
	restored := slot.envelope(nextGen, kept.State)

	// The new undo is written last: until then a failure leaves the kept state where it was.
	if err := d.replaceStateLocked(ctx, slot, restored, "undo_reset"); err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if swap {
		err = d.saves.SaveReset(ctx, current)
	} else {
		err = d.saves.RemoveReset(ctx, slot.babaID)
	}
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
	return contracts.ApiUndoResetResponse{
		OK:      true,
		BabaID:  slot.babaID,
		Skill:   slot.skill,
		Gen:     nextGen,
		CanUndo: swap,
	}, nil
}
