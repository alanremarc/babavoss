// A session, its snapshots, and the JSON it travels as between machines.
package domain

import (
	"encoding/json"
	"strings"
	"time"
)

// SessionStatus is the state of a session's VM.
type SessionStatus string

const (
	StatusIdle   SessionStatus = "idle"   // no VM runs
	StatusActive SessionStatus = "active" // a VM runs the program
	StatusError  SessionStatus = "error"  // the program is missing, does not fit, or failed to boot
)

// Session is one durable instance of a skill's program. State belongs to the program; the rest belongs to the daemon.
type Session struct {
	SessionID string          `json:"sessionId"`
	Name      string          `json:"name"` // a unique slug
	Title     string          `json:"title"`
	Skill     string          `json:"skill"`
	Source    string          `json:"source,omitempty"` // logical skill URI, such as "github:owner/repo/skills/canvas"
	Schema    string          `json:"schema"`
	Hash      string          `json:"hash"` // SHA-1 of the program.js its VM runs, or of the last saved one while idle
	Gen       int             `json:"gen"`
	Route     string          `json:"route"` // the last active route
	Workdir   string          `json:"workdir,omitempty"`
	Status    SessionStatus   `json:"status"`
	Error     string          `json:"error,omitempty"` // set when Status is "error"
	Viewers   int             `json:"viewers"`
	Closed    bool            `json:"closed,omitempty"` // put away: off the HUD's lists until it is opened or gets a new gen
	State     json.RawMessage `json:"state"`
	CreatedAt time.Time       `json:"createdAt"`
	UpdatedAt time.Time       `json:"updatedAt"`
}

// DefaultRoute is the route of a session nobody has moved in yet.
const DefaultRoute = "/"

// SnapshotReason says why a snapshot was taken.
type SnapshotReason string

const (
	SnapshotReset     SnapshotReason = "reset"
	SnapshotUndo      SnapshotReason = "undo"
	SnapshotMigration SnapshotReason = "migration" // before the first write of another schema or program
)

// MaxSnapshotsPerSession is how many snapshots a session keeps. The oldest go first.
const MaxSnapshotsPerSession = 10

// DeletedSessionRetention is how long a deleted session can be restored. The daemon erases it then.
const DeletedSessionRetention = 7 * 24 * time.Hour

// Snapshot is the state of a session as it was at Gen.
type Snapshot struct {
	SessionID string          `json:"sessionId"`
	Gen       int             `json:"gen"`
	Schema    string          `json:"schema"`
	Hash      string          `json:"hash"`
	Reason    SnapshotReason  `json:"reason"`
	State     json.RawMessage `json:"state"`
	CreatedAt time.Time       `json:"createdAt"`
}

// ExportedSession is a session as `babavoss export` writes it. Name and Workdir are hints: the importing host may
// already use the name and may not have the directory.
type ExportedSession struct {
	Skill   string          `json:"skill"`
	Source  string          `json:"source,omitempty"`
	Schema  string          `json:"schema"`
	Title   string          `json:"title"`
	Gen     int             `json:"gen"`
	State   json.RawMessage `json:"state"`
	Name    string          `json:"name,omitempty"`
	Workdir string          `json:"workdir,omitempty"`
}

// Export is the session without what only its own daemon knows.
func (s Session) Export() ExportedSession {
	return ExportedSession{
		Skill: s.Skill, Source: s.Source, Schema: s.Schema, Title: s.Title,
		Gen: s.Gen, State: s.State, Name: s.Name, Workdir: s.Workdir,
	}
}

// Validate checks a session that came from elsewhere, and names everything that is wrong with it in one error.
func (e ExportedSession) Validate() error {
	var problems []string
	if !IsValidSlug(e.Skill) {
		problems = append(problems, "skill must be a skill name")
	}
	if e.Name != "" && !IsValidSlug(e.Name) {
		problems = append(problems, "name must be a session name")
	}
	if e.Gen < 0 {
		problems = append(problems, "gen must be 0 or more")
	}
	hasState := len(e.State) > 0 && string(e.State) != "null"
	if hasState && !json.Valid(e.State) {
		problems = append(problems, "state must be JSON")
	}
	if hasState && e.Schema == "" {
		problems = append(problems, "schema must name the shape of the state")
	}
	if len(problems) > 0 {
		return NewError(E_INVALID, "the session cannot be imported: %s", strings.Join(problems, "; "))
	}
	return nil
}
