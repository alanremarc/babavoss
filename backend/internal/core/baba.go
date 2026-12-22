// Pure thread-safe BabaRegistry state machine (keyed by babaId), headless-to-browser promotion, and notice queue.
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
	babaID            string
	skill             string
	homeDir           string
	state             contracts.BabaState
	leaderClientID    *string
	followerClientIDs []string
	gen               int
	route             string
	createdAt         string
	updatedAt         string
}

// WakeHeadlessResult is returned by BabaRegistry.WakeHeadless.
type WakeHeadlessResult struct {
	Effect   *contracts.BabaTransitionEffect
	Snapshot contracts.BabaSnapshot
}

// BrowserConnectResult is returned by BabaRegistry.ConnectBrowser.
type BrowserConnectResult struct {
	AssignedRole contracts.LeaseRole
	Effect       *contracts.BabaTransitionEffect
	Snapshot     contracts.BabaSnapshot
}

// DisconnectResult is returned by BabaRegistry.DisconnectClient and CloseBaba.
type DisconnectResult struct {
	Effect   *contracts.BabaTransitionEffect
	Snapshot *contracts.BabaSnapshot
}

// BabaRegistry manages baba lifecycle states, leases, and human-first notices.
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
	var leader *string
	if rec.leaderClientID != nil {
		v := *rec.leaderClientID
		leader = &v
	}
	followers := make([]string, len(rec.followerClientIDs))
	copy(followers, rec.followerClientIDs)

	return contracts.BabaSnapshot{
		BabaID:            rec.babaID,
		Skill:             rec.skill,
		HomeDir:           rec.homeDir,
		State:             rec.state,
		Runtime:           babaStateToRuntime(rec.state),
		LeaderClientID:    leader,
		FollowerClientIDs: followers,
		Gen:               rec.gen,
		Route:             rec.route,
		CreatedAt:         rec.createdAt,
		UpdatedAt:         rec.updatedAt,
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

// Register creates or updates a baba record in CLOSED state with initialGen.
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
		babaID:            babaID,
		skill:             skill,
		homeDir:           homeDir,
		state:             contracts.BabaStateClosed,
		leaderClientID:    nil,
		followerClientIDs: make([]string, 0),
		gen:               initialGen,
		route:             "/",
		createdAt:         ts,
		updatedAt:         ts,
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
		if includeClosed || rec.state != contracts.BabaStateClosed {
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

// WakeHeadless transitions a CLOSED baba to HEADLESS with clientID as leader.
func (r *BabaRegistry) WakeHeadless(babaID, clientID string) (WakeHeadlessResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return WakeHeadlessResult{}, fmt.Errorf("unknown babaId: %s", babaID)
	}

	if rec.state != contracts.BabaStateClosed {
		return WakeHeadlessResult{
			Effect:   nil,
			Snapshot: r.toSnapshotLocked(rec),
		}, nil
	}

	from := rec.state
	idCopy := clientID
	rec.state = contracts.BabaStateHeadless
	rec.leaderClientID = &idCopy
	rec.followerClientIDs = make([]string, 0)
	rec.updatedAt = r.now()

	effect := &contracts.BabaTransitionEffect{
		From:            from,
		To:              contracts.BabaStateHeadless,
		Reason:          contracts.BabaTransitionOpenHeadless,
		PromoteClientID: clientID,
	}

	return WakeHeadlessResult{
		Effect:   effect,
		Snapshot: r.toSnapshotLocked(rec),
	}, nil
}

// ConnectBrowser attaches a browser client, promoting CLOSED/HEADLESS babas, handling steal or follower assignment.
func (r *BabaRegistry) ConnectBrowser(babaID, clientID string, steal, notifyPerson bool) (BrowserConnectResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.babas[babaID]
	if !ok {
		return BrowserConnectResult{}, fmt.Errorf("unknown babaId: %s", babaID)
	}

	if rec.state == contracts.BabaStateClosed {
		idCopy := clientID
		rec.state = contracts.BabaStateBrowser
		rec.leaderClientID = &idCopy
		rec.followerClientIDs = make([]string, 0)
		rec.updatedAt = r.now()

		effect := &contracts.BabaTransitionEffect{
			From:            contracts.BabaStateClosed,
			To:              contracts.BabaStateBrowser,
			Reason:          contracts.BabaTransitionOpenBrowser,
			PromoteClientID: clientID,
		}
		if notifyPerson {
			r.pushNoticeLocked(babaID, rec.skill, contracts.BabaNoticeOpenedByPerson)
			effect.Notice = contracts.BabaNoticeOpenedByPerson
		}

		return BrowserConnectResult{
			AssignedRole: contracts.LeaseRoleLeader,
			Effect:       effect,
			Snapshot:     r.toSnapshotLocked(rec),
		}, nil
	}

	if rec.state == contracts.BabaStateHeadless {
		var priorHeadless string
		if rec.leaderClientID != nil {
			priorHeadless = *rec.leaderClientID
		}
		idCopy := clientID
		rec.state = contracts.BabaStateBrowser
		rec.leaderClientID = &idCopy
		rec.followerClientIDs = make([]string, 0)
		rec.updatedAt = r.now()

		effect := &contracts.BabaTransitionEffect{
			From:            contracts.BabaStateHeadless,
			To:              contracts.BabaStateBrowser,
			Reason:          contracts.BabaTransitionPromoteBrowser,
			DrainHeadless:   true,
			StopHeadless:    true,
			DemoteClientID:  priorHeadless,
			PromoteClientID: clientID,
		}
		if notifyPerson {
			r.pushNoticeLocked(babaID, rec.skill, contracts.BabaNoticeOpenedByPerson)
			effect.Notice = contracts.BabaNoticeOpenedByPerson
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
			Effect: &contracts.BabaTransitionEffect{
				From:            contracts.BabaStateBrowser,
				To:              contracts.BabaStateBrowser,
				Reason:          contracts.BabaTransitionTabSteal,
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

// DisconnectClient detaches a follower or leader client, failing over to the next follower or closing the baba.
func (r *BabaRegistry) DisconnectClient(babaID, clientID string, reason contracts.BabaTransitionReason, notifyPerson bool) DisconnectResult {
	r.mu.Lock()
	defer r.mu.Unlock()

	if reason == "" {
		reason = contracts.BabaTransitionTabClose
	}

	rec, ok := r.babas[babaID]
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

	if rec.state == contracts.BabaStateHeadless {
		rec.state = contracts.BabaStateClosed
		rec.leaderClientID = nil
		rec.updatedAt = r.now()
		effReason := reason
		if effReason == contracts.BabaTransitionTabClose {
			effReason = contracts.BabaTransitionIdleEvict
		}
		snap := r.toSnapshotLocked(rec)
		return DisconnectResult{
			Effect: &contracts.BabaTransitionEffect{
				From:   contracts.BabaStateHeadless,
				To:     contracts.BabaStateClosed,
				Reason: effReason,
			},
			Snapshot: &snap,
		}
	}

	if rec.state == contracts.BabaStateBrowser {
		if len(rec.followerClientIDs) > 0 {
			nextLeader := rec.followerClientIDs[0]
			rec.followerClientIDs = rec.followerClientIDs[1:]
			idCopy := nextLeader
			rec.leaderClientID = &idCopy
			rec.updatedAt = r.now()
			snap := r.toSnapshotLocked(rec)
			return DisconnectResult{
				Effect: &contracts.BabaTransitionEffect{
					From:            contracts.BabaStateBrowser,
					To:              contracts.BabaStateBrowser,
					Reason:          contracts.BabaTransitionTabClose,
					PromoteClientID: nextLeader,
				},
				Snapshot: &snap,
			}
		}

		rec.state = contracts.BabaStateClosed
		rec.leaderClientID = nil
		rec.updatedAt = r.now()

		effect := &contracts.BabaTransitionEffect{
			From:   contracts.BabaStateBrowser,
			To:     contracts.BabaStateClosed,
			Reason: reason,
		}
		if notifyPerson && reason == contracts.BabaTransitionTabClose {
			r.pushNoticeLocked(babaID, rec.skill, contracts.BabaNoticeClosedByPerson)
			effect.Notice = contracts.BabaNoticeClosedByPerson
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

// CloseBaba transitions an active baba directly to CLOSED and clears all leases.
func (r *BabaRegistry) CloseBaba(babaID string, reason contracts.BabaTransitionReason) DisconnectResult {
	r.mu.Lock()
	defer r.mu.Unlock()

	if reason == "" {
		reason = contracts.BabaTransitionClose
	}

	rec, ok := r.babas[babaID]
	if !ok {
		return DisconnectResult{Effect: nil, Snapshot: nil}
	}

	if rec.state == contracts.BabaStateClosed {
		snap := r.toSnapshotLocked(rec)
		return DisconnectResult{Effect: nil, Snapshot: &snap}
	}

	from := rec.state
	rec.state = contracts.BabaStateClosed
	rec.leaderClientID = nil
	rec.followerClientIDs = make([]string, 0)
	rec.updatedAt = r.now()

	effect := &contracts.BabaTransitionEffect{
		From:         from,
		To:           contracts.BabaStateClosed,
		Reason:       reason,
		StopHeadless: from == contracts.BabaStateHeadless,
	}
	snap := r.toSnapshotLocked(rec)
	return DisconnectResult{
		Effect:   effect,
		Snapshot: &snap,
	}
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
