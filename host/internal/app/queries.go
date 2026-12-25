// What the engine passes on: skills, workdirs, the audit, the journal, settings, and the login service.
package app

import (
	"context"
	"errors"
	"path/filepath"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const (
	defaultQueryLimit = 200
	maxQueryLimit     = 1000
)

// ListSkills returns the built skills a workdir can use.
func (e *Engine) ListSkills(ctx context.Context, workdir string) ([]domain.SkillBundle, error) {
	return e.cfg.Skills.Discover(ctx, workdir)
}

// SessionSkill returns the bundle a session runs, also when it is broken.
func (e *Engine) SessionSkill(ctx context.Context, ref string) (*domain.SkillBundle, error) {
	session, err := e.find(ctx, ref)
	if err != nil {
		return nil, err
	}
	bundle, err := e.cfg.Skills.Find(ctx, session.Workdir, session.Skill)
	if errors.Is(err, domain.ErrNotFound) {
		return nil, domain.NewError(domain.E_PROGRAM, "the skill %q has no built program", session.Skill)
	}
	return bundle, err
}

// Workdirs returns where sessions work, the last used first, then the included directories, and the other checkouts of those
// repositories.
func (e *Engine) Workdirs(ctx context.Context, include []string) (workdirs, worktrees []domain.WorkdirInfo, err error) {
	sessions, err := e.cfg.Store.ListSessions(ctx, ports.ListSessionsFilter{})
	if err != nil {
		return nil, nil, err
	}
	workdirs, worktrees = []domain.WorkdirInfo{}, []domain.WorkdirInfo{}
	seen := map[string]bool{}
	repos := map[string]bool{}
	add := func(workdir string) {
		if workdir != "" && !seen[workdir] {
			seen[workdir] = true
			workdirs = append(workdirs, e.inspect(workdir))
		}
	}
	for _, session := range sessions {
		add(session.Workdir)
	}
	for _, workdir := range include {
		add(e.localWorkdir(workdir))
	}
	for _, workdir := range workdirs {
		if workdir.RepoRoot == "" || repos[workdir.RepoRoot] {
			continue
		}
		repos[workdir.RepoRoot] = true
		for _, worktree := range e.cfg.Git.ListWorktrees(workdir.RepoRoot) {
			if !seen[worktree.Path] {
				seen[worktree.Path] = true
				worktrees = append(worktrees, worktree)
			}
		}
	}
	return workdirs, worktrees, nil
}

func (e *Engine) inspect(workdir string) domain.WorkdirInfo {
	if e.cfg.Git == nil {
		return domain.WorkdirInfo{Path: workdir, Name: filepath.Base(workdir), DisplayPath: workdir}
	}
	return e.cfg.Git.Inspect(workdir)
}

// QueryEvents returns events, the newest first. The session can be named by its name as well.
func (e *Engine) QueryEvents(ctx context.Context, filter domain.EventFilter) ([]domain.AuditEvent, error) {
	filter.SessionID = e.sessionID(ctx, filter.SessionID)
	filter.Limit = queryLimit(filter.Limit)
	return e.cfg.Store.QueryEvents(ctx, filter)
}

// QueryJournals returns journal entries, the newest first. An entry is stale when the build that its own workdir has now is
// not the one it is about.
func (e *Engine) QueryJournals(ctx context.Context, filter domain.JournalFilter) ([]domain.JournalEntry, error) {
	filter.SessionID = e.sessionID(ctx, filter.SessionID)
	filter.Limit = queryLimit(filter.Limit)
	entries, err := e.cfg.Store.QueryJournals(ctx, filter, nil)
	if err != nil {
		return nil, err
	}
	type skill struct{ workdir, name string }
	hashes := map[skill]string{}
	for i := range entries {
		entry := &entries[i]
		key := skill{entry.Workdir, entry.Skill}
		current, known := hashes[key]
		if !known {
			if current, err = e.currentHash(ctx, key.workdir, key.name); err != nil {
				return nil, err
			}
			hashes[key] = current
		}
		entry.Stale = entry.Hash != "" && current != "" && current != entry.Hash
	}
	return entries, nil
}

// currentHash returns the hash of the build a workdir has of a skill, or nothing when it has none.
func (e *Engine) currentHash(ctx context.Context, workdir, skill string) (string, error) {
	bundle, err := e.cfg.Skills.Find(ctx, workdir, skill)
	if errors.Is(err, domain.ErrNotFound) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	return bundle.Hash, nil
}

// sessionID turns a name into an id. What it does not know may be the id of a session that is gone but still logged.
func (e *Engine) sessionID(ctx context.Context, ref string) string {
	if ref == "" {
		return ""
	}
	session, err := e.cfg.Store.GetSession(ctx, ref)
	if err != nil {
		return ref
	}
	return session.SessionID
}

func queryLimit(limit int) int {
	if limit <= 0 {
		return defaultQueryLimit
	}
	return min(limit, maxQueryLimit)
}

// AddJournal writes a note about a session or a skill, with where and when it was written.
func (e *Engine) AddJournal(ctx context.Context, target, workdir, text string) (domain.JournalEntry, error) {
	entry := domain.JournalEntry{TS: e.cfg.Now(), Text: strings.TrimSpace(text)}
	if entry.Text == "" {
		return entry, domain.NewError(domain.E_INVALID, "a journal entry needs a text")
	}
	workdir, err := cleanWorkdir(workdir)
	if err != nil {
		return entry, err
	}

	session, err := e.cfg.Store.GetSession(ctx, target)
	switch {
	case err == nil:
		entry.Skill, entry.Workdir, entry.SessionID = session.Skill, session.Workdir, session.SessionID
		// The saved hash is of the build that last wrote, and the note is about the one that runs.
		entry.Gen, entry.Hash = session.Gen, e.info(ctx, *session).Session.Hash
		if entry.Hash == "" {
			if entry.Hash, err = e.currentHash(ctx, session.Workdir, session.Skill); err != nil {
				return entry, err
			}
		}
		if entry.AfterEventID, err = e.cfg.Store.LatestEventID(ctx, session.SessionID); err != nil {
			return entry, err
		}
	case errors.Is(err, domain.ErrNotFound):
		bundle, err := e.cfg.Skills.Find(ctx, workdir, target)
		if errors.Is(err, domain.ErrNotFound) {
			return entry, domain.NewError(domain.E_NOT_FOUND, "there is no session or skill %q", target)
		}
		if err != nil {
			return entry, err
		}
		entry.Skill, entry.Workdir, entry.Hash = bundle.Name, workdir, bundle.Hash
	default:
		return entry, err
	}
	entry.ID, err = e.cfg.Store.AppendJournal(ctx, entry)
	if err == nil {
		e.broadcast(ports.SSEGlobalEvent{Type: ports.AuditAppended, SessionID: entry.SessionID, Skill: entry.Skill})
	}
	return entry, err
}

// Settings returns the settings that count.
func (e *Engine) Settings(ctx context.Context) (domain.Settings, error) {
	if e.cfg.Config == nil {
		return domain.DefaultSettings(), nil
	}
	return e.cfg.Config.LoadSettings(ctx)
}

// PatchSettings changes settings and tells every page and screen.
func (e *Engine) PatchSettings(ctx context.Context, patch domain.SettingsPatch) (domain.Settings, error) {
	if e.cfg.Config == nil {
		return domain.Settings{}, domain.NewError(domain.E_OFF, "this host keeps no settings")
	}
	settings, err := e.cfg.Config.PatchSettings(ctx, patch)
	if err != nil {
		return settings, err
	}
	e.broadcast(ports.SSEGlobalEvent{Type: ports.SettingsChanged})
	for _, s := range e.allSlots() {
		s.send(ports.SessionStreamEvent{Kind: ports.SessionEventAppearance, Appearance: &settings})
	}
	return settings, nil
}

// ServiceStatus returns the state of the login service.
func (e *Engine) ServiceStatus(ctx context.Context) (ports.ServiceStatus, error) {
	if e.cfg.Service == nil {
		return ports.ServiceStatus{}, nil
	}
	return e.cfg.Service.Inspect(ctx)
}

// ApplyService installs, removes, or restarts the login service.
func (e *Engine) ApplyService(ctx context.Context, action ports.ServiceAction) (ports.ServiceStatus, error) {
	if e.cfg.Service == nil {
		return ports.ServiceStatus{}, domain.NewError(domain.E_OFF, "this host has no login service")
	}
	switch action {
	case ports.ServiceInstall:
		return e.cfg.Service.Install(ctx)
	case ports.ServiceRemove:
		return e.cfg.Service.Remove(ctx)
	case ports.ServiceRestart:
		if err := e.cfg.Service.Restart(ctx); err != nil {
			return ports.ServiceStatus{}, err
		}
		return e.cfg.Service.Inspect(ctx)
	default:
		return ports.ServiceStatus{}, domain.NewError(domain.E_INVALID, "the service can be installed, removed, or restarted, not %q", action)
	}
}
