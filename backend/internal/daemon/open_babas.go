// The list of open babas, kept across daemon restarts.
package daemon

import (
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (d *Daemon) recordOpenBaba(babaID, skill, homeDir, title string) {
	if strings.TrimSpace(babaID) == "" || strings.TrimSpace(skill) == "" {
		return
	}
	d.openBabasMu.Lock()
	existing, exists := d.openBabas[babaID]
	rec := contracts.OpenBabaRecord{
		BabaID:   babaID,
		Skill:    skill,
		HomeDir:  absCleanPath(homeDir),
		Title:    title,
		OpenedAt: nowISO(),
	}
	if exists {
		if rec.HomeDir == "" {
			rec.HomeDir = existing.HomeDir
		}
		if rec.Title == "" {
			rec.Title = existing.Title
		}
		rec.OpenedAt = existing.OpenedAt
		if rec == existing {
			d.openBabasMu.Unlock()
			return
		}
	} else {
		d.openBabaOrder = append(d.openBabaOrder, babaID)
	}
	d.openBabas[babaID] = rec
	ordered := make([]contracts.OpenBabaRecord, 0, len(d.openBabaOrder))
	for _, id := range d.openBabaOrder {
		if r, ok := d.openBabas[id]; ok {
			ordered = append(ordered, r)
		}
	}
	d.openBabasMu.Unlock()
	_ = stores.WriteOpenBabas(d.paths, ordered)
}

func (d *Daemon) removeOpenBaba(babaID string) bool {
	d.openBabasMu.Lock()
	if _, exists := d.openBabas[babaID]; !exists {
		d.openBabasMu.Unlock()
		return false
	}
	delete(d.openBabas, babaID)
	nextOrder := make([]string, 0, len(d.openBabaOrder))
	ordered := make([]contracts.OpenBabaRecord, 0, len(d.openBabaOrder))
	for _, id := range d.openBabaOrder {
		if id == babaID {
			continue
		}
		if r, ok := d.openBabas[id]; ok {
			nextOrder = append(nextOrder, id)
			ordered = append(ordered, r)
		}
	}
	d.openBabaOrder = nextOrder
	d.openBabasMu.Unlock()
	_ = stores.WriteOpenBabas(d.paths, ordered)
	return true
}

func (d *Daemon) getOpenBaba(babaID string) (contracts.OpenBabaRecord, bool) {
	d.openBabasMu.RLock()
	defer d.openBabasMu.RUnlock()
	rec, ok := d.openBabas[babaID]
	return rec, ok
}

func (d *Daemon) openBabaIDSet() map[string]struct{} {
	d.openBabasMu.RLock()
	defer d.openBabasMu.RUnlock()
	out := make(map[string]struct{}, len(d.openBabas))
	for id := range d.openBabas {
		out[id] = struct{}{}
	}
	return out
}

func (d *Daemon) snapshotOpenBabas() []contracts.OpenBabaRecord {
	d.openBabasMu.RLock()
	defer d.openBabasMu.RUnlock()
	out := make([]contracts.OpenBabaRecord, 0, len(d.openBabaOrder))
	for _, id := range d.openBabaOrder {
		if rec, ok := d.openBabas[id]; ok {
			out = append(out, rec)
		}
	}
	return out
}
