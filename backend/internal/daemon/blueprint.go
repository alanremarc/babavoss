// Shows a baba again on its screens after its program heard that blueprint state changed.
package daemon

import (
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// showBlueprintChange asks the program for its view and shows it on every screen of the baba. The change reached the
// program first, on the same connection, so the view already knows it.
func (d *Daemon) showBlueprintChange(client *connectedClient, babaID string) {
	slot := d.getSlot(babaID)
	if slot == nil || len(slot.screens()) == 0 {
		return
	}
	op, err := slot.beginOp(client.ctx, contracts.AuditActorSystem, func(contracts.HeldCall) {})
	if err != nil {
		return
	}
	defer op.end()
	snap, ok := d.babas.Get(babaID)
	if !ok || d.runner(slot) != client {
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
	d.showOnScreens(slot, snap.Gen, view, "")
}
