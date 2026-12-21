// Task-first runtime states, transitions, leases, and human-first task notices.
package contracts

// TaskState is the lifecycle state of a registered task.
type TaskState string

const (
	TaskStateClosed   TaskState = "CLOSED"
	TaskStateHeadless TaskState = "HEADLESS"
	TaskStateBrowser  TaskState = "BROWSER"
)

// TaskRuntimeKind is the lowercase runtime kind reported in APIs.
type TaskRuntimeKind string

const (
	TaskRuntimeClosed   TaskRuntimeKind = "closed"
	TaskRuntimeHeadless TaskRuntimeKind = "headless"
	TaskRuntimeBrowser  TaskRuntimeKind = "browser"
)

// LeaseRole identifies whether a connected task client is the leader or a follower.
type LeaseRole string

const (
	LeaseRoleLeader   LeaseRole = "leader"
	LeaseRoleFollower LeaseRole = "follower"
)

// TaskTransitionReason records why a task changed state or leadership.
type TaskTransitionReason string

const (
	TaskTransitionOpenHeadless   TaskTransitionReason = "open_headless"
	TaskTransitionOpenBrowser    TaskTransitionReason = "open_browser"
	TaskTransitionPromoteBrowser TaskTransitionReason = "promote_browser"
	TaskTransitionTabSteal       TaskTransitionReason = "tab_steal"
	TaskTransitionTabClose       TaskTransitionReason = "tab_close"
	TaskTransitionClose          TaskTransitionReason = "close"
	TaskTransitionReload         TaskTransitionReason = "reload"
	TaskTransitionIdleEvict      TaskTransitionReason = "idle_evict"
	TaskTransitionShutdown       TaskTransitionReason = "shutdown"
)

// TaskNoticeKind categorizes human-first lifecycle notices delivered to agents.
type TaskNoticeKind string

const (
	TaskNoticeOpenedByPerson TaskNoticeKind = "opened_by_person"
	TaskNoticeClosedByPerson TaskNoticeKind = "closed_by_person"
	TaskNoticeReloaded       TaskNoticeKind = "reloaded"
	TaskNoticeAnswered       TaskNoticeKind = "answered"
)

// TaskNotice is a queued human-first notification. Text is set only for "answered": how an operation ended
// after the person answered the host call it was waiting on.
type TaskNotice struct {
	Kind   TaskNoticeKind `json:"kind"`
	TaskID string         `json:"taskId"`
	Skill  string         `json:"skill"`
	At     string         `json:"at"`
	Text   string         `json:"text,omitempty"`
}

// TaskTransitionEffect describes side effects required by a TaskRegistry transition.
type TaskTransitionEffect struct {
	From            TaskState            `json:"from"`
	To              TaskState            `json:"to"`
	Reason          TaskTransitionReason `json:"reason"`
	DrainHeadless   bool                 `json:"drainHeadless,omitempty"`
	StopHeadless    bool                 `json:"stopHeadless,omitempty"`
	DemoteClientID  string               `json:"demoteClientId,omitempty"`
	PromoteClientID string               `json:"promoteClientId,omitempty"`
	Notice          TaskNoticeKind       `json:"notice,omitempty"`
}

// TaskSnapshot is an immutable snapshot of a task's runtime state and leadership.
type TaskSnapshot struct {
	TaskID            string          `json:"taskId"`
	Skill             string          `json:"skill"`
	ProjectDir        string          `json:"projectDir"`
	State             TaskState       `json:"state"`
	Runtime           TaskRuntimeKind `json:"runtime"`
	LeaderClientID    *string         `json:"leaderClientId"`
	FollowerClientIDs []string        `json:"followerClientIds"`
	Gen               int             `json:"gen"`
	Route             string          `json:"route"`
	CreatedAt         string          `json:"createdAt"`
	UpdatedAt         string          `json:"updatedAt"`
}
