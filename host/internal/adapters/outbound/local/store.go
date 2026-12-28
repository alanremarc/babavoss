// Package local stores personal HUD records separately from work resources.
package local

import (
	"database/sql"
	"encoding/json"
	"errors"
	"time"

	"github.com/ncruces/go-sqlite3/driver"
)

type Store struct{ *sql.DB }

func Open(path string) (*Store, error) {
	db, e := driver.Open(path)
	if e != nil {
		return nil, e
	}
	db.SetMaxOpenConns(1)
	_, e = db.Exec("CREATE TABLE IF NOT EXISTS personal(kind TEXT, name TEXT, value TEXT NOT NULL, stamp INTEGER, PRIMARY KEY(kind,name))")
	if e != nil {
		db.Close()
		return nil, e
	}
	if _, e = db.Exec("CREATE TABLE IF NOT EXISTS browser_grants(digest TEXT PRIMARY KEY, expires INTEGER NOT NULL)"); e != nil {
		db.Close()
		return nil, e
	}
	return &Store{db}, nil
}

func (s *Store) Save(kind, key string, v any) error {
	data, e := json.Marshal(v)
	if e != nil {
		return e
	}
	_, e = s.Exec("INSERT OR REPLACE INTO personal VALUES(?,?,?,?)", kind, key, string(data), time.Now().UnixMilli())
	if e == nil && kind == "visit" {
		_, e = s.Exec("DELETE FROM personal WHERE kind='visit' AND rowid NOT IN (SELECT rowid FROM personal WHERE kind='visit' ORDER BY stamp DESC LIMIT 100)")
	}
	return e
}

func (s *Store) Read(kind, key string) (json.RawMessage, error) {
	var v string
	e := s.QueryRow("SELECT value FROM personal WHERE kind=? AND name=?", kind, key).Scan(&v)
	if errors.Is(e, sql.ErrNoRows) {
		return json.RawMessage("null"), nil
	}
	return json.RawMessage(v), e
}

func (s *Store) Remove(kind, key string) error {
	if kind == "bookmark" {
		_, e := s.Exec("DELETE FROM personal WHERE kind IN ('bookmark','observation','seen','stale') AND name=?", key)
		return e
	}
	_, e := s.Exec("DELETE FROM personal WHERE kind=? AND name=?", kind, key)
	return e
}

func (s *Store) Library() (any, error) {
	rows, e := s.Query("SELECT kind,name,value,stamp FROM personal WHERE kind NOT LIKE 'storage/%' ORDER BY stamp DESC")
	if e != nil {
		return nil, e
	}
	defer rows.Close()
	data := []map[string]any{}
	for rows.Next() {
		var kind, name, v string
		var stamp int64
		if e := rows.Scan(&kind, &name, &v, &stamp); e != nil {
			return nil, e
		}
		data = append(data, map[string]any{"kind": kind, "key": name, "value": json.RawMessage(v), "stamp": stamp})
	}
	return data, rows.Err()
}

// Grant digests are never returned by Library.
func (s *Store) Remember(digest string, expires int64) error {
	if _, err := s.Exec("DELETE FROM browser_grants WHERE expires<=?", time.Now().Unix()); err != nil {
		return err
	}
	_, err := s.Exec("INSERT INTO browser_grants (digest,expires) VALUES (?,?)", digest, expires)
	return err
}

func (s *Store) Remembered(digest string, now int64) bool {
	var exists bool
	err := s.QueryRow("SELECT EXISTS(SELECT 1 FROM browser_grants WHERE digest=? AND expires>?)", digest, now).Scan(&exists)
	return err == nil && exists
}

func (s *Store) Forget(digest string) error {
	_, err := s.Exec("DELETE FROM browser_grants WHERE digest=?", digest)
	return err
}
