// Pure thread-safe TaskRegistry state machine (keyed by taskId), headless-to-browser promotion, and notice queue.
package core

import (
	"fmt"
	"slices"
	"sort"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type taskRecord struct {
	taskID            string
	skill             string
	projectDir        string
	state             contracts.TaskState
	leaderClientID    *string
	followerClientIDs []string
	gen               int
	route             string
	createdAt         string
	updatedAt         string
}

// WakeHeadlessResult is returned by TaskRegistry.WakeHeadless.
type WakeHeadlessResult struct {
	Effect   *contracts.TaskTransitionEffect
	Snapshot contracts.TaskSnapshot
}

// BrowserConnectResult is returned by TaskRegistry.ConnectBrowser.
type BrowserConnectResult struct {
	AssignedRole contracts.LeaseRole
	Effect       *contracts.TaskTransitionEffect
	Snapshot     contracts.TaskSnapshot
}

// DisconnectResult is returned by TaskRegistry.DisconnectClient and CloseTask.
type DisconnectResult struct {
	Effect   *contracts.TaskTransitionEffect
	Snapshot *contracts.TaskSnapshot
}

// TaskRegistry manages task lifecycle states, leases, and human-first notices.
type TaskRegistry struct {
	mu      sync.RWMutex
	tasks   map[string]*taskRecord
	notices []contracts.TaskNotice
	now     func() string
}

// NewTaskRegistry creates a new TaskRegistry with an optional clock function.
func NewTaskRegistry(now func() string) *TaskRegistry {
	if now == nil {
		now = func() string {
			return time.Now().UTC().Format(time.RFC3339Nano)
		}
	}
	return &TaskRegistry{
		tasks:   make(map[string]*taskRecord),
		notices: make([]contracts.TaskNotice, 0),
		now:     now,
	}
}

func taskStateToRuntime(state contracts.TaskState) contracts.TaskRuntimeKind {
	switch state {
	case contracts.TaskStateBrowser:
		return contracts.TaskRuntimeBrowser
	case contracts.TaskStateHeadless:
		return contracts.TaskRuntimeHeadless
	default:
		return contracts.TaskRuntimeClosed
	}
}

func (r *TaskRegistry) toSnapshotLocked(rec *taskRecord) contracts.TaskSnapshot {
	var leader *string
	if rec.leaderClientID != nil {
		v := *rec.leaderClientID
		leader = &v
	}
	followers := make([]string, len(rec.followerClientIDs))
	copy(followers, rec.followerClientIDs)

	return contracts.TaskSnapshot{
		TaskID:            rec.taskID,
		Skill:             rec.skill,
		ProjectDir:        rec.projectDir,
		State:             rec.state,
		Runtime:           taskStateToRuntime(rec.state),
		LeaderClientID:    leader,
		FollowerClientIDs: followers,
		Gen:               rec.gen,
		Route:             rec.route,
		CreatedAt:         rec.createdAt,
		UpdatedAt:         rec.updatedAt,
	}
}

func (r *TaskRegistry) pushNoticeLocked(taskID, skill string, kind contracts.TaskNoticeKind) {
	r.notices = append(r.notices, contracts.TaskNotice{
		Kind:   kind,
		TaskID: taskID,
		Skill:  skill,
		At:     r.now(),
	})
}

// Register creates or updates a task record in CLOSED state with initialGen.
func (r *TaskRegistry) Register(taskID, skill, projectDir string, initialGen int) contracts.TaskSnapshot {
	r.mu.Lock()
	defer r.mu.Unlock()

	if existing, ok := r.tasks[taskID]; ok {
		if projectDir != "" {
			existing.projectDir = projectDir
		}
		return r.toSnapshotLocked(existing)
	}

	ts := r.now()
	created := &taskRecord{
		taskID:            taskID,
		skill:             skill,
		projectDir:        projectDir,
		state:             contracts.TaskStateClosed,
		leaderClientID:    nil,
		followerClientIDs: make([]string, 0),
		gen:               initialGen,
		route:             "/",
		createdAt:         ts,
		updatedAt:         ts,
	}
	r.tasks[taskID] = created
	return r.toSnapshotLocked(created)
}

// Get returns a snapshot of taskID if registered.
func (r *TaskRegistry) Get(taskID string) (contracts.TaskSnapshot, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()

	rec, ok := r.tasks[taskID]
	if !ok {
		return contracts.TaskSnapshot{}, false
	}
	return r.toSnapshotLocked(rec), true
}

// List returns registered tasks sorted by updatedAt descending, then taskId ascending.
func (r *TaskRegistry) List(includeClosed bool) []contracts.TaskSnapshot {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]contracts.TaskSnapshot, 0, len(r.tasks))
	for _, rec := range r.tasks {
		if includeClosed || rec.state != contracts.TaskStateClosed {
			out = append(out, r.toSnapshotLocked(rec))
		}
	}

	sort.Slice(out, func(i, j int) bool {
		if out[i].UpdatedAt != out[j].UpdatedAt {
			return out[i].UpdatedAt > out[j].UpdatedAt
		}
		return out[i].TaskID < out[j].TaskID
	})

	return out
}

