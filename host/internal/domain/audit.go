// What is recorded of sessions: events, and the journal of friction that agents write.
package domain

import "time"

// EventKind says what an event records.
type EventKind string

const (
	EventView EventKind = "view"
	EventAct  EventKind = "act"
	EventCall EventKind = "call"
	EventVM   EventKind = "vm"
)

// Who caused an event.
const (
	ActorAgent  = "agent"
	ActorPerson = "person"
	ActorSystem = "system"
)

// How a host call ended.
const (
	OutcomeOK     = "ok"
	OutcomeFailed = "failed"
	OutcomeOff    = "off" // refused with E_OFF
)

// AuditEvent is one row of the log. Kind decides which fields have a meaning; the others are zero.
type AuditEvent struct {
	ID          int64     `json:"id"`
	TS          time.Time `json:"ts"`
	Kind        EventKind `json:"kind"`
	SessionID   string    `json:"sessionId"`
	SessionName string    `json:"sessionName"`
	Skill       string    `json:"skill"`
	Workdir     string    `json:"workdir,omitempty"`
	Actor       string    `json:"actor"`

	// view and act. An act has the gen before and after it, which are equal when it changed nothing.
	Gen       int    `json:"gen"`
	GenBefore int    `json:"genBefore"`
	GenAfter  int    `json:"genAfter"`
	Route     string `json:"route,omitempty"`
	Action    string `json:"action,omitempty"`
	Status    int    `json:"status,omitempty"` // 200, 409, or 422
	Summary   string `json:"summary,omitempty"`
	Reason    string `json:"reason,omitempty"`

	// call
	CallName   HostCallName `json:"callName,omitempty"`
	Label      string       `json:"label,omitempty"`
	Unnamed    bool         `json:"unnamed,omitempty"` // about.calls does not name this call
	Target     string       `json:"target,omitempty"`
	CauseActor string       `json:"causeActor,omitempty"`
	CauseOp    string       `json:"causeOp,omitempty"`
	Outcome    string       `json:"outcome,omitempty"`

	// vm
	FromStatus SessionStatus `json:"fromStatus,omitempty"`
	ToStatus   SessionStatus `json:"toStatus,omitempty"`
	PRNGSeed   string        `json:"prngSeed,omitempty"`

	ViewBytes int   `json:"viewBytes,omitempty"`
	DiffBytes int   `json:"diffBytes,omitempty"`
	LatencyMS int64 `json:"latencyMs"`
}

// EventFilter picks events. A zero field does not filter. BeforeID asks for events older than that id.
type EventFilter struct {
	SessionID   string
	Skill       string
	Workdir     string
	Kind        EventKind
	Actor       string
	UnnamedOnly bool
	BeforeID    int64
	Limit       int
}

// JournalEntry is one note an agent wrote about a skill. The author writes Text; the daemon adds the rest.
type JournalEntry struct {
	ID           int64     `json:"id"`
	TS           time.Time `json:"ts"`
	Skill        string    `json:"skill"`
	Workdir      string    `json:"workdir,omitempty"`
	SessionID    string    `json:"sessionId,omitempty"`
	Gen          int       `json:"gen"`
	Hash         string    `json:"hash"` // the program the note is about
	AfterEventID int64     `json:"afterEventId"`
	Text         string    `json:"text"`
	Stale        bool      `json:"stale"` // worked out on read: the program has changed since
}

// JournalFilter picks journal entries. A zero field does not filter.
type JournalFilter struct {
	Skill     string
	Workdir   string
	SessionID string
	Limit     int
}
