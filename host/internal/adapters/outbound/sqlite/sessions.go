// The sessions table: finding, making, changing, forking, and deleting sessions.
package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
	"github.com/ncruces/go-sqlite3"
)

const sessionColumns = `s.session_id, s.name, s.title, s.skill, s.source, s.schema, s.hash, s.gen, s.route, s.workdir,
	s.error, s.state, s.created_at, s.updated_at`

func scanSession(row scanner) (domain.Session, error) {
	var s domain.Session
	err := row.Scan(&s.SessionID, &s.Name, &s.Title, &s.Skill, &s.Source, &s.Schema, &s.Hash, &s.Gen, &s.Route, &s.Workdir,
		&s.Error, (*[]byte)(&s.State), timeColumn{&s.CreatedAt}, timeColumn{&s.UpdatedAt})
	s.Status = domain.StatusIdle
	if s.Error != "" {
		s.Status = domain.StatusError
	}
	return s, err
}

// findSession resolves a ref. A session's own id goes before another session's name.
func findSession(ctx context.Context, q querier, ref string) (*domain.Session, error) {
	session, err := scanSession(q.QueryRowContext(ctx, `SELECT `+sessionColumns+` FROM sessions s
		WHERE s.session_id = ?1 OR s.name = ?1 COLLATE NOCASE
		ORDER BY s.session_id = ?1 DESC LIMIT 1`, ref))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, sessionNotFound(ref)
	}
	if err != nil {
		return nil, fmt.Errorf("read session %q: %w", ref, err)
	}
	return &session, nil
}

func insertSession(ctx context.Context, tx *sql.Tx, s domain.Session) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO sessions (session_id, name, title, skill, source, schema, hash, gen, route,
		workdir, error, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		s.SessionID, s.Name, s.Title, s.Skill, s.Source, s.Schema, s.Hash, s.Gen, routeOrDefault(s.Route),
		s.Workdir, s.Error, stateText(s.State), formatTime(s.CreatedAt), formatTime(s.UpdatedAt))
	return conflictOr(err, s.SessionID, s.Name)
}

// conflictOr turns a broken uniqueness into the domain's conflict.
func conflictOr(err error, sessionID, name string) error {
	switch {
	case errors.Is(err, sqlite3.CONSTRAINT_PRIMARYKEY):
		return domain.NewError(domain.E_CONFLICT, "the session id %q is taken", sessionID)
	case errors.Is(err, sqlite3.CONSTRAINT_UNIQUE):
		return domain.NewError(domain.E_CONFLICT, "the session name %q is taken", name)
	case err != nil:
		return fmt.Errorf("save session %q: %w", name, err)
	}
	return nil
}

func routeOrDefault(route string) string {
	if route == "" {
		return domain.DefaultRoute
	}
	return route
}

func (s *Store) CreateSession(ctx context.Context, session domain.Session) error {
	return s.inTx(ctx, func(tx *sql.Tx) error { return insertSession(ctx, tx, session) })
}

func (s *Store) GetSession(ctx context.Context, ref string) (*domain.Session, error) {
	return findSession(ctx, s.read, ref)
}

func (s *Store) ListSessions(ctx context.Context, filter ports.ListSessionsFilter) ([]domain.Session, error) {
	var c conditions
	c.equal("s.skill", filter.Skill)
	c.equal("s.workdir", filter.Workdir)
	return queryAll(ctx, s.read, scanSession, `SELECT `+sessionColumns+` FROM sessions s`+c.where()+`
		ORDER BY s.updated_at DESC, s.session_id LIMIT ?`, append(c.args, sqlLimit(filter.Limit))...)
}

