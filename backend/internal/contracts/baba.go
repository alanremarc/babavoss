// Baba-first runtime states, transitions, leases, and human-first baba notices.
package contracts

// BabaState is the lifecycle state of a registered baba.
type BabaState string

const (
	BabaStateClosed   BabaState = "CLOSED"
	BabaStateHeadless BabaState = "HEADLESS"
	BabaStateBrowser  BabaState = "BROWSER"
)

// BabaRuntimeKind is the lowercase runtime kind reported in APIs.
type BabaRuntimeKind string

const (
	BabaRuntimeClosed   BabaRuntimeKind = "closed"
	BabaRuntimeHeadless BabaRuntimeKind = "headless"
	BabaRuntimeBrowser  BabaRuntimeKind = "browser"
)

// LeaseRole identifies whether a connected baba client is the leader or a follower.
type LeaseRole string

const (
	LeaseRoleLeader   LeaseRole = "leader"
	LeaseRoleFollower LeaseRole = "follower"
)

// BabaTransitionReason records why a baba changed state or leadership.
type BabaTransitionReason string

const (
	BabaTransitionOpenHeadless   BabaTransitionReason = "open_headless"
	BabaTransitionOpenBrowser    BabaTransitionReason = "open_browser"
	BabaTransitionPromoteBrowser BabaTransitionReason = "promote_browser"
	BabaTransitionTabSteal       BabaTransitionReason = "tab_steal"
	BabaTransitionTabClose       BabaTransitionReason = "tab_close"
	BabaTransitionClose          BabaTransitionReason = "close"
	BabaTransitionReload         BabaTransitionReason = "reload"
	BabaTransitionIdleEvict      BabaTransitionReason = "idle_evict"
	BabaTransitionShutdown       BabaTransitionReason = "shutdown"
)

// BabaNoticeKind categorizes human-first lifecycle notices delivered to agents.
type BabaNoticeKind string

const (
	BabaNoticeOpenedByPerson BabaNoticeKind = "opened_by_person"
	BabaNoticeClosedByPerson BabaNoticeKind = "closed_by_person"
	BabaNoticeReloaded       BabaNoticeKind = "reloaded"
	BabaNoticeAnswered       BabaNoticeKind = "answered"
)

// BabaNotice is a queued human-first notification. Text is set only for "answered": how an operation ended
// after the person answered the host call it was waiting on.
type BabaNotice struct {
	Kind   BabaNoticeKind `json:"kind"`
	BabaID string         `json:"babaId"`
	Skill  string         `json:"skill"`
	At     string         `json:"at"`
	Text   string         `json:"text,omitempty"`
}

// BabaTransitionEffect describes side effects required by a BabaRegistry transition.
type BabaTransitionEffect struct {
	From            BabaState            `json:"from"`
	To              BabaState            `json:"to"`
	Reason          BabaTransitionReason `json:"reason"`
	DrainHeadless   bool                 `json:"drainHeadless,omitempty"`
	StopHeadless    bool                 `json:"stopHeadless,omitempty"`
	DemoteClientID  string               `json:"demoteClientId,omitempty"`
	PromoteClientID string               `json:"promoteClientId,omitempty"`
	Notice          BabaNoticeKind       `json:"notice,omitempty"`
}

// BabaSnapshot is an immutable snapshot of a baba's runtime state and leadership.
type BabaSnapshot struct {
	BabaID            string          `json:"babaId"`
	Skill             string          `json:"skill"`
	HomeDir           string          `json:"homeDir"`
	State             BabaState       `json:"state"`
	Runtime           BabaRuntimeKind `json:"runtime"`
	LeaderClientID    *string         `json:"leaderClientId"`
	FollowerClientIDs []string        `json:"followerClientIds"`
	Gen               int             `json:"gen"`
	Route             string          `json:"route"`
	CreatedAt         string          `json:"createdAt"`
	UpdatedAt         string          `json:"updatedAt"`
}
