// Shows a baba again on its screens after its program heard that blueprint state changed.
package voss

import (
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// showBlueprintChange asks the program for its view and shows it on every screen of the baba. The change reached the
// program first, on the same connection, so the view already knows it.
func (d *Voss) showBlueprintChange(vm *vmConnection, babaID string) {
	slot := d.getSlot(babaID)
	if slot == nil || len(slot.openScreens()) == 0 {
		return
	}
	op, err := slot.beginOp(vm.ctx, contracts.AuditActorSystem, func(contracts.HeldCall) {})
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
	view, err := askVMFor[contracts.BabaView](vm.ctx, d, op, vm, func(id string) contracts.VossToVM {
		return contracts.VossToVM{Type: "view", ID: id, Route: route}
	})
	if err != nil {
		return
	}
	normalizeView(&view)
	slot.setTitle(view.Title)
	d.showOnScreens(slot, info.Gen, view, nil)
}
