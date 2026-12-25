// Full-text search over sessions, for whatever a person types.
package sqlite

import (
	"context"
	"strings"
	"unicode"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

const defaultSearchLimit = 50

func (s *Store) SearchSessions(ctx context.Context, query string, limit int) ([]domain.Session, error) {
	match := ftsQuery(query)
	if match == "" {
		return []domain.Session{}, nil
	}
	if limit <= 0 {
		limit = defaultSearchLimit
	}
	return queryAll(ctx, s.read, scanSession, `SELECT `+sessionColumns+`
		FROM sessions_fts JOIN sessions s ON s.session_id = sessions_fts.session_id
		WHERE sessions_fts MATCH ? AND s.deleted_at = '' ORDER BY bm25(sessions_fts), s.updated_at DESC LIMIT ?`, match, limit)
}

// ftsQuery asks for sessions that have every typed word, or a word that starts with it. Each word is a quoted FTS5 string,
// in which no character has a meaning but the quote. Words without a letter or digit match nothing and are left out, and
// control characters separate words, because FTS5 would end the query at a NUL.
func ftsQuery(typed string) string {
	var phrases []string
	for _, word := range strings.FieldsFunc(typed, func(r rune) bool { return unicode.IsSpace(r) || unicode.IsControl(r) }) {
		if strings.ContainsFunc(word, func(r rune) bool { return unicode.IsLetter(r) || unicode.IsNumber(r) }) {
			phrases = append(phrases, `"`+strings.ReplaceAll(word, `"`, `""`)+`"*`)
		}
	}
	return strings.Join(phrases, " ")
}
