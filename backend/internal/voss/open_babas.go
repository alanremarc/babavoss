// The babas that are open: the voss remembers them, also when it starts again.
package voss

import (
	"cmp"
	"slices"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// openBabas lists the open babas in the order they were opened, in memory and in the voss's store.
type openBabas struct {
	mu    sync.Mutex
	list  []contracts.OpenBabaRecord
	store contracts.VossStore
}

func (o *openBabas) restore(store contracts.VossStore) {
	o.store = store
	o.list, _ = store.OpenBabas()
}

func (o *openBabas) index(babaID string) int {
	return slices.IndexFunc(o.list, func(baba contracts.OpenBabaRecord) bool { return baba.BabaID == babaID })
}

// put adds a baba, or learns what changed about one that is open already.
func (o *openBabas) put(baba contracts.OpenBabaRecord) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if i := o.index(baba.BabaID); i < 0 {
		o.list = append(o.list, baba)
	} else {
		before := o.list[i]
		baba.HomeDir, baba.Title = cmp.Or(baba.HomeDir, before.HomeDir), cmp.Or(baba.Title, before.Title)
		baba.OpenedAt = before.OpenedAt
		if baba == before {
			return
		}
		o.list[i] = baba
	}
	_ = o.store.SetOpenBabas(o.list)
}

// remove reports whether the baba was open.
func (o *openBabas) remove(babaID string) bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	i := o.index(babaID)
	if i < 0 {
		return false
	}
	o.list = slices.Delete(o.list, i, i+1)
	_ = o.store.SetOpenBabas(o.list)
	return true
}

func (o *openBabas) get(babaID string) (contracts.OpenBabaRecord, bool) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if i := o.index(babaID); i >= 0 {
		return o.list[i], true
	}
	return contracts.OpenBabaRecord{}, false
}

func (o *openBabas) all() []contracts.OpenBabaRecord {
	o.mu.Lock()
	defer o.mu.Unlock()
	return slices.Clone(o.list)
}

// noteOpen remembers a baba as open.
func (v *Voss) noteOpen(baba *liveBaba) {
	known := baba.facts()
	v.open.put(contracts.OpenBabaRecord{
		BabaID:   baba.id,
		Skill:    known.skill,
		HomeDir:  known.homeDir,
		Firmware: known.firmware,
		Title:    known.title,
		OpenedAt: nowISO(),
		Birth:    contracts.Birth{Name: known.name, Avatar: known.avatar},
	})
}
