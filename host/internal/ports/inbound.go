// The inbound port: what the application offers to the HTTP API.
package ports

import (
	"context"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

// SessionInfo is a session with what a list shows beside it.
type SessionInfo struct {
	Session domain.Session
	CanUndo bool // it has a snapshot
}

// NewSession is a session to make. An empty name is made up, and an empty title is left to the program.
type NewSession struct {
	Skill   string
	Workdir string
	Name    string
	Title   string
}

// ViewQuery asks for the view of a route, or of the session's last route when it is empty.
type ViewQuery struct {
	Ref   string
	Route string
	Since *int // asks for a diff since this gen
	Actor string
}

// ViewResult is a view with its text. Full is false, and Diff set, when the gen asked for was still known.
type ViewResult struct {
	Session  SessionInfo
	Gen      int
	Full     bool
	SinceGen *int
	View     domain.SessionView
	Text     string
	Diff     *domain.ViewDiff
}

// ActCommand runs its steps in order, each one a gen of its own, and stops at the first refusal. IfGen applies to the
// first step.
type ActCommand struct {
	Ref   string
	Steps []ActStep
	IfGen *int
	Actor string
}

// ActOutcome is how a command ended. Result is the one of the last step that ran. A refusal is an outcome, not an error.
type ActOutcome struct {
	Session SessionInfo
	Gen     int
	Result  domain.ActResult
	View    *domain.SessionView
	Text    string
	// Conflict is set when IfGen was not the current gen. No step ran then.
	Conflict *ActConflict
}

// ActConflict tells a caller what changed since the gen it expected. Diff is nil when that gen is no longer known.
type ActConflict struct {
	ExpectedGen int
	CurrentGen  int
	Diff        *domain.ViewDiff
	View        domain.SessionView
	Text        string
}

// ViewSubscription follows one route of a session. Viewer is true for a browser screen, which counts in Viewers; any
// open subscription keeps the VM from going idle.
type ViewSubscription struct {
	Ref    string
	Route  string
	Viewer bool
}

// Engine runs the sessions. A ref is a session's id or name. Failures are domain.Errors. A read, an act, or a subscription
// wakes an idle session.
type Engine interface {
	ListSessions(ctx context.Context, filter ListSessionsFilter) ([]SessionInfo, error)
	SearchSessions(ctx context.Context, query string, limit int) ([]SessionInfo, error)
	// GetSession does not wake the session.
	GetSession(ctx context.Context, ref string) (SessionInfo, error)
	CreateSession(ctx context.Context, request NewSession) (SessionInfo, error)
	RenameSession(ctx context.Context, ref, name string) (SessionInfo, error)
	// ForkSession clones the current state, or the snapshot at gen. An empty name is made up.
	ForkSession(ctx context.Context, ref string, gen *int, name string) (SessionInfo, error)
	// ResetSession snapshots the state and starts over at the next gen.
	ResetSession(ctx context.Context, ref, actor string) (SessionInfo, error)
	// UndoSession snapshots the state and restores the snapshot at gen, or the newest one, at the next gen.
	UndoSession(ctx context.Context, ref string, gen *int, actor string) (SessionInfo, error)
	ListSnapshots(ctx context.Context, ref string) ([]domain.Snapshot, error)
	// UnloadSession ends the VM. The next use of the session starts another.
	UnloadSession(ctx context.Context, ref string) error
	// CloseSession ends the VM and puts the session away, until OpenSession or a new gen brings it back.
	CloseSession(ctx context.Context, ref string) (SessionInfo, error)
	// OpenSession brings a closed session back. It does not wake it.
	OpenSession(ctx context.Context, ref string) (SessionInfo, error)
	// DeleteSession hides a session until it is restored, or erased after domain.DeletedSessionRetention.
	DeleteSession(ctx context.Context, ref string) error
	// RestoreSession brings back a deleted session by its id or the name it had. It makes up another name when that one is taken.
	RestoreSession(ctx context.Context, ref string) (SessionInfo, error)
	ExportSession(ctx context.Context, ref string) (domain.ExportedSession, error)
	// ImportSession makes up another name when the one it came with is taken.
	ImportSession(ctx context.Context, exported domain.ExportedSession) (SessionInfo, error)

	View(ctx context.Context, query ViewQuery) (ViewResult, error)
	Act(ctx context.Context, command ActCommand) (ActOutcome, error)
	// SubscribeView sends the current view, then each change, reload, or error of it. The channel closes when ctx ends or the session goes.
	SubscribeView(ctx context.Context, subscription ViewSubscription) (<-chan SessionStreamEvent, error)
	// SubscribeGlobal sends what changes across sessions. The channel closes when ctx ends.
	SubscribeGlobal(ctx context.Context) (<-chan SSEGlobalEvent, error)

	ListSkills(ctx context.Context, workdir string) ([]domain.SkillBundle, error)
	// SessionSkill returns the bundle a session runs, for its screen.
	SessionSkill(ctx context.Context, ref string) (*domain.SkillBundle, error)
	// Workdirs returns the workdirs of all sessions and the included ones, and the other checkouts of their repositories.
	Workdirs(ctx context.Context, include []string) (workdirs, worktrees []domain.WorkdirInfo, err error)

	QueryEvents(ctx context.Context, filter domain.EventFilter) ([]domain.AuditEvent, error)
	QueryJournals(ctx context.Context, filter domain.JournalFilter) ([]domain.JournalEntry, error)
	// AddJournal writes a note about a session, or about a skill when target names one.
	AddJournal(ctx context.Context, target, workdir, text string) (domain.JournalEntry, error)

	Settings(ctx context.Context) (domain.Settings, error)
	PatchSettings(ctx context.Context, patch domain.SettingsPatch) (domain.Settings, error)
	ServiceStatus(ctx context.Context) (ServiceStatus, error)
	ApplyService(ctx context.Context, action ServiceAction) (ServiceStatus, error)

	// Close ends every VM. Nothing is lost: each change was saved before it was answered.
	Close(ctx context.Context) error
}
