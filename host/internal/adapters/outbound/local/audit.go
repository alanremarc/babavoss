// Project-scoped invocation history and transactional count limits share the private database.
package local

import (
	"encoding/json"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

const scopeFilter = `kind='invocation' AND (json_extract(value,'$.Scope')=? OR json_extract(value,'$.Scope') GLOB ?)`
const newest = " ORDER BY stamp DESC,rowid DESC"
const historyLimit = "SELECT COALESCE((SELECT CAST(value AS INTEGER) FROM personal WHERE kind='retention' AND name=?),1000)"

func (s *Store) record(e domain.Invocation) error {
	scope, _, _ := strings.Cut(e.Scope, "@")
	data, err := json.Marshal(e)
	if err != nil {
		return err
	}
	return s.saveAndTrim("invocation", e.ID, string(data), scope)
}

func (s *Store) retain(scope string, limit int) error {
	if limit < 100 || limit > 2000 {
		return domain.ErrInvalidInput
	}
	return s.saveAndTrim("retention", scope, limit, scope)
}

func (s *Store) saveAndTrim(kind, key string, value any, scope string) error {
	tx, err := s.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec("INSERT OR REPLACE INTO personal VALUES (?,?,?,?)", kind, key, value, time.Now().UnixMilli()); err != nil {
		return err
	}
	_, err = tx.Exec("DELETE FROM personal WHERE rowid IN (SELECT rowid FROM personal WHERE "+scopeFilter+newest+" LIMIT -1 OFFSET ("+historyLimit+"))", scope, scope+"@*", scope)
	if err != nil {
		return err
	}
	return tx.Commit()
}

type history struct {
	Limit int                 `json:"limit"`
	Items []domain.Invocation `json:"items"`
}

func (s *Store) history(scope, exclude string) (history, error) {
	h := history{Items: []domain.Invocation{}}
	tx, err := s.Begin()
	if err != nil {
		return h, err
	}
	defer tx.Rollback()
	if err = tx.QueryRow(historyLimit, scope).Scan(&h.Limit); err != nil {
		return h, err
	}
	rows, err := tx.Query("SELECT value FROM personal WHERE "+scopeFilter+" AND name<>?"+newest+" LIMIT ?", scope, scope+"@*", exclude, h.Limit)
	if err != nil {
		return h, err
	}
	defer rows.Close()
	for rows.Next() {
		var raw string
		var item domain.Invocation
		if err = rows.Scan(&raw); err != nil {
			return h, err
		}
		if err = json.Unmarshal([]byte(raw), &item); err != nil {
			return h, err
		}
		h.Items = append(h.Items, item)
	}
	return h, rows.Err()
}
