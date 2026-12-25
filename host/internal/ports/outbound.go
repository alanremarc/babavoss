// The outbound ports: what the application needs from the machine, for adapters to provide.
package ports

import (
	"context"
	"encoding/json"
	"io"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

// ListSessionsFilter picks sessions. A zero field does not filter.
type ListSessionsFilter struct {
	Skill   string
	Workdir string
	Limit   int
}

// MutationCommit is one accepted write to a session, saved whole or not at all.
type MutationCommit struct {
	// Session is the session after the write. Its title, source, schema, hash, gen, route, state, and updatedAt are saved,
	// its saved error is cleared, and it is opened unless it says closed. Its name, workdir, and createdAt are not touched.
	Session domain.Session
	// ExpectedGen is the gen the write builds on. It equals Session.Gen when boot initializes a new or reset session.
	ExpectedGen int
	// Snapshot, when set, is kept, and the oldest ones beyond domain.MaxSnapshotsPerSession are dropped.
	Snapshot *domain.Snapshot
	// Event, when set, is appended to the log.
	Event *domain.AuditEvent
}

// SessionMetaPatch changes what the daemon knows of a session, without a new gen. It leaves nil fields as they are.
type SessionMetaPatch struct {
	Title   *string
	Source  *string
	Workdir *string
	Route   *string
	Closed  *bool
}

// Store keeps sessions, snapshots, events, and journals (SQLite). A ref is a session's id, or its name in any case. A ref
// or snapshot that does not exist fails with domain.ErrNotFound, and a name that is taken with domain.ErrConflict.
//
// Status and Viewers live with the VM, not here: a session is read as "error" when an error is saved for it, otherwise as
// "idle", and with no viewers.
type Store interface {
	CreateSession(ctx context.Context, session domain.Session) error
	GetSession(ctx context.Context, ref string) (*domain.Session, error)
	// ListSessions returns the sessions, the last updated first.
	ListSessions(ctx context.Context, filter ListSessionsFilter) ([]domain.Session, error)
	// SearchSessions searches names, titles, skills, and state, the best match first.
	SearchSessions(ctx context.Context, query string, limit int) ([]domain.Session, error)
	// CommitMutation fails with domain.ErrConflict, and saves nothing, when the saved gen is not ExpectedGen.
	CommitMutation(ctx context.Context, commit MutationCommit) error
	// UpdateSessionMeta does not touch updatedAt, so that it never reorders ListSessions.
	UpdateSessionMeta(ctx context.Context, sessionID string, patch SessionMetaPatch, now time.Time) error
	// SetSessionError saves why a session cannot run, or clears it when message is empty. The state and updatedAt are not
	// touched.
	SetSessionError(ctx context.Context, sessionID, message string, now time.Time) error
	RenameSession(ctx context.Context, ref, name string, now time.Time) (*domain.Session, error)
	// DeleteSession hides a session from everything but RestoreSession, and frees its name.
	DeleteSession(ctx context.Context, ref string, now time.Time) error
	// DeletedSession returns the deleted session with an id, or the last deleted one that had a name.
	DeletedSession(ctx context.Context, ref string) (*domain.Session, error)
	// RestoreSession brings a deleted session back under a name.
	RestoreSession(ctx context.Context, sessionID, name string) (*domain.Session, error)
	// EraseSession removes a session and its snapshots for good, deleted before or not.
	EraseSession(ctx context.Context, sessionID string) error
	// EraseDeletedSessions erases the sessions that were deleted before a time.
	EraseDeletedSessions(ctx context.Context, before time.Time) error
	// ForkSession copies the current state, or the snapshot at snapshotGen, into a new session that keeps that gen. The
	// fork of a snapshot has no title until its program gives one.
	ForkSession(ctx context.Context, ref string, snapshotGen *int, newID, newName string, now time.Time) (*domain.Session, error)

	// ListSnapshots returns the snapshots of a session, the newest first.
	ListSnapshots(ctx context.Context, sessionID string) ([]domain.Snapshot, error)
	// GetSnapshot returns the snapshot at a gen, the newest one when a gen has several.
	GetSnapshot(ctx context.Context, sessionID string, gen int) (*domain.Snapshot, error)

	// AppendEvent returns the id it gave the event.
	AppendEvent(ctx context.Context, event domain.AuditEvent) (int64, error)
	// QueryEvents returns the events, the newest first.
	QueryEvents(ctx context.Context, filter domain.EventFilter) ([]domain.AuditEvent, error)
	// LatestEventID returns the id of a session's newest event, or 0 when it has none.
	LatestEventID(ctx context.Context, sessionID string) (int64, error)

	// AppendJournal returns the id it gave the entry.
	AppendJournal(ctx context.Context, entry domain.JournalEntry) (int64, error)
	// QueryJournals returns the entries, the newest first. An entry is stale when currentHashes has another hash for its
	// skill.
	QueryJournals(ctx context.Context, filter domain.JournalFilter, currentHashes map[string]string) ([]domain.JournalEntry, error)

	Close() error
}

// RunInfo says where the running daemon is, for a CLI to find it (run/babavoss.json).
type RunInfo struct {
	PID       int       `json:"pid"`
	Port      int       `json:"port"`
	Token     string    `json:"token,omitempty"`
	Version   string    `json:"version"`
	StartedAt time.Time `json:"startedAt"`
}

// ConfigStore keeps the person's settings and the place of the running daemon.
type ConfigStore interface {
	// LoadSettings lays what the person set over domain.DefaultSettings.
	LoadSettings(ctx context.Context) (domain.Settings, error)
	// PatchSettings returns the settings that count then.
	PatchSettings(ctx context.Context, patch domain.SettingsPatch) (domain.Settings, error)
	// LoadRunInfo returns nil when no daemon has said where it is. The one it names may be gone.
	LoadRunInfo(ctx context.Context) (*RunInfo, error)
	SaveRunInfo(ctx context.Context, info RunInfo) error
	ClearRunInfo(ctx context.Context) error
}

// SkillRegistry finds the built skills: $BABAVOSS_DIST/<skill>/ first, then <skill>/dist/.
type SkillRegistry interface {
	// Discover lists the skills a workdir can use. A bundle that cannot run says why in Broken.
	Discover(ctx context.Context, workdir string) ([]domain.SkillBundle, error)
	// Find returns the bundle of one skill, or fails with domain.ErrNotFound.
	Find(ctx context.Context, workdir, skill string) (*domain.SkillBundle, error)
	// Watch calls onChange with the name of a skill whose dist changed, came, or went, until it is closed.
	Watch(onChange func(skill string)) (io.Closer, error)
}

// CallCause says who and what a host call comes from. It is empty when that is not known.
type CallCause struct {
	Actor string // domain.ActorAgent, ActorPerson, or ActorSystem
	Op    string // the action or the route, such as "act move" or "view /"
}

// VMTurn is one request to a program. At is the time its clock shows during the turn.
type VMTurn struct {
	At    time.Time
	Cause CallCause
}

// VMSpec is what a VMRunner needs to start one session's program.
type VMSpec struct {
	SessionID string
	Skill     string
	Hash      string
	Code      string // the whole program.js, which imports nothing
	Seed      string // every Math.random() of the VM follows from it
	StartedAt time.Time
	Calls     VMCalls
}

// VMCalls takes the host calls of a program. Several can be in flight. ctx ends with the VM. The program gets the result as
// JSON, or a rejection with the code and message of the error.
type VMCalls interface {
	Call(ctx context.Context, vm VM, call domain.HostCallName, rawParams json.RawMessage, cause CallCause) (any, error)
}

// VMRunner starts VMs (QuickJS).
type VMRunner interface {
	// Launch returns when the program has registered itself and is ready to boot. ctx bounds only the launch.
	Launch(ctx context.Context, spec VMSpec) (VM, error)
}

// VM is one running program. It answers requests one at a time, in the order they came. A failure of the program itself is
// a domain.Error with E_PROGRAM, and work past its limit one with E_TIMEOUT.
type VM interface {
	Describe() domain.ProgramDescription
	// Boot comes once, before any other request. found is nil in a new or reset session.
	Boot(ctx context.Context, turn VMTurn, found *domain.BootFound) error
	// View leaves the view's Text empty.
	View(ctx context.Context, turn VMTurn, route string) (domain.SessionView, error)
	// Text returns nil when the program has no text().
	Text(ctx context.Context, view domain.SessionView) ([]domain.TextPart, error)
	Act(ctx context.Context, turn VMTurn, action string, payload any, route string) (domain.ActResult, error)
	Dump(ctx context.Context) (json.RawMessage, error)
	// NotifyWatch tells the program of a change it watches. A request made after it already knows the change.
	NotifyWatch(event domain.FsWatchEvent)
	// Done is closed when the VM has ended, by Stop or by itself.
	Done() <-chan struct{}
	Stop(ctx context.Context) error
}

// HostCallContext says which session makes a host call, and why.
type HostCallContext struct {
	SessionID   string
	SessionName string
	Skill       string
	Workdir     string // empty when the session has none
	Gen         int
	Paths       *domain.DeclaredPaths
	Calls       []domain.HostCallDecl
	Cause       CallCause
	// EmitWatch takes the later events of a host.fs.watch.
	EmitWatch func(event domain.FsWatchEvent)
}

// HostIO checks and runs host calls. The result is the domain result type of the call.
type HostIO interface {
	Execute(ctx context.Context, call domain.HostCallName, rawParams json.RawMessage, hctx HostCallContext) (any, error)
	CloseWatches(sessionID string) error
}

// GitInspector reads what git knows of a directory. It never fails: a directory without git has IsGit false.
type GitInspector interface {
	Inspect(dir string) domain.WorkdirInfo
	// ListWorktrees returns the checkouts of a repository that exist, the main one first.
	ListWorktrees(repoRoot string) []domain.WorkdirInfo
}

// ServiceStatus is the state of the login service.
type ServiceStatus struct {
	Supported bool
	Installed bool
	Running   bool
	UnitFile  string
}

// ServiceManager manages the daemon as a login service (systemd, launchd).
type ServiceManager interface {
	Inspect(ctx context.Context) (ServiceStatus, error)
	Install(ctx context.Context) (ServiceStatus, error)
	Remove(ctx context.Context) (ServiceStatus, error)
	Restart(ctx context.Context) error
}

// ReleaseInfo is one published version.
type ReleaseInfo struct {
	Version     string
	URL         string
	PublishedAt time.Time
}

// Updater finds and installs newer versions of the binary. Both return nil when the current version is the newest.
type Updater interface {
	Check(ctx context.Context, currentVersion string) (*ReleaseInfo, error)
	// Update replaces the binary on disk. The running daemon stays the old one until it restarts.
	Update(ctx context.Context, currentVersion string) (*ReleaseInfo, error)
}
