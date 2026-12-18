// Pure thread-safe PageRegistry state machine (keyed by pageId), headless-to-browser promotion, and notice queue.
package core

import (
	"fmt"
	"slices"
	"sort"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type pageRecord struct {
	pageID            string
	skill             string
	projectDir        string
	state             contracts.PageState
	leaderClientID    *string
	followerClientIDs []string
	gen               int
	route             string
	createdAt         string
	updatedAt         string
}

// WakeHeadlessResult is returned by PageRegistry.WakeHeadless.
type WakeHeadlessResult struct {
	Effect   *contracts.PageTransitionEffect
	Snapshot contracts.PageSnapshot
}

// BrowserConnectResult is returned by PageRegistry.ConnectBrowser.
type BrowserConnectResult struct {
	AssignedRole contracts.LeaseRole
	Effect       *contracts.PageTransitionEffect
	Snapshot     contracts.PageSnapshot
}

// DisconnectResult is returned by PageRegistry.DisconnectClient and ClosePage.
type DisconnectResult struct {
	Effect   *contracts.PageTransitionEffect
	Snapshot *contracts.PageSnapshot
}

// PageRegistry manages page lifecycle states, leases, and human-first notices.
type PageRegistry struct {
	mu      sync.RWMutex
	pages   map[string]*pageRecord
	notices []contracts.PageNotice
	now     func() string
}

// NewPageRegistry creates a new PageRegistry with an optional clock function.
func NewPageRegistry(now func() string) *PageRegistry {
	if now == nil {
		now = func() string {
			return time.Now().UTC().Format(time.RFC3339Nano)
		}
	}
	return &PageRegistry{
		pages:   make(map[string]*pageRecord),
		notices: make([]contracts.PageNotice, 0),
		now:     now,
	}
}

func pageStateToRuntime(state contracts.PageState) contracts.PageRuntimeKind {
	switch state {
	case contracts.PageStateBrowser:
		return contracts.PageRuntimeBrowser
	case contracts.PageStateHeadless:
		return contracts.PageRuntimeHeadless
	default:
		return contracts.PageRuntimeClosed
	}
}

func (r *PageRegistry) toSnapshotLocked(rec *pageRecord) contracts.PageSnapshot {
	var leader *string
	if rec.leaderClientID != nil {
		v := *rec.leaderClientID
		leader = &v
	}
	followers := make([]string, len(rec.followerClientIDs))
	copy(followers, rec.followerClientIDs)

	return contracts.PageSnapshot{
		PageID:            rec.pageID,
		Skill:             rec.skill,
		ProjectDir:        rec.projectDir,
		State:             rec.state,
		Runtime:           pageStateToRuntime(rec.state),
		LeaderClientID:    leader,
		FollowerClientIDs: followers,
		Gen:               rec.gen,
		Route:             rec.route,
		CreatedAt:         rec.createdAt,
		UpdatedAt:         rec.updatedAt,
	}
}

func (r *PageRegistry) pushNoticeLocked(pageID, skill string, kind contracts.PageNoticeKind) {
	r.notices = append(r.notices, contracts.PageNotice{
		Kind:   kind,
		PageID: pageID,
		Skill:  skill,
		At:     r.now(),
	})
}

// Register creates or updates a page record in CLOSED state with initialGen.
func (r *PageRegistry) Register(pageID, skill, projectDir string, initialGen int) contracts.PageSnapshot {
	r.mu.Lock()
	defer r.mu.Unlock()

	if existing, ok := r.pages[pageID]; ok {
		if projectDir != "" {
			existing.projectDir = projectDir
		}
		return r.toSnapshotLocked(existing)
	}

	ts := r.now()
	created := &pageRecord{
		pageID:            pageID,
		skill:             skill,
		projectDir:        projectDir,
		state:             contracts.PageStateClosed,
		leaderClientID:    nil,
		followerClientIDs: make([]string, 0),
		gen:               initialGen,
		route:             "/",
		createdAt:         ts,
		updatedAt:         ts,
	}
	r.pages[pageID] = created
	return r.toSnapshotLocked(created)
}

// Get returns a snapshot of pageID if registered.
func (r *PageRegistry) Get(pageID string) (contracts.PageSnapshot, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	rec, ok := r.pages[pageID]
	if !ok {
		return contracts.PageSnapshot{}, false
	}
	return r.toSnapshotLocked(rec), true
}

// List returns registered pages sorted by updatedAt descending, then pageId ascending.
func (r *PageRegistry) List(includeClosed bool) []contracts.PageSnapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]contracts.PageSnapshot, 0, len(r.pages))
	for _, rec := range r.pages {
		if includeClosed || rec.state != contracts.PageStateClosed {
			out = append(out, r.toSnapshotLocked(rec))
		}
	}

	sort.Slice(out, func(i, j int) bool {
		if out[i].UpdatedAt != out[j].UpdatedAt {
			return out[i].UpdatedAt > out[j].UpdatedAt
		}
		return out[i].PageID < out[j].PageID
	})

	return out
}

