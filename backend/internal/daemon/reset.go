// Reset of a baba to a clean state, and the one undo it keeps.
package daemon

import (
	"context"
	"fmt"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (d *Daemon) captureCurrentStateLocked(ctx context.Context, slot *babaRuntimeSlot, babaID string) (any, int, string, bool) {
	currentGen := 0
	if snap, ok := d.babas.Get(babaID); ok {
		currentGen = snap.Gen
	}
	title := ""
	if slot != nil {
		title = slot.getTitle()
		if leader := d.getLeaderClient(slot); leader != nil {
			if waitErr := leader.waitReady(ctx); waitErr == nil {
				if state, dumpErr := callClient[any](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
					return contracts.RpcDaemonToClient{Type: "vm_dump", ID: id}
				}); dumpErr == nil {
					return state, currentGen, title, true
				}
			}
		}
	}
	if saved, err := d.saves.Load(ctx, babaID); err == nil && saved != nil {
		if saved.Gen > currentGen {
			currentGen = saved.Gen
		}
		if title == "" {
			title = saved.Title
		}
		return saved.State, currentGen, title, true
	}
	return nil, currentGen, title, false
}

// ResetBaba keeps the current state for one undo, clears save.json, advances gen monotonically, and reloads any active runtime cleanly.
func (d *Daemon) ResetBaba(ctx context.Context, babaOrSkill string, req contracts.ApiResetBabaRequest) (contracts.ApiResetBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, skill, targetID, err := d.resolveBabaTarget(ctx, babaOrSkill, req.HomeDir, false)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	if skill == nil {
		return contracts.ApiResetBabaResponse{}, fmt.Errorf(`Skill for "%s" not found`, babaOrSkill)
	}

	if slot != nil {
		if err := slot.acquire(ctx); err != nil {
			return contracts.ApiResetBabaResponse{}, err
		}
		defer slot.release()
	}

	if slot != nil {
		_, _ = d.hydrateGenFromDisk(ctx, slot)
	}
	existingSave, _ := d.saves.Load(ctx, targetID)
	curState, currentGen, curTitle, hasCur := d.captureCurrentStateLocked(ctx, slot, targetID)

	kept, err := d.resets.Load(ctx, targetID)
	if err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	if hasCur && (currentGen > 0 || existingSave != nil) {
		projDir := req.HomeDir
		if slot != nil && slot.getHomeDir() != "" {
			projDir = slot.getHomeDir()
		}
		if projDir == "" {
			projDir = d.defaultHomeDir
		}
		if workedSince(kept, currentGen) {
			kept = &contracts.SaveEnvelope{
				SchemaVersion: 1,
				BabaID:        targetID,
				Skill:         skill.Name,
				Title:         curTitle,
				HomeDir:       projDir,
				SavedAt:       nowISO(),
				State:         curState,
			}
		}
		// A reset of a baba nobody touched since the last one keeps what that one kept.
		kept.Gen = currentGen
		if err := d.resets.Save(ctx, *kept); err != nil {
			return contracts.ApiResetBabaResponse{}, fmt.Errorf("keep the state for undo: %w", err)
		}
	}

	nextGen := 0
	if existingSave != nil || currentGen > 0 {
		nextGen = currentGen + 1
	}

	if err := d.saves.Remove(ctx, targetID); err != nil {
		return contracts.ApiResetBabaResponse{}, err
	}
	d.cursors.ClearBaba(targetID)

	if slot != nil {
		slot.clearTitle()
		d.babas.SetGen(targetID, nextGen)
		slot.mu.Lock()
		slot.loadedFromDisk = true
		slot.mu.Unlock()
		if err := d.restartOrReloadSlotLocked(ctx, slot, *skill, nextGen, "baba reset"); err != nil {
			return contracts.ApiResetBabaResponse{}, err
		}
		curSnap, _ := d.babas.Get(targetID)
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:     nowISO(),
			BabaID: targetID,
			Skill:  skill.Name,
			Actor:  contracts.AuditActorSystem,
			Kind:   contracts.AuditKindBaba,
			From:   curSnap.State,
			To:     curSnap.State,
			Reason: "reset",
		})
	}

	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": targetID})

	return contracts.ApiResetBabaResponse{
		OK:      true,
		BabaID:  targetID,
		Skill:   skill.Name,
		Gen:     nextGen,
		CanUndo: kept != nil,
	}, nil
}

// workedSince says whether a baba at gen holds work done after the reset that kept a state, which left it one generation on.
func workedSince(kept *contracts.SaveEnvelope, gen int) bool {
	return kept == nil || gen > kept.Gen+1
}

// UndoReset puts back the state the last reset cleared and keeps any work done since in its place, so a second undo returns to it.
func (d *Daemon) UndoReset(ctx context.Context, babaOrSkill string, req contracts.ApiUndoResetRequest) (contracts.ApiUndoResetResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	slot, skill, targetID, err := d.resolveBabaTarget(ctx, babaOrSkill, req.HomeDir, false)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if slot == nil || skill == nil {
		return contracts.ApiUndoResetResponse{}, fmt.Errorf(`Baba "%s" not found`, babaOrSkill)
	}
	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	defer slot.release()

	kept, err := d.resets.Load(ctx, targetID)
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if kept == nil {
		return contracts.ApiUndoResetResponse{}, fmt.Errorf(`no reset to undo for "%s"`, targetID)
	}

	_, _ = d.hydrateGenFromDisk(ctx, slot)
	curState, currentGen, curTitle, hasCur := d.captureCurrentStateLocked(ctx, slot, targetID)
	swap := hasCur && workedSince(kept, currentGen)
	// Two on, so a reset right after this undo sees work to keep.
	nextGen := max(currentGen, kept.Gen+1) + 2

	restored := *kept
	restored.Gen = nextGen
	restored.SavedAt = nowISO()
	restored.HomeDir = slot.getHomeDir()
	replaced := contracts.SaveEnvelope{
		SchemaVersion: 1,
		BabaID:        targetID,
		Skill:         skill.Name,
		Title:         curTitle,
		HomeDir:       slot.getHomeDir(),
		Gen:           currentGen,
		SavedAt:       nowISO(),
		State:         curState,
	}
	if err := d.saves.Save(ctx, restored); err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}
	if swap {
		err = d.resets.Save(ctx, replaced)
	} else {
		err = d.resets.Remove(ctx, targetID)
	}
	if err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}

	d.cursors.ClearBaba(targetID)
	d.babas.SetGen(targetID, nextGen)
	slot.setTitle(restored.Title)
	if restored.Title == "" {
		slot.clearTitle()
	}
	if err := d.restartOrReloadSlotLocked(ctx, slot, *skill, nextGen, "reset undone"); err != nil {
		return contracts.ApiUndoResetResponse{}, err
	}

	curSnap, _ := d.babas.Get(targetID)
	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:     nowISO(),
		BabaID: targetID,
		Skill:  skill.Name,
		Actor:  contracts.AuditActorSystem,
		Kind:   contracts.AuditKindBaba,
		From:   curSnap.State,
		To:     curSnap.State,
		Reason: "undo_reset",
	})
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": targetID})

	return contracts.ApiUndoResetResponse{
		OK:      true,
		BabaID:  targetID,
		Skill:   skill.Name,
		Gen:     nextGen,
		CanUndo: swap,
	}, nil
}
