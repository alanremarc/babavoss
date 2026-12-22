// States of a baba, why they change, and the notices an agent gets about what a person did.
package contracts

// BabaState says whether a baba runs, and whether anyone sees it. Its program runs in the host either way.
type BabaState string

const (
	BabaStateClosed   BabaState = "CLOSED"   // asleep on disk
	BabaStateHeadless BabaState = "HEADLESS" // awake, on no screen
	BabaStateBrowser  BabaState = "BROWSER"  // awake, shown in at least one browser tab
)

// BabaRuntimeKind is BabaState as APIs report it.
type BabaRuntimeKind string

const (
	BabaRuntimeClosed   BabaRuntimeKind = "closed"
	BabaRuntimeHeadless BabaRuntimeKind = "headless"
	BabaRuntimeBrowser  BabaRuntimeKind = "browser"
)

// LeaseRole is what the host tells the VM it starts for a baba: it runs the baba, or another VM already does.
type LeaseRole string

const (
	LeaseRoleLeader   LeaseRole = "leader"
	LeaseRoleFollower LeaseRole = "follower"
)

// BabaTransitionReason records why a baba changed state.
type BabaTransitionReason string

const (
	BabaTransitionOpenHeadless BabaTransitionReason = "open_headless" // woke, on no screen
	BabaTransitionOpenBrowser  BabaTransitionReason = "open_browser"  // a first screen shows it
	BabaTransitionTabClose     BabaTransitionReason = "tab_close"     // its last screen left
	BabaTransitionClose        BabaTransitionReason = "close"
	BabaTransitionReload       BabaTransitionReason = "reload"
	BabaTransitionIdleEvict    BabaTransitionReason = "idle_evict" // slept after sitting unused on no screen
	BabaTransitionStopped      BabaTransitionReason = "stopped"    // its program ended by itself
	BabaTransitionShutdown     BabaTransitionReason = "shutdown"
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

// BabaTransitionEffect is one change of a baba's state, for the audit log.
type BabaTransitionEffect struct {
	From   BabaState            `json:"from"`
	To     BabaState            `json:"to"`
	Reason BabaTransitionReason `json:"reason"`
	Notice BabaNoticeKind       `json:"notice,omitempty"`
}

// BabaSnapshot is a baba as the registry knows it at one moment.
type BabaSnapshot struct {
	BabaID  string          `json:"babaId"`
	Skill   string          `json:"skill"`
	HomeDir string          `json:"homeDir"`
	State   BabaState       `json:"state"`
	Runtime BabaRuntimeKind `json:"runtime"`
	// RunnerClientID names the VM that runs the baba, or is nil while it sleeps.
	RunnerClientID *string `json:"runnerClientId"`
	// ScreenClientIDs names the browser tabs that show it.
	ScreenClientIDs []string `json:"screenClientIds"`
	Gen             int      `json:"gen"`
	Route           string   `json:"route"`
	CreatedAt       string   `json:"createdAt"`
	UpdatedAt       string   `json:"updatedAt"`
}