// FindBySkill returns pages matching skill sorted identically to List.
func (r *PageRegistry) FindBySkill(skill string, includeClosed bool) []contracts.PageSnapshot {
	all := r.List(includeClosed)
	out := make([]contracts.PageSnapshot, 0)
	for _, p := range all {
		if p.Skill == skill {
			out = append(out, p)
		}
	}
	return out
}

// SetGen updates the generation counter of an existing page.
func (r *PageRegistry) SetGen(pageID string, gen int) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if rec, ok := r.pages[pageID]; ok {
		rec.gen = gen
		rec.updatedAt = r.now()
	}
}

// AdvanceGen increments and returns the generation counter of an existing page.
func (r *PageRegistry) AdvanceGen(pageID string) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.pages[pageID]
	if !ok {
		return 0, fmt.Errorf("unknown pageId: %s", pageID)
	}
	rec.gen++
	rec.updatedAt = r.now()
	return rec.gen, nil
}

// SetRoute updates the active route of an existing page.
func (r *PageRegistry) SetRoute(pageID, route string) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if rec, ok := r.pages[pageID]; ok {
		rec.route = route
		rec.updatedAt = r.now()
	}
}

// WakeHeadless transitions a CLOSED page to HEADLESS with clientID as leader.
func (r *PageRegistry) WakeHeadless(pageID, clientID string) (WakeHeadlessResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.pages[pageID]
	if !ok {
		return WakeHeadlessResult{}, fmt.Errorf("unknown pageId: %s", pageID)
	}

	if rec.state != contracts.PageStateClosed {
		return WakeHeadlessResult{
			Effect:   nil,
			Snapshot: r.toSnapshotLocked(rec),
		}, nil
	}

	from := rec.state
	idCopy := clientID
	rec.state = contracts.PageStateHeadless
	rec.leaderClientID = &idCopy
	rec.followerClientIDs = make([]string, 0)
	rec.updatedAt = r.now()

	effect := &contracts.PageTransitionEffect{
		From:            from,
		To:              contracts.PageStateHeadless,
		Reason:          contracts.PageTransitionOpenHeadless,
		PromoteClientID: clientID,
	}

	return WakeHeadlessResult{
		Effect:   effect,
		Snapshot: r.toSnapshotLocked(rec),
	}, nil
}

