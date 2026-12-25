// Sessions as a list: made, found, named, closed, and deleted.
package app

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"path/filepath"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const defaultSearchLimit = 50

// ListSessions returns the sessions, the last updated first.
func (e *Engine) ListSessions(ctx context.Context, filter ports.ListSessionsFilter) ([]ports.SessionInfo, error) {
	sessions, err := e.cfg.Store.ListSessions(ctx, filter)
	if err != nil {
		return nil, err
	}
	return e.infos(ctx, sessions), nil
}

// SearchSessions returns the sessions that match a text, the best match first.
func (e *Engine) SearchSessions(ctx context.Context, query string, limit int) ([]ports.SessionInfo, error) {
	if limit <= 0 {
		limit = defaultSearchLimit
	}
	sessions, err := e.cfg.Store.SearchSessions(ctx, query, limit)
	if err != nil {
		return nil, err
	}
	return e.infos(ctx, sessions), nil
}

// GetSession returns a session without waking it.
func (e *Engine) GetSession(ctx context.Context, ref string) (ports.SessionInfo, error) {
	session, err := e.find(ctx, ref)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	return e.info(ctx, *session), nil
}

// CreateSession makes a session and boots it. Nothing stays of one that does not boot.
func (e *Engine) CreateSession(ctx context.Context, request ports.NewSession) (ports.SessionInfo, error) {
	if !domain.IsValidSlug(request.Skill) {
		return ports.SessionInfo{}, domain.NewError(domain.E_INVALID, "%q is no skill name", request.Skill)
	}
	workdir, err := cleanWorkdir(request.Workdir)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	if _, err := e.runnable(ctx, workdir, request.Skill); err != nil {
		return ports.SessionInfo{}, err
	}
	now := e.cfg.Now()
	session := &domain.Session{
		Title: request.Title, Skill: request.Skill, Workdir: workdir,
		Route: domain.DefaultRoute, Status: domain.StatusIdle, State: json.RawMessage("null"),
		CreatedAt: now, UpdatedAt: now,
	}
	err = e.withName(ctx, request.Name, func(id, name string) error {
		session.SessionID, session.Name = id, name
		return e.cfg.Store.CreateSession(ctx, *session)
	})
	if err != nil {
		return ports.SessionInfo{}, err
	}

	s, session, err := e.enter(context.WithoutCancel(ctx), session.SessionID)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	defer s.unlock()
	ctx = context.WithoutCancel(ctx)
	if err := e.wake(ctx, s, session); err != nil {
		if gone := e.cfg.Store.EraseSession(ctx, session.SessionID); gone == nil {
			e.drop(s)
		}
		e.sessionsChanged(session)
		return ports.SessionInfo{}, err
	}
	e.rememberNew(ctx, s, session)
	return e.info(ctx, *session), nil
}

// RenameSession gives a session another name.
func (e *Engine) RenameSession(ctx context.Context, ref, name string) (ports.SessionInfo, error) {
	name, err := domain.NormalizeSessionName(name)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	s, session, err := e.enter(ctx, ref)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	defer s.unlock()
	renamed, err := e.cfg.Store.RenameSession(ctx, session.SessionID, name, e.cfg.Now())
	if err != nil {
		return ports.SessionInfo{}, nameTaken(err, name)
	}
	s.calls.follow(renamed)
	e.sessionsChanged(renamed)
	return e.info(ctx, *renamed), nil
}

// UnloadSession ends the VM of a session, which wakes when it is next used. Open screens then start over as well.
func (e *Engine) UnloadSession(ctx context.Context, ref string) error {
	s, _, err := e.enter(ctx, ref)
	if err != nil {
		return err
	}
	defer s.unlock()
	s.reloadScreens = s.hasStreams()
	e.unload(context.WithoutCancel(ctx), s, "unloaded")
	return nil
}

// CloseSession puts a session away and ends its VM. Whoever still uses it can go on.
func (e *Engine) CloseSession(ctx context.Context, ref string) (ports.SessionInfo, error) {
	return e.setClosed(ctx, ref, true)
}

// OpenSession brings a closed session back to the lists.
func (e *Engine) OpenSession(ctx context.Context, ref string) (ports.SessionInfo, error) {
	return e.setClosed(ctx, ref, false)
}

func (e *Engine) setClosed(ctx context.Context, ref string, closed bool) (ports.SessionInfo, error) {
	s, session, err := e.enter(ctx, ref)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	defer s.unlock()
	ctx = context.WithoutCancel(ctx)
	if session.Closed != closed {
		if err := e.cfg.Store.UpdateSessionMeta(ctx, session.SessionID, ports.SessionMetaPatch{Closed: &closed}, e.cfg.Now()); err != nil {
			return ports.SessionInfo{}, err
		}
		session.Closed = closed
		e.sessionsChanged(session)
	}
	if closed {
		s.reloadScreens = s.hasStreams()
		e.unload(ctx, s, "closed")
	}
	return e.info(ctx, *session), nil
}

