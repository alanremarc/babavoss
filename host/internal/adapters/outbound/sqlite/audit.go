// The events and journals tables: what happened in sessions, and what agents noted about it.
package sqlite

import (
	"context"
	"database/sql"
	"fmt"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

const eventColumns = `ts, kind, session_id, session_name, skill, workdir, actor, gen, gen_before, gen_after, route, action,
	status, summary, reason, call_name, label, unnamed, target, cause_actor, cause_op, outcome, from_status, to_status,
	prng_seed, view_bytes, diff_bytes, latency_ms`

func scanEvent(row scanner) (domain.AuditEvent, error) {
	var e domain.AuditEvent
	err := row.Scan(&e.ID, timeColumn{&e.TS}, &e.Kind, &e.SessionID, &e.SessionName, &e.Skill, &e.Workdir, &e.Actor,
		&e.Gen, &e.GenBefore, &e.GenAfter, &e.Route, &e.Action, &e.Status, &e.Summary, &e.Reason, &e.CallName, &e.Label,
		&e.Unnamed, &e.Target, &e.CauseActor, &e.CauseOp, &e.Outcome, &e.FromStatus, &e.ToStatus, &e.PRNGSeed,
		&e.ViewBytes, &e.DiffBytes, &e.LatencyMS)
	return e, err
}

// execer is the write pool or a transaction.
type execer interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
}

func insertEvent(ctx context.Context, x execer, e domain.AuditEvent) (int64, error) {
	result, err := x.ExecContext(ctx, `INSERT INTO events (`+eventColumns+`)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		formatTime(e.TS), e.Kind, e.SessionID, e.SessionName, e.Skill, e.Workdir, e.Actor,
		e.Gen, e.GenBefore, e.GenAfter, e.Route, e.Action, e.Status, e.Summary, e.Reason, e.CallName, e.Label,
		e.Unnamed, e.Target, e.CauseActor, e.CauseOp, e.Outcome, e.FromStatus, e.ToStatus, e.PRNGSeed,
		e.ViewBytes, e.DiffBytes, e.LatencyMS)
	if err != nil {
		return 0, fmt.Errorf("append event: %w", err)
	}
	return result.LastInsertId()
}

func (s *Store) AppendEvent(ctx context.Context, event domain.AuditEvent) (int64, error) {
	return insertEvent(ctx, s.write, event)
}

func (s *Store) QueryEvents(ctx context.Context, filter domain.EventFilter) ([]domain.AuditEvent, error) {
	var c conditions
	c.equal("session_id", filter.SessionID)
	c.equal("skill", filter.Skill)
	c.equal("workdir", filter.Workdir)
	c.equal("kind", string(filter.Kind))
	c.equal("actor", filter.Actor)
	if filter.UnnamedOnly {
		c.add("unnamed = 1")
	}
	if filter.BeforeID > 0 {
		c.add("id < ?", filter.BeforeID)
	}
	return queryAll(ctx, s.read, scanEvent, `SELECT id, `+eventColumns+` FROM events`+c.where()+` ORDER BY id DESC LIMIT ?`,
		append(c.args, sqlLimit(filter.Limit))...)
}

func (s *Store) LatestEventID(ctx context.Context, sessionID string) (int64, error) {
	var id int64
	err := s.read.QueryRowContext(ctx, `SELECT coalesce(max(id), 0) FROM events WHERE session_id = ?`, sessionID).Scan(&id)
	return id, err
}

func scanJournal(row scanner) (domain.JournalEntry, error) {
	var e domain.JournalEntry
	err := row.Scan(&e.ID, timeColumn{&e.TS}, &e.Skill, &e.Workdir, &e.SessionID, &e.Gen, &e.Hash, &e.AfterEventID, &e.Text)
	return e, err
}

func (s *Store) AppendJournal(ctx context.Context, e domain.JournalEntry) (int64, error) {
	result, err := s.write.ExecContext(ctx, `INSERT INTO journals (ts, skill, workdir, session_id, gen, hash,
		after_event_id, text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		formatTime(e.TS), e.Skill, e.Workdir, e.SessionID, e.Gen, e.Hash, e.AfterEventID, e.Text)
	if err != nil {
		return 0, fmt.Errorf("append journal entry: %w", err)
	}
	return result.LastInsertId()
}

func (s *Store) QueryJournals(ctx context.Context, filter domain.JournalFilter, currentHashes map[string]string) ([]domain.JournalEntry, error) {
	var c conditions
	c.equal("skill", filter.Skill)
	c.equal("workdir", filter.Workdir)
	c.equal("session_id", filter.SessionID)
	entries, err := queryAll(ctx, s.read, scanJournal, `SELECT id, ts, skill, workdir, session_id, gen, hash, after_event_id, text
		FROM journals`+c.where()+` ORDER BY id DESC LIMIT ?`, append(c.args, sqlLimit(filter.Limit))...)
	for i := range entries {
		entry := &entries[i]
		current := currentHashes[entry.Skill]
		entry.Stale = entry.Hash != "" && current != "" && current != entry.Hash
	}
	return entries, err
}