// ConnectBrowser attaches a browser client, promoting CLOSED/HEADLESS pages, handling steal or follower assignment.
func (r *PageRegistry) ConnectBrowser(pageID, clientID string, steal, notifyPerson bool) (BrowserConnectResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.pages[pageID]
	if !ok {
		return BrowserConnectResult{}, fmt.Errorf("unknown pageId: %s", pageID)
	}

	if rec.state == contracts.PageStateClosed {
		idCopy := clientID
		rec.state = contracts.PageStateBrowser
		rec.leaderClientID = &idCopy
		rec.followerClientIDs = make([]string, 0)
		rec.updatedAt = r.now()

		effect := &contracts.PageTransitionEffect{
			From:            contracts.PageStateClosed,
			To:              contracts.PageStateBrowser,
			Reason:          contracts.PageTransitionOpenBrowser,
			PromoteClientID: clientID,
		}
		if notifyPerson {
			r.pushNoticeLocked(pageID, rec.skill, contracts.PageNoticeOpenedByPerson)
			effect.Notice = contracts.PageNoticeOpenedByPerson
		}

		return BrowserConnectResult{
			AssignedRole: contracts.LeaseRoleLeader,
			Effect:       effect,
			Snapshot:     r.toSnapshotLocked(rec),
		}, nil
	}

	if rec.state == contracts.PageStateHeadless {
		var priorHeadless string
		if rec.leaderClientID != nil {
			priorHeadless = *rec.leaderClientID
		}
		idCopy := clientID
		rec.state = contracts.PageStateBrowser
		rec.leaderClientID = &idCopy
		rec.followerClientIDs = make([]string, 0)
		rec.updatedAt = r.now()

		effect := &contracts.PageTransitionEffect{
			From:            contracts.PageStateHeadless,
			To:              contracts.PageStateBrowser,
			Reason:          contracts.PageTransitionPromoteBrowser,
			DrainHeadless:   true,
			StopHeadless:    true,
			DemoteClientID:  priorHeadless,
			PromoteClientID: clientID,
		}
		if notifyPerson {
			r.pushNoticeLocked(pageID, rec.skill, contracts.PageNoticeOpenedByPerson)
			effect.Notice = contracts.PageNoticeOpenedByPerson
		}

		return BrowserConnectResult{
			AssignedRole: contracts.LeaseRoleLeader,
			Effect:       effect,
			Snapshot:     r.toSnapshotLocked(rec),
		}, nil
	}

	if rec.leaderClientID != nil && *rec.leaderClientID == clientID {
		return BrowserConnectResult{
			AssignedRole: contracts.LeaseRoleLeader,
			Effect:       nil,
			Snapshot:     r.toSnapshotLocked(rec),
		}, nil
	}

	if steal && rec.leaderClientID != nil {
		priorLeader := *rec.leaderClientID
		rec.followerClientIDs = slices.DeleteFunc(rec.followerClientIDs, func(id string) bool {
			return id == clientID
		})
		if !slices.Contains(rec.followerClientIDs, priorLeader) {
			rec.followerClientIDs = append(rec.followerClientIDs, priorLeader)
		}
		idCopy := clientID
		rec.leaderClientID = &idCopy
		rec.updatedAt = r.now()

		return BrowserConnectResult{
			AssignedRole: contracts.LeaseRoleLeader,
			Effect: &contracts.PageTransitionEffect{
				From:            contracts.PageStateBrowser,
				To:              contracts.PageStateBrowser,
				Reason:          contracts.PageTransitionTabSteal,
				DemoteClientID:  priorLeader,
				PromoteClientID: clientID,
			},
			Snapshot: r.toSnapshotLocked(rec),
		}, nil
	}

	if !slices.Contains(rec.followerClientIDs, clientID) {
		rec.followerClientIDs = append(rec.followerClientIDs, clientID)
	}

	return BrowserConnectResult{
		AssignedRole: contracts.LeaseRoleFollower,
		Effect:       nil,
		Snapshot:     r.toSnapshotLocked(rec),
	}, nil
}