func (s *Store) CommitMutation(ctx context.Context, commit ports.MutationCommit) error {
	session := commit.Session
	return s.inTx(ctx, func(tx *sql.Tx) error {
		var gen int
		err := tx.QueryRowContext(ctx, `SELECT gen FROM sessions WHERE session_id = ?`, session.SessionID).Scan(&gen)
		if errors.Is(err, sql.ErrNoRows) {
			return sessionNotFound(session.SessionID)
		}
		if err != nil {
			return fmt.Errorf("commit session %q: %w", session.SessionID, err)
		}
		if gen != commit.ExpectedGen {
			return domain.NewError(domain.E_CONFLICT, "the session is at gen %d, not %d", gen, commit.ExpectedGen)
		}

		_, err = tx.ExecContext(ctx, `UPDATE sessions SET title = ?, source = ?, schema = ?, hash = ?, gen = ?, route = ?,
			state = ?, updated_at = ?, error = '' WHERE session_id = ?`,
			session.Title, session.Source, session.Schema, session.Hash, session.Gen, routeOrDefault(session.Route),
			stateText(session.State), formatTime(session.UpdatedAt), session.SessionID)
		if err != nil {
			return fmt.Errorf("commit session %q: %w", session.SessionID, err)
		}
		if commit.Snapshot != nil {
			if err := insertSnapshot(ctx, tx, session.SessionID, *commit.Snapshot); err != nil {
				return err
			}
		}
		if commit.Event != nil {
			if _, err := insertEvent(ctx, tx, *commit.Event); err != nil {
				return err
			}
		}
		return nil
	})
}

// UpdateSessionMeta leaves updated_at as it is, so that what is synced while a session is read never reorders the list.
func (s *Store) UpdateSessionMeta(ctx context.Context, sessionID string, patch ports.SessionMetaPatch, now time.Time) error {
	_ = now
	return s.updateOne(ctx, sessionID, `UPDATE sessions SET title = coalesce(?, title), source = coalesce(?, source),
		workdir = coalesce(?, workdir), route = coalesce(?, route) WHERE session_id = ?`,
		patch.Title, patch.Source, patch.Workdir, patch.Route, sessionID)
}

// SetSessionError leaves updated_at as it is, so that a failed wake never reorders the list.
func (s *Store) SetSessionError(ctx context.Context, sessionID, message string, now time.Time) error {
	_ = now
	return s.updateOne(ctx, sessionID, `UPDATE sessions SET error = ? WHERE session_id = ?`, message, sessionID)
}

// updateOne runs an update of one session, and fails when there is no such session.
func (s *Store) updateOne(ctx context.Context, sessionID, query string, args ...any) error {
	result, err := s.write.ExecContext(ctx, query, args...)
	if err != nil {
		return fmt.Errorf("update session %q: %w", sessionID, err)
	}
	changed, err := result.RowsAffected()
	if err == nil && changed == 0 {
		return sessionNotFound(sessionID)
	}
	return err
}

func (s *Store) RenameSession(ctx context.Context, ref, name string, now time.Time) (*domain.Session, error) {
	name, err := domain.NormalizeSessionName(name)
	if err != nil {
		return nil, err
	}
	var renamed *domain.Session
	err = s.inTx(ctx, func(tx *sql.Tx) error {
		session, err := findSession(ctx, tx, ref)
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, `UPDATE sessions SET name = ?, updated_at = ? WHERE session_id = ?`,
			name, formatTime(now), session.SessionID)
		if err != nil {
			return conflictOr(err, session.SessionID, name)
		}
		renamed, err = findSession(ctx, tx, session.SessionID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return renamed, nil
}

func (s *Store) DeleteSession(ctx context.Context, ref string) error {
	return s.inTx(ctx, func(tx *sql.Tx) error {
		session, err := findSession(ctx, tx, ref)
		if err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, `DELETE FROM sessions WHERE session_id = ?`, session.SessionID); err != nil {
			return fmt.Errorf("delete session %q: %w", ref, err)
		}
		return nil
	})
}

func (s *Store) ForkSession(ctx context.Context, ref string, snapshotGen *int, newID, newName string, now time.Time) (*domain.Session, error) {
	name, err := domain.NormalizeSessionName(newName)
	if err != nil {
		return nil, err
	}
	var fork *domain.Session
	err = s.inTx(ctx, func(tx *sql.Tx) error {
		copied, err := findSession(ctx, tx, ref)
		if err != nil {
			return err
		}
		if snapshotGen != nil {
			snapshot, err := findSnapshot(ctx, tx, copied.SessionID, *snapshotGen)
			if err != nil {
				return err
			}
			copied.Schema, copied.Hash, copied.Gen, copied.State = snapshot.Schema, snapshot.Hash, snapshot.Gen, snapshot.State
			copied.Title = "" // it tells of the live state; the program gives one when the fork wakes
		}
		copied.SessionID, copied.Name, copied.Error = newID, name, ""
		copied.CreatedAt, copied.UpdatedAt = now, now
		if err := insertSession(ctx, tx, *copied); err != nil {
			return err
		}
		fork, err = findSession(ctx, tx, newID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return fork, nil
}
