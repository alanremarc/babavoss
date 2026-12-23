// Shows a baba again on its screens after its program heard that blueprint state changed.
package voss

import (
	"context"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// showBlueprintChange asks the program for its view and shows it on every screen of the baba. The change reached the
// program first, so the view already knows it.
func (d *Voss) showBlueprintChange(ctx context.Context, vm contracts.VM, babaID string) {
	slot := d.getSlot(babaID)
	if slot == nil || len(slot.openScreens()) == 0 {
		return
	}
	op, err := slot.beginOp(ctx, contracts.AuditActorSystem, func(contracts.HeldCall) {})
	if err != nil {
		return
	}
	defer op.end()
	info, ok := d.babas.Get(babaID)
	if !ok || d.vmOf(slot) != vm {
		return
	}
	route := info.Route
	if route == "" {
		route = "/"
	}
	view, err := d.askView(ctx, op, vm, route)
	if err != nil {
		return
	}
	normalizeView(&view)
	slot.setTitle(view.Title)
	d.showOnScreens(slot, info.Gen, view, nil)
}