// DisconnectClient detaches a follower or leader client, failing over to the next follower or closing the page.
func (r *PageRegistry) DisconnectClient(pageID, clientID string, reason contracts.PageTransitionReason, notifyPerson bool) DisconnectResult {
	r.mu.Lock()
	defer r.mu.Unlock()

	if reason == "" {
		reason = contracts.PageTransitionTabClose
	}

	rec, ok := r.pages[pageID]
	if !ok {
		return DisconnectResult{Effect: nil, Snapshot: nil}
	}

	if slices.Contains(rec.followerClientIDs, clientID) {
		rec.followerClientIDs = slices.DeleteFunc(rec.followerClientIDs, func(id string) bool {
			return id == clientID
		})
		snap := r.toSnapshotLocked(rec)
		return DisconnectResult{Effect: nil, Snapshot: &snap}
	}

	if rec.leaderClientID == nil || *rec.leaderClientID != clientID {
		snap := r.toSnapshotLocked(rec)
		return DisconnectResult{Effect: nil, Snapshot: &snap}
	}

	if rec.state == contracts.PageStateHeadless {
		rec.state = contracts.PageStateClosed
		rec.leaderClientID = nil
		rec.updatedAt = r.now()
		effReason := reason
		if effReason == contracts.PageTransitionTabClose {
			effReason = contracts.PageTransitionIdleEvict
		}
		snap := r.toSnapshotLocked(rec)
		return DisconnectResult{
			Effect: &contracts.PageTransitionEffect{
				From:   contracts.PageStateHeadless,
				To:     contracts.PageStateClosed,
				Reason: effReason,
			},
			Snapshot: &snap,
		}
	}

	if rec.state == contracts.PageStateBrowser {
		if len(rec.followerClientIDs) > 0 {
			nextLeader := rec.followerClientIDs[0]
			rec.followerClientIDs = rec.followerClientIDs[1:]
			idCopy := nextLeader
			rec.leaderClientID = &idCopy
			rec.updatedAt = r.now()
			snap := r.toSnapshotLocked(rec)
			return DisconnectResult{
				Effect: &contracts.PageTransitionEffect{
					From:            contracts.PageStateBrowser,
					To:              contracts.PageStateBrowser,
					Reason:          contracts.PageTransitionTabClose,
					PromoteClientID: nextLeader,
				},
				Snapshot: &snap,
			}
		}

		rec.state = contracts.PageStateClosed
		rec.leaderClientID = nil
		rec.updatedAt = r.now()

		effect := &contracts.PageTransitionEffect{
			From:   contracts.PageStateBrowser,
			To:     contracts.PageStateClosed,
			Reason: reason,
		}
		if notifyPerson && reason == contracts.PageTransitionTabClose {
			r.pushNoticeLocked(pageID, rec.skill, contracts.PageNoticeClosedByPerson)
			effect.Notice = contracts.PageNoticeClosedByPerson
		}

		snap := r.toSnapshotLocked(rec)
		return DisconnectResult{
			Effect:   effect,
			Snapshot: &snap,
		}
	}

	snap := r.toSnapshotLocked(rec)
	return DisconnectResult{Effect: nil, Snapshot: &snap}
}

// ClosePage transitions an active page directly to CLOSED and clears all leases.
func (r *PageRegistry) ClosePage(pageID string, reason contracts.PageTransitionReason) DisconnectResult {
	r.mu.Lock()
	defer r.mu.Unlock()

	if reason == "" {
		reason = contracts.PageTransitionClose
	}

	rec, ok := r.pages[pageID]
	if !ok {
		return DisconnectResult{Effect: nil, Snapshot: nil}
	}

	if rec.state == contracts.PageStateClosed {
		snap := r.toSnapshotLocked(rec)
		return DisconnectResult{Effect: nil, Snapshot: &snap}
	}

	from := rec.state
	rec.state = contracts.PageStateClosed
	rec.leaderClientID = nil
	rec.followerClientIDs = make([]string, 0)
	rec.updatedAt = r.now()

	effect := &contracts.PageTransitionEffect{
		From:         from,
		To:           contracts.PageStateClosed,
		Reason:       reason,
		StopHeadless: from == contracts.PageStateHeadless,
	}
	snap := r.toSnapshotLocked(rec)
	return DisconnectResult{
		Effect:   effect,
		Snapshot: &snap,
	}
}

// NoteReload updates updatedAt and pushes a "reloaded" notice for pageID.
func (r *PageRegistry) NoteReload(pageID string) (contracts.PageSnapshot, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.pages[pageID]
	if !ok {
		return contracts.PageSnapshot{}, false
	}
	rec.updatedAt = r.now()
	r.pushNoticeLocked(pageID, rec.skill, contracts.PageNoticeReloaded)
	return r.toSnapshotLocked(rec), true
}

// Remove deletes a page record from the registry.
func (r *PageRegistry) Remove(pageID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	if _, ok := r.pages[pageID]; !ok {
		return false
	}
	delete(r.pages, pageID)
	return true
}

// PeekNotices returns a copy of all currently queued notices without draining them.
func (r *PageRegistry) PeekNotices() []contracts.PageNotice {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]contracts.PageNotice, len(r.notices))
	copy(out, r.notices)
	return out
}

// DrainNotices returns and clears all queued notices.
func (r *PageRegistry) DrainNotices() []contracts.PageNotice {
	r.mu.Lock()
	defer r.mu.Unlock()

	if len(r.notices) == 0 {
		return []contracts.PageNotice{}
	}
	out := r.notices
	r.notices = make([]contracts.PageNotice, 0)
	return out
}
