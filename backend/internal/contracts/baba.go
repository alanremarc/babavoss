// The status of a baba, why it changes, and the notices an agent gets about what a person did.
package contracts

// BabaStatus says whether a baba runs, and whether anyone sees it.
type BabaStatus string

const (
	BabaAsleep BabaStatus = "asleep" // only its folder exists
	BabaAwake  BabaStatus = "awake"  // the voss runs it, and no tab shows it
	BabaShown  BabaStatus = "shown"  // the voss runs it, and at least one tab shows it
)

// BabaTransitionReason records why a baba's status changed.
type BabaTransitionReason string

const (
	BabaTransitionWoke     BabaTransitionReason = "woke"   // it runs again, on no screen
	BabaTransitionShown    BabaTransitionReason = "shown"  // a first screen shows it
	BabaTransitionLeft     BabaTransitionReason = "left"   // its last screen left
	BabaTransitionUnused   BabaTransitionReason = "unused" // it fell asleep after sitting unused on no screen
	BabaTransitionClose    BabaTransitionReason = "close"
	BabaTransitionReload   BabaTransitionReason = "reload"
	BabaTransitionStopped  BabaTransitionReason = "stopped" // its firmware ended by itself
	BabaTransitionShutdown BabaTransitionReason = "shutdown"
	BabaTransitionReset    BabaTransitionReason = "reset"
	BabaTransitionUndo     BabaTransitionReason = "undo"   // a snapshot was put back
	BabaTransitionFork     BabaTransitionReason = "fork"   // it starts here, as a fork of another baba
	BabaTransitionForked   BabaTransitionReason = "forked" // another baba started as a fork of it
)

// BabaNoticeKind categorizes human-first lifecycle notices delivered to agents.
type BabaNoticeKind string

const (
	BabaNoticeOpenedByPerson BabaNoticeKind = "opened_by_person"
	BabaNoticeClosedByPerson BabaNoticeKind = "closed_by_person"
	BabaNoticeReloaded       BabaNoticeKind = "reloaded"
	BabaNoticeAnswered       BabaNoticeKind = "answered"
)

// BabaNotice is a queued human-first notification. Text is set only for "answered": how an action or a view ended
// after the person answered the host call it was waiting on.
type BabaNotice struct {
	Kind   BabaNoticeKind `json:"kind"`
	BabaID string         `json:"babaId"`
	Tool   string         `json:"tool"`
	At     string         `json:"at"`
	Text   string         `json:"text,omitempty"`
}

// BabaTransitionEffect is one change of a baba's status, for the audit log.
type BabaTransitionEffect struct {
	From   BabaStatus           `json:"from"`
	To     BabaStatus           `json:"to"`
	Reason BabaTransitionReason `json:"reason"`
	Notice BabaNoticeKind       `json:"notice,omitempty"`
}

// BabaInfo is what the registry knows of one baba at one moment.
type BabaInfo struct {
	BabaID string     `json:"babaId"`
	Tool   string     `json:"tool"`
	Folder string     `json:"folder"`
	Status BabaStatus `json:"status"`
	// VMID names the VM that runs the baba, or is nil while it sleeps.
	VMID *string `json:"vmId"`
	// ScreenIDs names the browser tabs that show it.
	ScreenIDs []string `json:"screenIds"`
	Gen       int      `json:"gen"`
	Route     string   `json:"route"`
	CreatedAt string   `json:"createdAt"`
	UpdatedAt string   `json:"updatedAt"`
}
