// What code a baba runs: its own copy, and how it follows the blueprint's new code.
package daemon

import (
	"context"
	"fmt"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (d *Daemon) watchSkillIfEnabled(skill contracts.DiscoveredSkill) {
	if !d.watchEnabled {
		return
	}
	d.watcherMu.Lock()
	w := d.watcher
	d.watcherMu.Unlock()
	if w != nil {
		_ = w.WatchSkill(skill.Name, skill.Dir, skill.DistDir)
	}
}

func (d *Daemon) resolveSkillForRuntime(ctx context.Context, homeDir, skillName string) (*contracts.DiscoveredSkill, error) {
	discovered, err := d.registry.Find(ctx, homeDir, skillName)
	if err != nil || discovered == nil {
		return nil, err
	}
	d.watchSkillIfEnabled(*discovered)
	return discovered, nil
}

func (d *Daemon) handleWatchedDistChange(skillName string) {
	if d.isStopped() {
		return
	}
	d.invalidateSkillRegistryCache()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	active := d.babas.FindBySkill(skillName, false)
	if len(active) == 0 {
		d.reloadSettingsClients(skillName)
		d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": skillName})
		return
	}

	d.reloadSettingsClients(skillName)
	for _, baba := range active {
		if _, reloadErr := d.ReloadBaba(ctx, contracts.ApiReloadBabaRequest{BabaID: baba.BabaID}); reloadErr != nil {
			d.logf("live reload %s (%s) failed: %v", baba.BabaID, skillName, reloadErr)
		}
	}
}

func (d *Daemon) handleWatchedPromptwareChange(skillName string) {
	if d.isStopped() {
		return
	}
	d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": skillName})
}

// ReloadBaba checkpoints state, re-discovers the skill for a fresh bundle hash, and live-reloads the runtime preserving state & gen.
func (d *Daemon) ReloadBaba(ctx context.Context, req contracts.ApiReloadBabaRequest) (contracts.ApiReloadBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	d.invalidateSkillRegistryCache()

	slot, _, err := d.resolveBabaSlot(ctx, req.BabaID, req.HomeDir)
	if err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}

	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	defer slot.release()

	freshSkill, err := d.resolveSkillForRuntime(ctx, slot.getHomeDir(), slot.skill)
	if err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	if freshSkill == nil {
		return contracts.ApiReloadBabaResponse{}, fmt.Errorf(`Skill "%s" for baba "%s" not found`, slot.skill, slot.babaID)
	}

	currentSnap, hasSnap := d.babas.Get(slot.babaID)
	gen := 0
	prevState := contracts.BabaStateClosed
	if hasSnap {
		gen = currentSnap.Gen
		prevState = currentSnap.State
	}

	if leader := d.getLeaderClient(slot); leader != nil {
		if waitErr := leader.waitReady(ctx); waitErr == nil {
			_ = d.persistCheckpoint(ctx, slot, leader, gen)
		}
	}

	if hasSnap && currentSnap.State == contracts.BabaStateHeadless {
		slot.mu.Lock()
		toStop := slot.headlessInstance
		slot.headlessInstance = nil
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			clients = append(clients, c)
		}
		slot.clients = make(map[string]*connectedClient)
		slot.mu.Unlock()

		if toStop != nil {
			stopCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			_ = toStop.Stop(stopCtx)
			cancel()
		}
		for _, c := range clients {
			c.close(websocket.StatusNormalClosure, "live reload")
		}

		d.babas.CloseBaba(slot.babaID, contracts.BabaTransitionReload)

		if _, bootErr := d.ensureLeaderLocked(ctx, slot, *freshSkill); bootErr != nil {
			return contracts.ApiReloadBabaResponse{}, bootErr
		}
	} else if hasSnap && currentSnap.State == contracts.BabaStateBrowser {
		slot.mu.Lock()
		slot.reloading = true
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			clients = append(clients, c)
		}
		slot.mu.Unlock()

		for _, c := range clients {
			c.send(contracts.RpcDaemonToClient{
				Type:         "reload",
				BundleSha256: freshSkill.BundleSha256,
				Gen:          gen,
			})
		}
	}

	d.babas.NoteReload(slot.babaID)
	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:     nowISO(),
		BabaID: slot.babaID,
		Skill:  slot.skill,
		Actor:  contracts.AuditActorSystem,
		Kind:   contracts.AuditKindBaba,
		From:   prevState,
		To:     prevState,
		Reason: string(contracts.BabaTransitionReload),
	})
	d.emitStudioEvent(contracts.StudioEventBabaReloaded, map[string]any{
		"babaId":       slot.babaID,
		"skill":        slot.skill,
		"gen":          gen,
		"bundleSha256": freshSkill.BundleSha256,
	})

	return contracts.ApiReloadBabaResponse{
		OK:           true,
		BabaID:       slot.babaID,
		Skill:        slot.skill,
		Gen:          gen,
		BundleSha256: freshSkill.BundleSha256,
	}, nil
}

func (d *Daemon) restartOrReloadSlotLocked(ctx context.Context, slot *babaRuntimeSlot, skill contracts.DiscoveredSkill, gen int, reason string) error {
	currentSnap, hasSnap := d.babas.Get(slot.babaID)
	if hasSnap && currentSnap.State == contracts.BabaStateHeadless {
		slot.mu.Lock()
		toStop := slot.headlessInstance
		slot.headlessInstance = nil
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			clients = append(clients, c)
		}
		slot.clients = make(map[string]*connectedClient)
		slot.mu.Unlock()

		if toStop != nil {
			stopCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
			_ = toStop.Stop(stopCtx)
			cancel()
		}
		for _, c := range clients {
			c.close(websocket.StatusNormalClosure, reason)
		}

		d.babas.CloseBaba(slot.babaID, contracts.BabaTransitionReload)
		d.babas.SetGen(slot.babaID, gen)
		slot.mu.Lock()
		slot.loadedFromDisk = true
		slot.mu.Unlock()

		_, bootErr := d.ensureLeaderLocked(ctx, slot, skill)
		return bootErr
	}

	if hasSnap && currentSnap.State == contracts.BabaStateBrowser {
		slot.mu.Lock()
		slot.reloading = true
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			clients = append(clients, c)
		}
		slot.mu.Unlock()

		for _, c := range clients {
			c.send(contracts.RpcDaemonToClient{
				Type:         "reload",
				BundleSha256: skill.BundleSha256,
				Gen:          gen,
			})
		}
	}
	return nil
}