// DeleteSession ends a session. Until it is erased, RestoreSession brings it back whole.
func (e *Engine) DeleteSession(ctx context.Context, ref string) error {
	s, session, err := e.enter(ctx, ref)
	if err != nil {
		return err
	}
	defer s.unlock()
	ctx = context.WithoutCancel(ctx)
	if err := e.cfg.Store.DeleteSession(ctx, session.SessionID, e.cfg.Now()); err != nil {
		return err
	}
	e.unload(ctx, s, "deleted")
	e.drop(s)
	e.sessionsChanged(session)
	return nil
}

// RestoreSession brings a deleted session back, under another name when a session has taken its own meanwhile.
func (e *Engine) RestoreSession(ctx context.Context, ref string) (ports.SessionInfo, error) {
	deleted, err := e.cfg.Store.DeletedSession(ctx, ref)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	var restored *domain.Session
	restore := func(_, name string) error {
		restored, err = e.cfg.Store.RestoreSession(ctx, deleted.SessionID, name)
		return err
	}
	err = e.withName(ctx, deleted.Name, restore)
	if errors.Is(err, domain.ErrConflict) {
		err = e.withName(ctx, "", restore)
	}
	if err != nil {
		return ports.SessionInfo{}, err
	}
	e.sessionsChanged(restored)
	return e.info(ctx, *restored), nil
}

// eraseDeleted erases what nobody restored in time.
func (e *Engine) eraseDeleted() {
	before := e.cfg.Now().Add(-domain.DeletedSessionRetention)
	if err := e.cfg.Store.EraseDeletedSessions(e.ctx, before); err != nil && e.ctx.Err() == nil {
		log.Printf("the sessions deleted before %s were not erased: %v", before.Format(time.DateOnly), err)
	}
}

// withName saves a new session under a name, or under one made up when it is empty.
func (e *Engine) withName(ctx context.Context, name string, save func(id, name string) error) error {
	id := newID(8)
	if name != "" {
		name, err := domain.NormalizeSessionName(name)
		if err != nil {
			return err
		}
		return nameTaken(save(id, name), name)
	}
	var err error
	for range 5 { // another request can take a name between the look and the save
		var sessions []domain.Session
		if sessions, err = e.cfg.Store.ListSessions(ctx, ports.ListSessionsFilter{}); err != nil {
			return err
		}
		taken := make(map[string]bool, len(sessions))
		for _, session := range sessions {
			taken[session.Name] = true
		}
		id = newID(8)
		if err = save(id, domain.GenerateSessionName(id, taken)); !errors.Is(err, domain.ErrConflict) {
			return err
		}
	}
	return err
}

func nameTaken(err error, name string) error {
	if errors.Is(err, domain.ErrConflict) {
		return domain.NewError(domain.E_CONFLICT, "the name %q is taken", name)
	}
	return err
}

func cleanWorkdir(workdir string) (string, error) {
	if workdir == "" {
		return "", nil
	}
	if !filepath.IsAbs(workdir) {
		return "", domain.NewError(domain.E_INVALID, "the workdir %q must be an absolute path", workdir)
	}
	return filepath.Clean(workdir), nil
}

// localWorkdir keeps a workdir from elsewhere only when it exists here too.
func (e *Engine) localWorkdir(workdir string) string {
	clean, err := cleanWorkdir(workdir)
	if err != nil || clean == "" || e.cfg.Git == nil || e.cfg.Git.Inspect(clean).Missing {
		return ""
	}
	return clean
}

func (e *Engine) infos(ctx context.Context, sessions []domain.Session) []ports.SessionInfo {
	infos := make([]ports.SessionInfo, len(sessions))
	for i, session := range sessions {
		infos[i] = e.info(ctx, session)
	}
	return infos
}

func (e *Engine) info(ctx context.Context, session domain.Session) ports.SessionInfo {
	e.mu.Lock()
	s := e.slots[session.SessionID]
	e.mu.Unlock()
	if session.Status == domain.StatusActive || session.Status == "" {
		session.Status = domain.StatusIdle
	}
	if s != nil {
		active, viewers, liveSchema, liveHash := s.status()
		if active {
			session.Status, session.Error = domain.StatusActive, ""
			if liveSchema != "" {
				session.Schema = liveSchema
			}
			if liveHash != "" {
				session.Hash = liveHash
			}
		}
		session.Viewers = viewers
	}
	return ports.SessionInfo{Session: session, CanUndo: e.canUndo(ctx, session.SessionID)}
}

// canUndo remembers its answer, because only the engine makes snapshots and none of them ever leaves a session empty.
func (e *Engine) canUndo(ctx context.Context, sessionID string) bool {
	e.mu.Lock()
	can, known := e.undoable[sessionID]
	e.mu.Unlock()
	if known {
		return can
	}
	snapshots, err := e.cfg.Store.ListSnapshots(ctx, sessionID)
	if err != nil {
		return false
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if !e.undoable[sessionID] { // a snapshot may have come since
		e.undoable[sessionID] = len(snapshots) > 0
	}
	return e.undoable[sessionID]
}

func (e *Engine) hasSnapshot(sessionID string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.undoable[sessionID] = true
}
