// Pure thread-safe BabaRegistry (keyed by babaId): which babas are awake, who sees them, and the notices for agents.
package core

import (
	"fmt"
	"slices"
	"sort"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type babaRecord struct {
	babaID    string
	skill     string
	homeDir   string
	vmID      string   // the VM that runs the baba, "" while it sleeps
	screens   []string // the browser tabs that show it
	gen       int
	route     string
	createdAt string
	updatedAt string
}

func (rec *babaRecord) status() contracts.BabaStatus {
	switch {
	case rec.vmID == "":
		return contracts.BabaAsleep
	case len(rec.screens) == 0:
		return contracts.BabaAwake
	default:
		return contracts.BabaShown
	}
}

// BabaRegistry knows every baba the voss has met: its status, its gen, and the notices agents have not read yet.
type BabaRegistry struct {
	mu      sync.RWMutex
	babas   map[string]*babaRecord
	notices []contracts.BabaNotice
	now     func() string
}

// NewBabaRegistry creates a new BabaRegistry with an optional clock function.
func NewBabaRegistry(now func() string) *BabaRegistry {
	if now == nil {
		now = func() string {
			return time.Now().UTC().Format(time.RFC3339Nano)
		}
	}
	return &BabaRegistry{
		babas:   make(map[string]*babaRecord),
		notices: make([]contracts.BabaNotice, 0),
		now:     now,
	}
}

func (r *BabaRegistry) infoLocked(rec *babaRecord) contracts.BabaInfo {
	var vmID *string
	if rec.vmID != "" {
		v := rec.vmID
		vmID = &v
	}
	return contracts.BabaInfo{
		BabaID:    rec.babaID,
		Skill:     rec.skill,
		HomeDir:   rec.homeDir,
		Status:    rec.status(),
		VMID:      vmID,
		ScreenIDs: slices.Clone(rec.screens),
		Gen:       rec.gen,
		Route:     rec.route,
		CreatedAt: rec.createdAt,
		UpdatedAt: rec.updatedAt,
	}
}

func (r *BabaRegistry) pushNoticeLocked(babaID, skill string, kind contracts.BabaNoticeKind) {
	r.notices = append(r.notices, contracts.BabaNotice{
		Kind:   kind,
		BabaID: babaID,
		Skill:  skill,
		At:     r.now(),
	})
}

// Register adds a sleeping baba at initialGen, or moves a known one to homeDir.
func (r *BabaRegistry) Register(babaID, skill, homeDir string, initialGen int) contracts.BabaInfo {
	r.mu.Lock()
	defer r.mu.Unlock()

	if existing, ok := r.babas[babaID]; ok {
		if homeDir != "" {
			existing.homeDir = homeDir
		}
		return r.infoLocked(existing)
	}

	ts := r.now()
	created := &babaRecord{
		babaID:    babaID,
		skill:     skill,
		homeDir:   homeDir,
		gen:       initialGen,
		route:     "/",
		createdAt: ts,
		updatedAt: ts,
	}
	r.babas[babaID] = created
	return r.infoLocked(created)
}

// Get returns what is known of babaID, if it is registered.
func (r *BabaRegistry) Get(babaID string) (contracts.BabaInfo, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return contracts.BabaInfo{}, false
	}
	return r.infoLocked(rec), true
}

// List returns registered babas sorted by updatedAt descending, then babaId ascending.
func (r *BabaRegistry) List(includeAsleep bool) []contracts.BabaInfo {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]contracts.BabaInfo, 0, len(r.babas))
	for _, rec := range r.babas {
		if includeAsleep || rec.vmID != "" {
			out = append(out, r.infoLocked(rec))
		}
	}

	sort.Slice(out, func(i, j int) bool {
		if out[i].UpdatedAt != out[j].UpdatedAt {
			return out[i].UpdatedAt > out[j].UpdatedAt
		}
		return out[i].BabaID < out[j].BabaID
	})

	return out
}

// FindBySkill returns babas matching skill sorted identically to List.
func (r *BabaRegistry) FindBySkill(skill string, includeAsleep bool) []contracts.BabaInfo {
	all := r.List(includeAsleep)
	out := make([]contracts.BabaInfo, 0)
	for _, p := range all {
		if p.Skill == skill {
			out = append(out, p)
		}
	}
	return out
}

// SetGen sets the gen of a known baba.
func (r *BabaRegistry) SetGen(babaID string, gen int) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if rec, ok := r.babas[babaID]; ok {
		rec.gen = gen
		rec.updatedAt = r.now()
	}
}

// AdvanceGen adds one to the gen of a known baba and returns it.
func (r *BabaRegistry) AdvanceGen(babaID string) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return 0, fmt.Errorf("unknown babaId: %s", babaID)
	}
	rec.gen++
	rec.updatedAt = r.now()
	return rec.gen, nil
}

