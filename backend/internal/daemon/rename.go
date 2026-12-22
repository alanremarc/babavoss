// The name a person or an agent gives a baba. It wins over the title the program shows.
package daemon

import (
	"context"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const maxNameLength = 80

// RenameBaba names a baba, or returns it to its title when the name is empty. The state does not change, so gen stays.
func (d *Daemon) RenameBaba(ctx context.Context, target string, req contracts.ApiRenameBabaRequest) (contracts.ApiRenameBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	name := strings.Join(strings.Fields(req.Name), " ")
	if utf8.RuneCountInString(name) > maxNameLength {
		return contracts.ApiRenameBabaResponse{}, fmt.Errorf("a name can be at most %d characters long", maxNameLength)
	}
	slot, err := d.resolveBaba(ctx, target, req.HomeDir)
	if err != nil {
		return contracts.ApiRenameBabaResponse{}, err
	}
	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiRenameBabaResponse{}, err
	}
	defer slot.release()
	saved, err := d.hydrate(ctx, slot)
	if err != nil {
		return contracts.ApiRenameBabaResponse{}, err
	}
	if err := d.checkHere(slot); err != nil {
		return contracts.ApiRenameBabaResponse{}, err
	}

	before := slot.getName()
	slot.setName(name)
	if leader := d.getLeaderClient(slot); leader != nil {
		if err = leader.waitReady(ctx); err == nil {
			snap, _ := d.babas.Get(slot.babaID)
			err = d.persistCheckpoint(ctx, slot, leader, snap.Gen)
		}
	} else if name != before {
		snap, _ := d.babas.Get(slot.babaID)
		err = d.save(ctx, slot, slot.envelope(snap.Gen, stateOf(saved)))
	}
	if err != nil {
		slot.setName(before)
		return contracts.ApiRenameBabaResponse{}, err
	}
	d.settle(ctx, slot)
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
	return contracts.ApiRenameBabaResponse{OK: true, BabaID: slot.babaID, Name: name}, nil
}
