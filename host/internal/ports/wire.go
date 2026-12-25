// The JSON of the HTTP API and its event streams, the same for the server and the CLI.
package ports

import (
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

// A list in an answer is [] when it is empty, never null: whoever builds the answer gives it an empty slice.

// PingResponse answers GET /__api/ping.
type PingResponse struct {
	OK        bool      `json:"ok"`
	PID       int       `json:"pid"`
	Port      int       `json:"port"`
	Version   string    `json:"version"`
	StartedAt time.Time `json:"startedAt"`
}

// ServiceStatusWire is the state of the login service.
type ServiceStatusWire struct {
	Supported bool   `json:"supported"`
	Installed bool   `json:"installed"`
	Running   bool   `json:"running"`
	UnitFile  string `json:"unitFile,omitempty"`
}

// StatusResponse describes the daemon.
type StatusResponse struct {
	PID            int               `json:"pid"`
	Port           int               `json:"port"`
	URL            string            `json:"url"`
	Version        string            `json:"version"`
	DataDir        string            `json:"dataDir"`
	DistDir        string            `json:"distDir"`
	MachineName    string            `json:"machineName"`
	MemoryBytes    int64             `json:"memoryBytes"`
	CPUMs          int64             `json:"cpuMs"`
	ActiveSessions int               `json:"activeSessions"`
	TotalSessions  int               `json:"totalSessions"`
	Ephemeral      bool              `json:"ephemeral"` // it does not run as the login service
	Service        ServiceStatusWire `json:"service"`
	Settings       domain.Settings   `json:"settings"`
}

// ServiceAction is what to do with the login service.
type ServiceAction string

const (
	ServiceInstall ServiceAction = "install"
	ServiceRemove  ServiceAction = "remove"
	ServiceRestart ServiceAction = "restart"
)

// ServiceActionRequest changes the login service.
type ServiceActionRequest struct {
	Action ServiceAction `json:"action"`
}

// SkillSummary is a built skill in a list.
type SkillSummary struct {
	Name        string                `json:"name"`
	Description string                `json:"description"`
	Source      string                `json:"source,omitempty"`
	Version     string                `json:"version,omitempty"`
	Schemas     []string              `json:"schemas"`
	Hash        string                `json:"hash"`
	DistDir     string                `json:"distDir"`
	HasScreen   bool                  `json:"hasScreen"`
	Paths       *domain.DeclaredPaths `json:"paths,omitempty"`
	Calls       []domain.HostCallDecl `json:"calls,omitempty"`
	Broken      string                `json:"broken,omitempty"`
	Local       bool                  `json:"local"` // the workdir asked about has the folder of this skill
}

// SkillsResponse lists skills.
type SkillsResponse struct {
	Skills []SkillSummary `json:"skills"`
}

// WorkdirsResponse lists the workdirs of sessions and the other worktrees of their repositories.
type WorkdirsResponse struct {
	Workdirs  []domain.WorkdirInfo `json:"workdirs"`
	Worktrees []domain.WorkdirInfo `json:"worktrees"`
}

// SessionSummary is a session without its state.
type SessionSummary struct {
	SessionID string               `json:"sessionId"`
	Name      string               `json:"name"`
	Title     string               `json:"title"`
	Skill     string               `json:"skill"`
	Source    string               `json:"source,omitempty"`
	Schema    string               `json:"schema"`
	Hash      string               `json:"hash"`
	Status    domain.SessionStatus `json:"status"`
	Error     string               `json:"error,omitempty"`
	Viewers   int                  `json:"viewers"`
	Closed    bool                 `json:"closed,omitempty"`
	Gen       int                  `json:"gen"`
	Route     string               `json:"route"`
	Workdir   string               `json:"workdir,omitempty"`
	URL       string               `json:"url"`
	ScreenURL string               `json:"screenUrl"`
	CanUndo   bool                 `json:"canUndo"`
	CreatedAt time.Time            `json:"createdAt"`
	UpdatedAt time.Time            `json:"updatedAt"`
}

// SessionsResponse lists sessions.
type SessionsResponse struct {
	Sessions []SessionSummary `json:"sessions"`
}

// CreateSessionRequest makes a session.
type CreateSessionRequest struct {
	Skill   string `json:"skill"`
	Workdir string `json:"workdir,omitempty"`
	Name    string `json:"name,omitempty"`
	Title   string `json:"title,omitempty"`
}

// ForkSessionRequest clones a session as it is, or as its snapshot at Gen was.
type ForkSessionRequest struct {
	Gen  *int   `json:"gen,omitempty"`
	Name string `json:"name,omitempty"`
}

// RenameSessionRequest gives a session another name.
type RenameSessionRequest struct {
	Name string `json:"name"`
}

// UndoSessionRequest restores the snapshot at Gen, or the newest one.
type UndoSessionRequest struct {
	Gen *int `json:"gen,omitempty"`
}

// SnapshotsResponse lists the snapshots of a session.
type SnapshotsResponse struct {
	Snapshots []domain.Snapshot `json:"snapshots"`
}

// ViewResponse is a view, whole or with what changed since SinceGen.
type ViewResponse struct {
	Session  SessionSummary     `json:"session"`
	Gen      int                `json:"gen"`
	Full     bool               `json:"full"`
	SinceGen *int               `json:"sinceGen,omitempty"`
	View     domain.SessionView `json:"view"`
	Text     string             `json:"text"`
	Diff     *domain.ViewDiff   `json:"diff,omitempty"`
}

// ActStep is one action with its payload, and the route the caller is at.
type ActStep struct {
	Action  string `json:"action"`
	Payload any    `json:"payload,omitempty"`
	Route   string `json:"route,omitempty"`
}

// ActRequest runs one action, or several steps in order. IfGen makes it fail with 409 when the session has moved on.
type ActRequest struct {
	Action  string    `json:"action,omitempty"`
	Payload any       `json:"payload,omitempty"`
	Route   string    `json:"route,omitempty"`
	Steps   []ActStep `json:"steps,omitempty"`
	IfGen   *int      `json:"ifGen,omitempty"`
	Actor   string    `json:"actor,omitempty"`
}

// ActResponse answers an act with 200 or 422.
type ActResponse struct {
	OK      bool                `json:"ok"`
	Status  int                 `json:"status"`
	Gen     int                 `json:"gen"`
	Result  domain.ActResult    `json:"result"`
	View    *domain.SessionView `json:"view,omitempty"`
	Text    string              `json:"text"`
	Session *SessionSummary     `json:"session,omitempty"`
}

// ConflictResponse answers an act with 409, and tells what changed since the gen the caller expected.
type ConflictResponse struct {
	OK          bool               `json:"ok"`
	Status      int                `json:"status"`
	Code        domain.ErrorCode   `json:"code"`
	Message     string             `json:"message"`
	ExpectedGen int                `json:"expectedGen"`
	CurrentGen  int                `json:"currentGen"`
	Diff        *domain.ViewDiff   `json:"diff,omitempty"`
	View        domain.SessionView `json:"view"`
	Text        string             `json:"text"`
}

// ErrorResponse answers every other failure.
type ErrorResponse struct {
	OK      bool             `json:"ok"`
	Code    domain.ErrorCode `json:"code"`
	Message string           `json:"message"`
}

// AuditEventsResponse lists events.
type AuditEventsResponse struct {
	Events []domain.AuditEvent `json:"events"`
}

// JournalsResponse lists journal entries.
type JournalsResponse struct {
	Entries []domain.JournalEntry `json:"entries"`
}

// CreateJournalRequest writes a note about a session or a skill.
type CreateJournalRequest struct {
	Target  string `json:"target"`
	Workdir string `json:"workdir,omitempty"`
	Text    string `json:"text"`
}

// SSEViewChangeEvent tells the subscribers of a session that its view changed. After a watched file changed, Gen is the
// one they already have.
type SSEViewChangeEvent struct {
	Gen  int                `json:"gen"`
	View domain.SessionView `json:"view"`
	Text string             `json:"text,omitempty"`
	Diff *domain.ViewDiff   `json:"diff,omitempty"`
}

// SSEReloadEvent tells connected screens to reload after a skill's dist bundle updates.
type SSEReloadEvent struct {
	Gen int `json:"gen"`
}

// SSESessionErrorEvent tells subscribers why a session failed to boot or run.
type SSESessionErrorEvent struct {
	Code    domain.ErrorCode `json:"code"`
	Message string           `json:"message"`
}

// SessionStreamEventKind names the SSE event sent on /__api/sessions/<ref>/events.
type SessionStreamEventKind string

const (
	SessionEventViewChange SessionStreamEventKind = "view_change"
	SessionEventReload     SessionStreamEventKind = "reload"
	SessionEventAppearance SessionStreamEventKind = "appearance"
	SessionEventError      SessionStreamEventKind = "session_error"
)

// SessionStreamEvent carries one typed event over a session's SSE stream.
type SessionStreamEvent struct {
	Kind       SessionStreamEventKind
	ViewChange *SSEViewChangeEvent
	Reload     *SSEReloadEvent
	Appearance *domain.Settings
	Error      *SSESessionErrorEvent
}

// HudBootstrap is the initial configuration injected into the HUD HTML shell.
type HudBootstrap struct {
	Port           int             `json:"port"`
	Token          string          `json:"token,omitempty"`
	Version        string          `json:"version"`
	MachineName    string          `json:"machineName"`
	Settings       domain.Settings `json:"settings"`
	InitialWorkdir string          `json:"initialWorkdir,omitempty"`
}

// GlobalEventType says what changed across sessions.
type GlobalEventType string

const (
	SessionsChanged GlobalEventType = "sessions_changed"
	SkillsChanged   GlobalEventType = "skills_changed"
	SettingsChanged GlobalEventType = "settings_changed"
	AuditAppended   GlobalEventType = "audit_appended"
)

// SSEGlobalEvent tells the HUD to read a list again.
type SSEGlobalEvent struct {
	Type      GlobalEventType `json:"type"`
	SessionID string          `json:"sessionId,omitempty"`
	Skill     string          `json:"skill,omitempty"`
}
