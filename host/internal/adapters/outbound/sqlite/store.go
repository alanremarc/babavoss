// Package sqlite keeps sessions, snapshots, events, and journals in babavoss.db. This file opens it and runs its writes.
package sqlite

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
	"github.com/ncruces/go-sqlite3"
	"github.com/ncruces/go-sqlite3/driver"
	"github.com/ncruces/go-sqlite3/ext/fts5"
)

var _ ports.Store = (*Store)(nil)

const maxReaders = 4

// Store is one open database. SQLite takes one writer at a time, so all writes go through a single connection and wait for
// it in Go, where a context can end the wait. Readers have their own connections, which WAL lets run beside a write.
type Store struct {
	write *sql.DB
	read  *sql.DB
}

// Open opens the database at dbPath, and makes it and its directory when they do not exist.
func Open(dbPath string) (*Store, error) {
	path, err := filepath.Abs(dbPath)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", dbPath, err)
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, fmt.Errorf("open %s: %w", dbPath, err)
	}

	write, err := openPool(path, 1, `
		PRAGMA busy_timeout = 5000;
		PRAGMA journal_mode = WAL;
		PRAGMA synchronous = NORMAL;
		PRAGMA foreign_keys = ON;`)
	if err != nil {
		return nil, fmt.Errorf("open %s: %w", dbPath, err)
	}
	read, err := openPool(path, maxReaders, `
		PRAGMA busy_timeout = 5000;
		PRAGMA foreign_keys = ON;
		PRAGMA query_only = ON;`)
	if err != nil {
		return nil, errors.Join(fmt.Errorf("open %s: %w", dbPath, err), write.Close())
	}

	store := &Store{write: write, read: read}
	err = store.inTx(context.Background(), func(tx *sql.Tx) error {
		if _, err := tx.Exec(schema); err != nil {
			return err
		}
		return addLaterColumns(tx)
	})
	if err != nil {
		return nil, errors.Join(fmt.Errorf("open %s: %w", dbPath, err), store.Close())
	}
	return store, nil
}

func addLaterColumns(tx *sql.Tx) error {
	for _, column := range laterColumns {
		var has bool
		err := tx.QueryRow(`SELECT count(*) > 0 FROM pragma_table_info('sessions') WHERE name = ?`, column).Scan(&has)
		if err != nil {
			return err
		}
		if !has {
			if _, err := tx.Exec(`ALTER TABLE sessions ADD COLUMN ` + column + ` TEXT NOT NULL DEFAULT ''`); err != nil {
				return err
			}
		}
	}
	return nil
}

// openPool opens lazily: the first use of each connection adds FTS5 to it and runs the pragmas.
func openPool(path string, size int, pragmas string) (*sql.DB, error) {
	pool, err := driver.Open(path, func(conn *sqlite3.Conn) error {
		if err := fts5.Register(conn); err != nil {
			return err
		}
		return conn.Exec(pragmas)
	})
	if err != nil {
		return nil, err
	}
	pool.SetMaxOpenConns(size)
	pool.SetMaxIdleConns(size)
	return pool, nil
}

// Close closes the writer last, so that it folds the WAL back into the database.
func (s *Store) Close() error {
	return errors.Join(s.read.Close(), s.write.Close())
}

// inTx runs work in one immediate transaction. An error rolls all of it back.
func (s *Store) inTx(ctx context.Context, work func(tx *sql.Tx) error) error {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback() // does nothing after a commit
	if err := work(tx); err != nil {
		return err
	}
	return tx.Commit()
}

// querier is a pool or a transaction.
type querier interface {
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// scanner is one row of a result.
type scanner interface {
	Scan(dest ...any) error
}

// queryAll reads every row. It returns an empty slice, not nil, when there are none.
func queryAll[T any](ctx context.Context, q querier, scan func(scanner) (T, error), query string, args ...any) ([]T, error) {
	rows, err := q.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	all := []T{}
	for rows.Next() {
		item, err := scan(rows)
		if err != nil {
			return nil, err
		}
		all = append(all, item)
	}
	return all, rows.Err()
}

// conditions collects the parts of a WHERE clause.
type conditions struct {
	parts []string
	args  []any
}

func (c *conditions) add(part string, args ...any) {
	c.parts = append(c.parts, part)
	c.args = append(c.args, args...)
}

// equal filters by a column unless the value is empty.
func (c *conditions) equal(column, value string) {
	if value != "" {
		c.add(column+" = ?", value)
	}
}

func (c *conditions) where() string {
	if len(c.parts) == 0 {
		return ""
	}
	return " WHERE " + strings.Join(c.parts, " AND ")
}

// sqlLimit turns "no limit" into the -1 that SQLite reads that way.
func sqlLimit(limit int) int {
	if limit <= 0 {
		return -1
	}
	return limit
}

// timeLayout is RFC3339Nano with all nine digits, so that times in UTC sort as text.
const timeLayout = "2006-01-02T15:04:05.000000000Z07:00"

func formatTime(t time.Time) string {
	return t.UTC().Format(timeLayout)
}

// timeColumn scans a stored time into the time it points to.
type timeColumn struct{ to *time.Time }

func (c timeColumn) Scan(value any) error {
	text, ok := value.(string)
	if !ok {
		return fmt.Errorf("a time is stored as text, not %T", value)
	}
	parsed, err := time.Parse(time.RFC3339Nano, text)
	*c.to = parsed.UTC()
	return err
}

// stateText is the text a state is stored as.
func stateText(state []byte) string {
	if len(state) == 0 {
		return "null"
	}
	return string(state)
}

func sessionNotFound(ref string) error {
	return domain.NewError(domain.E_NOT_FOUND, "there is no session %q", ref)
}
