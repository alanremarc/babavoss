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
	runner    string   // the VM that runs the baba, "" while it sleeps
	screens   []string // the browser tabs that show it
	gen       int
	route     string
	createdAt string
	updatedAt string
}

func (rec *babaRecord) state() contracts.BabaState {
	switch {
	case rec.runner == "":
		return contracts.BabaStateClosed
	case len(rec.screens) == 0:
		return contracts.BabaStateHeadless
	default:
		return contracts.BabaStateBrowser
	}
}

// BabaRegistry knows every baba the host has met: its state, its gen, and the notices agents have not read yet.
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

func babaStateToRuntime(state contracts.BabaState) contracts.BabaRuntimeKind {
	switch state {
	case contracts.BabaStateBrowser:
		return contracts.BabaRuntimeBrowser
	case contracts.BabaStateHeadless:
		return contracts.BabaRuntimeHeadless
	default:
		return contracts.BabaRuntimeClosed
	}
}

func (r *BabaRegistry) toSnapshotLocked(rec *babaRecord) contracts.BabaSnapshot {
	var runner *string
	if rec.runner != "" {
		v := rec.runner
		runner = &v
	}
	return contracts.BabaSnapshot{
		BabaID:          rec.babaID,
		Skill:           rec.skill,
		HomeDir:         rec.homeDir,
		State:           rec.state(),
		Runtime:         babaStateToRuntime(rec.state()),
		RunnerClientID:  runner,
		ScreenClientIDs: slices.Clone(rec.screens),
		Gen:             rec.gen,
		Route:           rec.route,
		CreatedAt:       rec.createdAt,
		UpdatedAt:       rec.updatedAt,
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
func (r *BabaRegistry) Register(babaID, skill, homeDir string, initialGen int) contracts.BabaSnapshot {
	r.mu.Lock()
	defer r.mu.Unlock()

	if existing, ok := r.babas[babaID]; ok {
		if homeDir != "" {
			existing.homeDir = homeDir
		}
		return r.toSnapshotLocked(existing)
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
	return r.toSnapshotLocked(created)
}

// Get returns a snapshot of babaID if registered.
func (r *BabaRegistry) Get(babaID string) (contracts.BabaSnapshot, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return contracts.BabaSnapshot{}, false
	}
	return r.toSnapshotLocked(rec), true
}

// List returns registered babas sorted by updatedAt descending, then babaId ascending.
func (r *BabaRegistry) List(includeClosed bool) []contracts.BabaSnapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]contracts.BabaSnapshot, 0, len(r.babas))
	for _, rec := range r.babas {
		if includeClosed || rec.runner != "" {
			out = append(out, r.toSnapshotLocked(rec))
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
func (r *BabaRegistry) FindBySkill(skill string, includeClosed bool) []contracts.BabaSnapshot {
	all := r.List(includeClosed)
	out := make([]contracts.BabaSnapshot, 0)
	for _, p := range all {
		if p.Skill == skill {
			out = append(out, p)
		}
	}
	return out
}

// SetGen updates the generation counter of an existing baba.
func (r *BabaRegistry) SetGen(babaID string, gen int) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if rec, ok := r.babas[babaID]; ok {
		rec.gen = gen
		rec.updatedAt = r.now()
	}
}

// AdvanceGen increments and returns the generation counter of an existing baba.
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

// SetRoute updates the active route of an existing baba.
func (r *BabaRegistry) SetRoute(babaID, route string) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if rec, ok := r.babas[babaID]; ok {
		rec.route = route
		rec.updatedAt = r.now()
	}
}

// change reports how rec's state moved from before, or nil when it did not.
func (r *BabaRegistry) change(rec *babaRecord, before contracts.BabaState, reason contracts.BabaTransitionReason) *contracts.BabaTransitionEffect {
	after := rec.state()
	if after == before {
		return nil
	}
	rec.updatedAt = r.now()
	return &contracts.BabaTransitionEffect{From: before, To: after, Reason: reason}
}

// Wake makes clientID the VM that runs a sleeping baba. An awake baba keeps the VM it has.
func (r *BabaRegistry) Wake(babaID, clientID string) (*contracts.BabaTransitionEffect, contracts.BabaSnapshot, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return nil, contracts.BabaSnapshot{}, fmt.Errorf("unknown babaId: %s", babaID)
	}
	if rec.runner != "" {
		return nil, r.toSnapshotLocked(rec), nil
	}
	rec.runner = clientID
	reason := contracts.BabaTransitionOpenHeadless
	if len(rec.screens) > 0 {
		reason = contracts.BabaTransitionOpenBrowser
	}
	effect := r.change(rec, contracts.BabaStateClosed, reason)
	return effect, r.toSnapshotLocked(rec), nil
}

// SetScreens says which browser tabs show a baba now. The first one to come and the last one to leave change its state,
// and with notifyPerson an agent hears of it.
func (r *BabaRegistry) SetScreens(babaID string, clientIDs []string, notifyPerson bool) (*contracts.BabaTransitionEffect, contracts.BabaSnapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return nil, contracts.BabaSnapshot{}
	}
	before := rec.state()
	rec.screens = slices.Clone(clientIDs)
	reason, notice := contracts.BabaTransitionOpenBrowser, contracts.BabaNoticeOpenedByPerson
	if len(rec.screens) == 0 {
		reason, notice = contracts.BabaTransitionTabClose, contracts.BabaNoticeClosedByPerson
	}
	effect := r.change(rec, before, reason)
	if effect != nil && notifyPerson {
		r.pushNoticeLocked(babaID, rec.skill, notice)
		effect.Notice = notice
	}
	return effect, r.toSnapshotLocked(rec)
}

// DropRunner takes the baba from the VM clientID, or from whichever VM runs it when clientID is empty. Its screens stay,
// so the next VM shows on them.
func (r *BabaRegistry) DropRunner(babaID, clientID string, reason contracts.BabaTransitionReason) *contracts.BabaTransitionEffect {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok || rec.runner == "" || (clientID != "" && rec.runner != clientID) {
		return nil
	}
	before := rec.state()
	rec.runner = ""
	return r.change(rec, before, reason)
}

// Sleep marks a baba as asleep and on no screen.
func (r *BabaRegistry) Sleep(babaID string, reason contracts.BabaTransitionReason) (*contracts.BabaTransitionEffect, *contracts.BabaSnapshot) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if reason == "" {
		reason = contracts.BabaTransitionClose
	}
	rec, ok := r.babas[babaID]
	if !ok {
		return nil, nil
	}
	before := rec.state()
	rec.runner, rec.screens = "", nil
	effect := r.change(rec, before, reason)
	snap := r.toSnapshotLocked(rec)
	return effect, &snap
}

// NoteReload updates updatedAt and pushes a "reloaded" notice for babaID.
func (r *BabaRegistry) NoteReload(babaID string) (contracts.BabaSnapshot, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return contracts.BabaSnapshot{}, false
	}
	rec.updatedAt = r.now()
	r.pushNoticeLocked(babaID, rec.skill, contracts.BabaNoticeReloaded)
	return r.toSnapshotLocked(rec), true
}

// NoteAnswered queues how an operation ended after the person answered the host call it was waiting on.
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
