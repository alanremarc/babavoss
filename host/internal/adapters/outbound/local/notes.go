// Agents leave feedback notes beside the invocation history. A closed note stays on record.
package local

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

const (
	noteLength = 600
	noteLimit  = 500
)

type note struct {
	ID     string    `json:"id"`
	Scope  string    `json:"scope"`
	Thread string    `json:"thread"`
	Text   string    `json:"text"`
	At     time.Time `json:"at"`
	Closed bool      `json:"closed"`
}

type titledNote struct {
	note
	Title string `json:"title"`
}

func (s *Store) leaveNote(scope string, input json.RawMessage) error {
	var in struct{ Text, Thread string }
	if json.Unmarshal(input, &in) != nil {
		return domain.ErrInvalidInput
	}
	in.Text = strings.TrimSpace(in.Text)
	if in.Text == "" || utf8.RuneCountInString(in.Text) > noteLength || len(in.Thread) > 128 {
		return domain.ErrInvalidInput
	}
	id := rand.Text()
	return s.Save("note", id, note{ID: id, Scope: scope, Thread: in.Thread, Text: in.Text, At: time.Now().UTC()})
}

func (s *Store) closeNote(scope string, input json.RawMessage) error {
	var in struct{ ID string }
	if json.Unmarshal(input, &in) != nil {
		return domain.ErrInvalidInput
	}
	result, err := s.Exec("UPDATE personal SET value=json_set(value,'$.closed',json('true')) WHERE kind='note' AND name=? AND json_extract(value,'$.scope')=?", in.ID, scope)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count == 0 {
		return errors.Join(domain.ErrInvalidInput, err)
	}
	return nil
}

func (s *Store) notes(ctx context.Context, scope string, threads Threads) ([]titledNote, error) {
	rows, err := s.QueryContext(ctx, "SELECT value FROM personal WHERE kind='note' AND json_extract(value,'$.scope')=?"+newest+" LIMIT ?", scope, noteLimit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	list := []titledNote{}
	for rows.Next() {
		var raw string
		var item titledNote
		if err = rows.Scan(&raw); err != nil {
			return nil, err
		}
		if err = json.Unmarshal([]byte(raw), &item.note); err != nil {
			return nil, err
		}
		list = append(list, item)
	}
	if err = rows.Err(); err != nil || len(list) == 0 {
		return list, err
	}
	// Notes read fine without T3 Code. Only the names of their threads come from there.
	if db, err := threads.open(); err == nil {
		defer db.Close()
		known := map[string]string{"": ""}
		for i, item := range list {
			if _, ok := known[item.Thread]; !ok {
				known[item.Thread] = threads.title(ctx, db, item.Thread)
			}
			list[i].Title = known[item.Thread]
		}
	}
	return list, nil
}
