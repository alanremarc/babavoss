// Page-first runtime states, transitions, leases, and human-first page notices.
package contracts

// PageState is the lifecycle state of a registered page.
type PageState string

const (
	PageStateClosed   PageState = "CLOSED"
	PageStateHeadless PageState = "HEADLESS"
	PageStateBrowser  PageState = "BROWSER"
)

// PageRuntimeKind is the lowercase runtime kind reported in APIs.
type PageRuntimeKind string

const (
	PageRuntimeClosed   PageRuntimeKind = "closed"
	PageRuntimeHeadless PageRuntimeKind = "headless"
	PageRuntimeBrowser  PageRuntimeKind = "browser"
)

// LeaseRole identifies whether a connected page client is the leader or a follower.
type LeaseRole string

const (
	LeaseRoleLeader   LeaseRole = "leader"
	LeaseRoleFollower LeaseRole = "follower"
)

// PageTransitionReason records why a page changed state or leadership.
type PageTransitionReason string

const (
	PageTransitionOpenHeadless   PageTransitionReason = "open_headless"
	PageTransitionOpenBrowser    PageTransitionReason = "open_browser"
	PageTransitionPromoteBrowser PageTransitionReason = "promote_browser"
	PageTransitionTabSteal       PageTransitionReason = "tab_steal"
	PageTransitionTabClose       PageTransitionReason = "tab_close"
	PageTransitionClose          PageTransitionReason = "close"
	PageTransitionReload         PageTransitionReason = "reload"
	PageTransitionIdleEvict      PageTransitionReason = "idle_evict"
	PageTransitionShutdown       PageTransitionReason = "shutdown"
)

// PageNoticeKind categorizes human-first lifecycle notices delivered to agents.
type PageNoticeKind string

const (
	PageNoticeOpenedByPerson PageNoticeKind = "opened_by_person"
	PageNoticeClosedByPerson PageNoticeKind = "closed_by_person"
	PageNoticeReloaded       PageNoticeKind = "reloaded"
)

// PageNotice is a queued human-first lifecycle notification.
type PageNotice struct {
	Kind   PageNoticeKind `json:"kind"`
	PageID string         `json:"pageId"`
	Skill  string         `json:"skill"`
	At     string         `json:"at"`
}

// PageTransitionEffect describes side effects required by a PageRegistry transition.
type PageTransitionEffect struct {
	From            PageState            `json:"from"`
	To              PageState            `json:"to"`
	Reason          PageTransitionReason `json:"reason"`
	DrainHeadless   bool                 `json:"drainHeadless,omitempty"`
	StopHeadless    bool                 `json:"stopHeadless,omitempty"`
	DemoteClientID  string               `json:"demoteClientId,omitempty"`
	PromoteClientID string               `json:"promoteClientId,omitempty"`
	Notice          PageNoticeKind       `json:"notice,omitempty"`
}

// PageSnapshot is an immutable snapshot of a page's runtime state and leadership.
type PageSnapshot struct {
	PageID            string          `json:"pageId"`
	Skill             string          `json:"skill"`
	ProjectDir        string          `json:"projectDir"`
	State             PageState       `json:"state"`
	Runtime           PageRuntimeKind `json:"runtime"`
	LeaderClientID    *string         `json:"leaderClientId"`
	FollowerClientIDs []string        `json:"followerClientIds"`
	Gen               int             `json:"gen"`
	Route             string          `json:"route"`
	CreatedAt         string          `json:"createdAt"`
	UpdatedAt         string          `json:"updatedAt"`
}
