// The snapshots table: the newest saved states of each session.
package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"fmt"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

const snapshotQuery = `SELECT session_id, gen, schema, hash, reason, state, created_at FROM snapshots`

func scanSnapshot(row scanner) (domain.Snapshot, error) {
	var s domain.Snapshot
	err := row.Scan(&s.SessionID, &s.Gen, &s.Schema, &s.Hash, &s.Reason, (*[]byte)(&s.State), timeColumn{&s.CreatedAt})
	return s, err
}

func findSnapshot(ctx context.Context, q querier, sessionID string, gen int) (*domain.Snapshot, error) {
	snapshot, err := scanSnapshot(q.QueryRowContext(ctx,
		snapshotQuery+` WHERE session_id = ? AND gen = ? ORDER BY id DESC LIMIT 1`, sessionID, gen))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, domain.NewError(domain.E_NOT_FOUND, "the session has no snapshot at gen %d", gen)
	}
	if err != nil {
		return nil, fmt.Errorf("read snapshot %d of session %q: %w", gen, sessionID, err)
	}
	return &snapshot, nil
}

// insertSnapshot keeps a snapshot and drops the oldest ones beyond the limit.
func insertSnapshot(ctx context.Context, tx *sql.Tx, sessionID string, s domain.Snapshot) error {
	_, err := tx.ExecContext(ctx, `INSERT INTO snapshots (session_id, gen, schema, hash, reason, state, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?)`,
		sessionID, s.Gen, s.Schema, s.Hash, s.Reason, stateText(s.State), formatTime(s.CreatedAt))
	if err == nil {
		_, err = tx.ExecContext(ctx, `DELETE FROM snapshots WHERE id IN (
			SELECT id FROM snapshots WHERE session_id = ? ORDER BY gen DESC, id DESC LIMIT -1 OFFSET ?)`,
			sessionID, domain.MaxSnapshotsPerSession)
	}
	if err != nil {
		return fmt.Errorf("save snapshot of session %q: %w", sessionID, err)
	}
	return nil
}

func (s *Store) ListSnapshots(ctx context.Context, sessionID string) ([]domain.Snapshot, error) {
	return queryAll(ctx, s.read, scanSnapshot, snapshotQuery+` WHERE session_id = ? ORDER BY gen DESC, id DESC`, sessionID)
}

func (s *Store) GetSnapshot(ctx context.Context, sessionID string, gen int) (*domain.Snapshot, error) {
	return findSnapshot(ctx, s.read, sessionID, gen)
}