// SetRoute sets the route a known baba was last seen on.
func (r *BabaRegistry) SetRoute(babaID, route string) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if rec, ok := r.babas[babaID]; ok {
		rec.route = route
		rec.updatedAt = r.now()
	}
}

// change reports how rec's status moved from before, or nil when it did not.
func (r *BabaRegistry) change(rec *babaRecord, before contracts.BabaStatus, reason contracts.BabaTransitionReason) *contracts.BabaTransitionEffect {
	after := rec.status()
	if after == before {
		return nil
	}
	rec.updatedAt = r.now()
	return &contracts.BabaTransitionEffect{From: before, To: after, Reason: reason}
}

// Wake makes vmID the VM that runs a sleeping baba. An awake baba keeps the VM it has.
func (r *BabaRegistry) Wake(babaID, vmID string) (*contracts.BabaTransitionEffect, contracts.BabaInfo, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return nil, contracts.BabaInfo{}, fmt.Errorf("unknown babaId: %s", babaID)
	}
	if rec.vmID != "" {
		return nil, r.infoLocked(rec), nil
	}
	rec.vmID = vmID
	reason := contracts.BabaTransitionWoke
	if len(rec.screens) > 0 {
		reason = contracts.BabaTransitionShown
	}
	effect := r.change(rec, contracts.BabaAsleep, reason)
	return effect, r.infoLocked(rec), nil
}

// SetScreens says which browser tabs show a baba now. The first one to come and the last one to leave change its status,
// and with notifyPerson an agent hears of it.
func (r *BabaRegistry) SetScreens(babaID string, screenIDs []string, notifyPerson bool) (*contracts.BabaTransitionEffect, contracts.BabaInfo) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return nil, contracts.BabaInfo{}
	}
	before := rec.status()
	rec.screens = slices.Clone(screenIDs)
	reason, notice := contracts.BabaTransitionShown, contracts.BabaNoticeOpenedByPerson
	if len(rec.screens) == 0 {
		reason, notice = contracts.BabaTransitionLeft, contracts.BabaNoticeClosedByPerson
	}
	effect := r.change(rec, before, reason)
	if effect != nil && notifyPerson {
		r.pushNoticeLocked(babaID, rec.skill, notice)
		effect.Notice = notice
	}
	return effect, r.infoLocked(rec)
}

// DropVM takes the baba from the VM vmID, or from whichever VM runs it when vmID is empty. Its screens stay,
// so the next VM shows on them.
func (r *BabaRegistry) DropVM(babaID, vmID string, reason contracts.BabaTransitionReason) *contracts.BabaTransitionEffect {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok || rec.vmID == "" || (vmID != "" && rec.vmID != vmID) {
		return nil
	}
	before := rec.status()
	rec.vmID = ""
	return r.change(rec, before, reason)
}

// Sleep marks a baba as asleep and on no screen.
func (r *BabaRegistry) Sleep(babaID string, reason contracts.BabaTransitionReason) (*contracts.BabaTransitionEffect, *contracts.BabaInfo) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if reason == "" {
		reason = contracts.BabaTransitionClose
	}
	rec, ok := r.babas[babaID]
	if !ok {
		return nil, nil
	}
	before := rec.status()
	rec.vmID, rec.screens = "", nil
	effect := r.change(rec, before, reason)
	info := r.infoLocked(rec)
	return effect, &info
}

// NoteReload updates updatedAt and pushes a "reloaded" notice for babaID.
func (r *BabaRegistry) NoteReload(babaID string) (contracts.BabaInfo, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return contracts.BabaInfo{}, false
	}
	rec.updatedAt = r.now()
	r.pushNoticeLocked(babaID, rec.skill, contracts.BabaNoticeReloaded)
	return r.infoLocked(rec), true
}

// NoteAnswered queues how an action or a view ended after the person answered the host call it was waiting on.
func (r *BabaRegistry) NoteAnswered(babaID, skill, text string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.pushNoticeLocked(babaID, skill, contracts.BabaNoticeAnswered)
	r.notices[len(r.notices)-1].Text = text
}

// Remove deletes a baba record from the registry.
func (r *BabaRegistry) Remove(babaID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	if _, ok := r.babas[babaID]; !ok {
		return false
	}
	delete(r.babas, babaID)
	return true
}

// PeekNotices returns a copy of all currently queued notices without draining them.
func (r *BabaRegistry) PeekNotices() []contracts.BabaNotice {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]contracts.BabaNotice, len(r.notices))
	copy(out, r.notices)
	return out
}

// DrainNotices returns and clears all queued notices.
func (r *BabaRegistry) DrainNotices() []contracts.BabaNotice {
	r.mu.Lock()
	defer r.mu.Unlock()

	if len(r.notices) == 0 {
		return []contracts.BabaNotice{}
	}
	out := r.notices
	r.notices = make([]contracts.BabaNotice, 0)
	return out
}