// FindBySkill returns tasks matching skill sorted identically to List.
func (r *TaskRegistry) FindBySkill(skill string, includeClosed bool) []contracts.TaskSnapshot {
	all := r.List(includeClosed)
	out := make([]contracts.TaskSnapshot, 0)
	for _, p := range all {
		if p.Skill == skill {
			out = append(out, p)
		}
	}
	return out
}

// SetGen updates the generation counter of an existing task.
func (r *TaskRegistry) SetGen(taskID string, gen int) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if rec, ok := r.tasks[taskID]; ok {
		rec.gen = gen
		rec.updatedAt = r.now()
	}
}

// AdvanceGen increments and returns the generation counter of an existing task.
func (r *TaskRegistry) AdvanceGen(taskID string) (int, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.tasks[taskID]
	if !ok {
		return 0, fmt.Errorf("unknown taskId: %s", taskID)
	}
	rec.gen++
	rec.updatedAt = r.now()
	return rec.gen, nil
}

// SetRoute updates the active route of an existing task.
func (r *TaskRegistry) SetRoute(taskID, route string) {
	r.mu.Lock()
	defer r.mu.Unlock()

	if rec, ok := r.tasks[taskID]; ok {
		rec.route = route
		rec.updatedAt = r.now()
	}
}

// WakeHeadless transitions a CLOSED task to HEADLESS with clientID as leader.
func (r *TaskRegistry) WakeHeadless(taskID, clientID string) (WakeHeadlessResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.tasks[taskID]
	if !ok {
		return WakeHeadlessResult{}, fmt.Errorf("unknown taskId: %s", taskID)
	}

	if rec.state != contracts.TaskStateClosed {
		return WakeHeadlessResult{
			Effect:   nil,
			Snapshot: r.toSnapshotLocked(rec),
		}, nil
	}

	from := rec.state
	idCopy := clientID
	rec.state = contracts.TaskStateHeadless
	rec.leaderClientID = &idCopy
	rec.followerClientIDs = make([]string, 0)
	rec.updatedAt = r.now()

	effect := &contracts.TaskTransitionEffect{
		From:            from,
		To:              contracts.TaskStateHeadless,
		Reason:          contracts.TaskTransitionOpenHeadless,
		PromoteClientID: clientID,
	}

	return WakeHeadlessResult{
		Effect:   effect,
		Snapshot: r.toSnapshotLocked(rec),
	}, nil
}

