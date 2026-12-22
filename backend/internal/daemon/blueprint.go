// Shows a baba again on its open pages after its program heard that blueprint state changed.
package daemon

import (
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// showBlueprintChange asks the program for its view and pushes it to every page of the baba. The change reached the program
// first, on the same connection, so the view already knows it.
func (d *Daemon) showBlueprintChange(client *connectedClient, babaID string) {
	slot := d.getSlot(babaID)
	if slot == nil || client.role != contracts.ClientRoleBrowser {
		return
	}
	op, err := slot.beginOp(client.ctx, contracts.AuditActorSystem, func(contracts.HeldCall) {})
	if err != nil {
		return
	}
	defer op.end()
	snap, ok := d.babas.Get(babaID)
	if !ok || d.getLeaderClient(slot) != client {
		return
	}
	route := snap.Route
	if route == "" {
		route = "/"
	}
	view, err := callClientFor[contracts.ViewSnapshot](client.ctx, d, op, client, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{Type: "vm_view", ID: id, Route: route}
	})
	if err != nil {
		return
	}
	normalizeViewSnapshot(&view)
	slot.setTitle(view.Title)
	d.pushViewToFollowers(slot, snap.Gen, view, "")
}