// ConnectBrowser attaches a browser client, promoting CLOSED/HEADLESS tasks, handling steal or follower assignment.
func (r *TaskRegistry) ConnectBrowser(taskID, clientID string, steal, notifyPerson bool) (BrowserConnectResult, error) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.tasks[taskID]
	if !ok {
		return BrowserConnectResult{}, fmt.Errorf("unknown taskId: %s", taskID)
	}

	if rec.state == contracts.TaskStateClosed {
		idCopy := clientID
		rec.state = contracts.TaskStateBrowser
		rec.leaderClientID = &idCopy
		rec.followerClientIDs = make([]string, 0)
		rec.updatedAt = r.now()

		effect := &contracts.TaskTransitionEffect{
			From:            contracts.TaskStateClosed,
			To:              contracts.TaskStateBrowser,
			Reason:          contracts.TaskTransitionOpenBrowser,
			PromoteClientID: clientID,
		}
		if notifyPerson {
			r.pushNoticeLocked(taskID, rec.skill, contracts.TaskNoticeOpenedByPerson)
			effect.Notice = contracts.TaskNoticeOpenedByPerson
		}

		return BrowserConnectResult{
			AssignedRole: contracts.LeaseRoleLeader,
			Effect:       effect,
			Snapshot:     r.toSnapshotLocked(rec),
		}, nil
	}

	if rec.state == contracts.TaskStateHeadless {
		var priorHeadless string
		if rec.leaderClientID != nil {
			priorHeadless = *rec.leaderClientID
		}
		idCopy := clientID
		rec.state = contracts.TaskStateBrowser
		rec.leaderClientID = &idCopy
		rec.followerClientIDs = make([]string, 0)
		rec.updatedAt = r.now()

		effect := &contracts.TaskTransitionEffect{
			From:            contracts.TaskStateHeadless,
			To:              contracts.TaskStateBrowser,
			Reason:          contracts.TaskTransitionPromoteBrowser,
			DrainHeadless:   true,
			StopHeadless:    true,
			DemoteClientID:  priorHeadless,
			PromoteClientID: clientID,
		}
		if notifyPerson {
			r.pushNoticeLocked(taskID, rec.skill, contracts.TaskNoticeOpenedByPerson)
			effect.Notice = contracts.TaskNoticeOpenedByPerson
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
			Effect: &contracts.TaskTransitionEffect{
				From:            contracts.TaskStateBrowser,
				To:              contracts.TaskStateBrowser,
				Reason:          contracts.TaskTransitionTabSteal,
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

// DisconnectClient detaches a follower or leader client, failing over to the next follower or closing the task.
func (r *TaskRegistry) DisconnectClient(taskID, clientID string, reason contracts.TaskTransitionReason, notifyPerson bool) DisconnectResult {
	r.mu.Lock()
	defer r.mu.Unlock()

	if reason == "" {
		reason = contracts.TaskTransitionTabClose
	}

	rec, ok := r.tasks[taskID]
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

	if rec.state == contracts.TaskStateHeadless {
		rec.state = contracts.TaskStateClosed
		rec.leaderClientID = nil
		rec.updatedAt = r.now()
		effReason := reason
		if effReason == contracts.TaskTransitionTabClose {
			effReason = contracts.TaskTransitionIdleEvict
		}
		snap := r.toSnapshotLocked(rec)
		return DisconnectResult{
			Effect: &contracts.TaskTransitionEffect{
				From:   contracts.TaskStateHeadless,
				To:     contracts.TaskStateClosed,
				Reason: effReason,
			},
			Snapshot: &snap,
		}
	}

	if rec.state == contracts.TaskStateBrowser {
		if len(rec.followerClientIDs) > 0 {
			nextLeader := rec.followerClientIDs[0]
			rec.followerClientIDs = rec.followerClientIDs[1:]
			idCopy := nextLeader
			rec.leaderClientID = &idCopy
			rec.updatedAt = r.now()
			snap := r.toSnapshotLocked(rec)
			return DisconnectResult{
				Effect: &contracts.TaskTransitionEffect{
					From:            contracts.TaskStateBrowser,
					To:              contracts.TaskStateBrowser,
					Reason:          contracts.TaskTransitionTabClose,
					PromoteClientID: nextLeader,
				},
				Snapshot: &snap,
			}
		}

		rec.state = contracts.TaskStateClosed
		rec.leaderClientID = nil
		rec.updatedAt = r.now()

		effect := &contracts.TaskTransitionEffect{
			From:   contracts.TaskStateBrowser,
			To:     contracts.TaskStateClosed,
			Reason: reason,
		}
		if notifyPerson && reason == contracts.TaskTransitionTabClose {
			r.pushNoticeLocked(taskID, rec.skill, contracts.TaskNoticeClosedByPerson)
			effect.Notice = contracts.TaskNoticeClosedByPerson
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

// CloseTask transitions an active task directly to CLOSED and clears all leases.
func (r *TaskRegistry) CloseTask(taskID string, reason contracts.TaskTransitionReason) DisconnectResult {
	r.mu.Lock()
	defer r.mu.Unlock()

	if reason == "" {
		reason = contracts.TaskTransitionClose
	}

	rec, ok := r.tasks[taskID]
	if !ok {
		return DisconnectResult{Effect: nil, Snapshot: nil}
	}

	if rec.state == contracts.TaskStateClosed {
		snap := r.toSnapshotLocked(rec)
		return DisconnectResult{Effect: nil, Snapshot: &snap}
	}

	from := rec.state
	rec.state = contracts.TaskStateClosed
	rec.leaderClientID = nil
	rec.followerClientIDs = make([]string, 0)
	rec.updatedAt = r.now()

	effect := &contracts.TaskTransitionEffect{
		From:         from,
		To:           contracts.TaskStateClosed,
		Reason:       reason,
		StopHeadless: from == contracts.TaskStateHeadless,
	}
	snap := r.toSnapshotLocked(rec)
	return DisconnectResult{
		Effect:   effect,
		Snapshot: &snap,
	}
}

// NoteReload updates updatedAt and pushes a "reloaded" notice for taskID.
func (r *TaskRegistry) NoteReload(taskID string) (contracts.TaskSnapshot, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()

	rec, ok := r.tasks[taskID]
	if !ok {
		return contracts.TaskSnapshot{}, false
	}
	rec.updatedAt = r.now()
	r.pushNoticeLocked(taskID, rec.skill, contracts.TaskNoticeReloaded)
	return r.toSnapshotLocked(rec), true
}

// NoteAnswered queues how an operation ended after the person answered the host call it was waiting on.
func (r *TaskRegistry) NoteAnswered(taskID, skill, text string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.pushNoticeLocked(taskID, skill, contracts.TaskNoticeAnswered)
	r.notices[len(r.notices)-1].Text = text
}

// Remove deletes a task record from the registry.
func (r *TaskRegistry) Remove(taskID string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()

	if _, ok := r.tasks[taskID]; !ok {
		return false
	}
	delete(r.tasks, taskID)
	return true
}

// PeekNotices returns a copy of all currently queued notices without draining them.
func (r *TaskRegistry) PeekNotices() []contracts.TaskNotice {
	r.mu.RLock()
	defer r.mu.RUnlock()

	out := make([]contracts.TaskNotice, len(r.notices))
	copy(out, r.notices)
	return out
}

// DrainNotices returns and clears all queued notices.
func (r *TaskRegistry) DrainNotices() []contracts.TaskNotice {
	r.mu.Lock()
	defer r.mu.Unlock()

	if len(r.notices) == 0 {
		return []contracts.TaskNotice{}
	}
	out := r.notices
	r.notices = make([]contracts.TaskNotice, 0)
	return out
}
