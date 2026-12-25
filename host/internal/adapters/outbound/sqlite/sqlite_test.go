// Tests for the SQLite store, each against its own database file.
package sqlite

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

var (
	ctx = context.Background()
	t0  = time.Date(2026, 3, 4, 5, 6, 7, 123456789, time.UTC)
)

func after(seconds int) time.Time { return t0.Add(time.Duration(seconds) * time.Second) }

func open(t *testing.T) *Store {
	t.Helper()
	store, err := Open(filepath.Join(t.TempDir(), "state", "babavoss.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := store.Close(); err != nil {
			t.Error(err)
		}
	})
	return store
}

func sample(id, name string) domain.Session {
	return domain.Session{
		SessionID: id, Name: name, Title: "Auth flow", Skill: "canvas", Source: "github:o/r/skills/canvas",
		Schema: "canvas/2", Hash: "h1", Gen: 3, Route: "/board", Workdir: "/work/app", Status: domain.StatusIdle,
		State: json.RawMessage(`{"nodes":[{"label":"Checkout"}]}`), CreatedAt: t0, UpdatedAt: t0,
	}
}

func create(t *testing.T, store *Store, sessions ...domain.Session) {
	t.Helper()
	for _, session := range sessions {
		must(t, store.CreateSession(ctx, session))
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func get(t *testing.T, store *Store, ref string) domain.Session {
	t.Helper()
	session, err := store.GetSession(ctx, ref)
	must(t, err)
	return *session
}

func wantError(t *testing.T, err error, want *domain.Error) {
	t.Helper()
	if !errors.Is(err, want) {
		t.Fatalf("got %v, want %s", err, want.Code)
	}
}

func names(sessions []domain.Session) []string {
	all := []string{}
	for _, session := range sessions {
		all = append(all, session.Name)
	}
	return all
}

func wantNames(t *testing.T, sessions []domain.Session, err error, want ...string) {
	t.Helper()
	must(t, err)
	if sessions == nil {
		t.Fatal("got a nil slice")
	}
	if got := names(sessions); !slices.Equal(got, want) {
		t.Fatalf("got %q, want %q", got, want)
	}
}

func TestOpen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "a dir?x=1#%20", "babavoss.db")
	store, err := Open(path)
	must(t, err)
	dir, err := os.Stat(filepath.Dir(path))
	must(t, err)
	if dir.Mode().Perm() != 0o700 {
		t.Errorf("the directory has mode %o", dir.Mode().Perm())
	}
	for pragma, want := range map[string]string{"journal_mode": "wal", "synchronous": "1", "foreign_keys": "1", "busy_timeout": "5000"} {
		var got string
		must(t, store.write.QueryRow("PRAGMA "+pragma).Scan(&got))
		if got != want {
			t.Errorf("%s is %s, want %s", pragma, got, want)
		}
	}
	create(t, store, sample("s1", "ada"))
	must(t, store.Close())

	store, err = Open(path)
	must(t, err)
	defer store.Close()
	if got := get(t, store, "ada"); !reflect.DeepEqual(got, sample("s1", "ada")) {
		t.Errorf("after reopening: %+v", got)
	}
}

func TestOpenFails(t *testing.T) {
	file := filepath.Join(t.TempDir(), "file")
	must(t, os.WriteFile(file, []byte("this is no database, and long enough to be read as a header of one"), 0o600))
	for _, path := range []string{file, filepath.Join(file, "babavoss.db")} {
		if store, err := Open(path); err == nil {
			store.Close()
			t.Errorf("%s opened", path)
		}
	}
}

func TestSessionRoundTrip(t *testing.T) {
	store := open(t)
	session := sample("s1", "ada")
	session.CreatedAt = t0.In(time.FixedZone("", 7200))
	session.Status, session.Viewers = domain.StatusActive, 4 // the VM's, not the store's
	create(t, store, session, domain.Session{SessionID: "s2", Name: "bare", Skill: "canvas"})

	if got := get(t, store, "s1"); !reflect.DeepEqual(got, sample("s1", "ada")) {
		t.Errorf("got %+v", got)
	}
	bare := get(t, store, "bare")
	if string(bare.State) != "null" || bare.Route != domain.DefaultRoute || !bare.CreatedAt.IsZero() {
		t.Errorf("got %+v", bare)
	}
}

func TestRefs(t *testing.T) {
	store := open(t)
	create(t, store, sample("s1", "Ada"), sample("s2", "s1"))
	for _, ref := range []string{"s1", "ada", "ADA"} {
		if got := get(t, store, ref); got.SessionID != "s1" {
			t.Errorf("%q found %s", ref, got.SessionID)
		}
	}
	for _, ref := range []string{"", "nobody", "ad", "%"} {
		_, err := store.GetSession(ctx, ref)
		wantError(t, err, domain.ErrNotFound)
	}
	wantError(t, store.CreateSession(ctx, sample("s3", "aDA")), domain.ErrConflict)
	wantError(t, store.CreateSession(ctx, sample("s1", "other")), domain.ErrConflict)
}

func TestListSessions(t *testing.T) {
	store := open(t)
	sessions, err := store.ListSessions(ctx, ports.ListSessionsFilter{})
	wantNames(t, sessions, err)

	// A whole second sorts before its own fractions.
	whole, fraction, other := sample("s1", "whole"), sample("s2", "fraction"), sample("s3", "other")
	whole.UpdatedAt = t0.Truncate(time.Second)
	fraction.UpdatedAt = whole.UpdatedAt.Add(500 * time.Millisecond)
	other.UpdatedAt, other.Skill, other.Workdir = after(9), "notes", "/work/other"
	create(t, store, fraction, whole, other)

	for _, c := range []struct {
		filter ports.ListSessionsFilter
		want   []string
	}{
		{ports.ListSessionsFilter{}, []string{"other", "fraction", "whole"}},
		{ports.ListSessionsFilter{Limit: 1}, []string{"other"}},
		{ports.ListSessionsFilter{Skill: "canvas"}, []string{"fraction", "whole"}},
		{ports.ListSessionsFilter{Workdir: "/work/other"}, []string{"other"}},
		{ports.ListSessionsFilter{Workdir: "/work/other", Skill: "canvas"}, nil},
	} {
		sessions, err := store.ListSessions(ctx, c.filter)
		wantNames(t, sessions, err, c.want...)
	}
}

func TestMetaAndError(t *testing.T) {
	store := open(t)
	create(t, store, sample("s1", "ada"))
	title, workdir := "New title", ""
	must(t, store.UpdateSessionMeta(ctx, "s1", ports.SessionMetaPatch{Title: &title, Workdir: &workdir}, after(1)))
	want := sample("s1", "ada")
	want.Title, want.Workdir = title, ""
	if got := get(t, store, "ada"); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v", got)
	}

	must(t, store.SetSessionError(ctx, "s1", "needs canvas/3", after(2)))
	if got := get(t, store, "ada"); got.Status != domain.StatusError || got.Error != "needs canvas/3" || string(got.State) != string(want.State) {
		t.Errorf("got %+v", got)
	}
	must(t, store.SetSessionError(ctx, "s1", "", after(3)))
	if got := get(t, store, "ada"); got.Status != domain.StatusIdle || got.Error != "" {
		t.Errorf("got %+v", got)
	}

	wantError(t, store.UpdateSessionMeta(ctx, "none", ports.SessionMetaPatch{}, t0), domain.ErrNotFound)
	wantError(t, store.SetSessionError(ctx, "none", "x", t0), domain.ErrNotFound)
}

func TestMetaAndErrorKeepTheOrder(t *testing.T) {
	store := open(t)
	older, newer := sample("s1", "older"), sample("s2", "newer")
	newer.UpdatedAt = after(1)
	create(t, store, older, newer)
	title := "New title"
	for _, change := range []error{
		store.SetSessionError(ctx, "s1", "needs canvas/3", after(2)),
		store.UpdateSessionMeta(ctx, "s1", ports.SessionMetaPatch{Title: &title}, after(3)),
		store.SetSessionError(ctx, "s1", "", after(4)),
	} {
		must(t, change)
	}
	if got := get(t, store, "s1"); got.Title != title || !got.UpdatedAt.Equal(t0) {
		t.Errorf("got %+v", got)
	}
	sessions, err := store.ListSessions(ctx, ports.ListSessionsFilter{})
	wantNames(t, sessions, err, "newer", "older")
}

func TestRename(t *testing.T) {
	store := open(t)
	create(t, store, sample("s1", "ada"), sample("s2", "bob"))
	renamed, err := store.RenameSession(ctx, "ADA", " Eve ", after(1))
	must(t, err)
	if renamed.SessionID != "s1" || renamed.Name != "eve" || !renamed.UpdatedAt.Equal(after(1)) {
		t.Errorf("got %+v", renamed)
	}
	_, err = store.RenameSession(ctx, "eve", "BOB", t0)
	wantError(t, err, domain.ErrConflict)
	_, err = store.RenameSession(ctx, "ada", "carl", t0)
	wantError(t, err, domain.ErrNotFound)
	_, err = store.RenameSession(ctx, "eve", "settings", t0)
	wantError(t, err, &domain.Error{Code: domain.E_INVALID})
	_, err = store.RenameSession(ctx, "eve", "eve", t0)
	must(t, err)
}

func commitOf(session domain.Session, expected int) ports.MutationCommit {
	return ports.MutationCommit{Session: session, ExpectedGen: expected}
}

func TestCommitMutation(t *testing.T) {
	store := open(t)
	create(t, store, sample("s1", "ada"))
	must(t, store.SetSessionError(ctx, "s1", "broken", t0))

	next := domain.Session{
		SessionID: "s1", Name: "ignored", Title: "T", Skill: "ignored", Source: "src", Schema: "canvas/3", Hash: "h2", Gen: 4,
		Route: "/next", Workdir: "/ignored", Error: "ignored", State: json.RawMessage(`{"a":1}`), CreatedAt: after(5), UpdatedAt: after(5),
	}
	commit := commitOf(next, 3)
	commit.Snapshot = &domain.Snapshot{SessionID: "s1", Gen: 3, Schema: "canvas/2", Hash: "h1", Reason: domain.SnapshotMigration, State: sample("", "").State, CreatedAt: after(5)}
	commit.Event = &domain.AuditEvent{TS: after(5), Kind: domain.EventAct, SessionID: "s1", GenBefore: 3, GenAfter: 4}
	must(t, store.CommitMutation(ctx, commit))

	want := sample("s1", "ada")
	want.Title, want.Source, want.Schema, want.Hash, want.Gen = "T", "src", "canvas/3", "h2", 4
	want.Route, want.State, want.UpdatedAt = "/next", next.State, after(5)
	if got := get(t, store, "ada"); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
	snapshot, err := store.GetSnapshot(ctx, "s1", 3)
	must(t, err)
	if !reflect.DeepEqual(snapshot, commit.Snapshot) {
		t.Errorf("got %+v", snapshot)
	}
	if id, err := store.LatestEventID(ctx, "s1"); err != nil || id != 1 {
		t.Errorf("got event %d, %v", id, err)
	}

	// The gen has moved on: nothing of the commit may stay.
	commit.Session.Title = "stale"
	wantError(t, store.CommitMutation(ctx, commit), domain.ErrConflict)
	commit.Session.SessionID = "none"
	wantError(t, store.CommitMutation(ctx, commit), domain.ErrNotFound)
	wantUnchanged(t, store, want)
}

// A failure after the session is written must take that write back too.
func TestCommitMutationRollsBack(t *testing.T) {
	store := open(t)
	create(t, store, sample("s1", "ada"))
	_, err := store.write.Exec(`CREATE TRIGGER no_events BEFORE INSERT ON events BEGIN SELECT raise(ABORT, 'full'); END`)
	must(t, err)
	next := sample("s1", "ada")
	next.Gen, next.Title = 4, "changed"
	commit := commitOf(next, 3)
	commit.Snapshot = &domain.Snapshot{Gen: 3}
	commit.Event = &domain.AuditEvent{Kind: domain.EventAct}
	if err := store.CommitMutation(ctx, commit); err == nil {
		t.Fatal("the commit must fail")
	}
	if got := get(t, store, "ada"); !reflect.DeepEqual(got, sample("s1", "ada")) {
		t.Errorf("got %+v", got)
	}
	if snapshots, err := store.ListSnapshots(ctx, "s1"); err != nil || len(snapshots) != 0 {
		t.Errorf("got %+v, %v", snapshots, err)
	}
}

func wantUnchanged(t *testing.T, store *Store, want domain.Session) {
	t.Helper()
	if got := get(t, store, want.SessionID); !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, want %+v", got, want)
	}
	if snapshots, err := store.ListSnapshots(ctx, want.SessionID); err != nil || len(snapshots) != 1 {
		t.Errorf("got %d snapshots, %v", len(snapshots), err)
	}
	if events, err := store.QueryEvents(ctx, domain.EventFilter{}); err != nil || len(events) != 1 {
		t.Errorf("got %d events, %v", len(events), err)
	}
}

// commitWithSnapshot moves a session one gen on and keeps the state it leaves.
func commitWithSnapshot(t *testing.T, store *Store, id string) {
	t.Helper()
	session := get(t, store, id)
	commit := commitOf(session, session.Gen)
	commit.Snapshot = &domain.Snapshot{Gen: session.Gen, Schema: session.Schema, Hash: session.Hash, Reason: domain.SnapshotReset, State: session.State, CreatedAt: t0}
	commit.Session.Gen++
	commit.Session.State = json.RawMessage(fmt.Sprintf(`{"at":%d}`, commit.Session.Gen))
	must(t, store.CommitMutation(ctx, commit))
}

func TestSnapshotRotation(t *testing.T) {
	store := open(t)
	create(t, store, sample("s1", "ada"), sample("s2", "bob"))
	commitWithSnapshot(t, store, "s2")
	for range 13 { // gens 3 to 15
		commitWithSnapshot(t, store, "s1")
	}
	snapshots, err := store.ListSnapshots(ctx, "s1")
	must(t, err)
	var gens []int
	for _, snapshot := range snapshots {
		gens = append(gens, snapshot.Gen)
	}
	if !slices.Equal(gens, []int{15, 14, 13, 12, 11, 10, 9, 8, 7, 6}) {
		t.Errorf("got gens %v", gens)
	}
	_, err = store.GetSnapshot(ctx, "s1", 5)
	wantError(t, err, domain.ErrNotFound)
	if others, err := store.ListSnapshots(ctx, "s2"); err != nil || len(others) != 1 {
		t.Errorf("another session lost snapshots: %+v, %v", others, err)
	}
	if none, err := store.ListSnapshots(ctx, "none"); err != nil || none == nil || len(none) != 0 {
		t.Errorf("got %v, %v", none, err)
	}

	// The newest snapshot of one gen counts.
	session := get(t, store, "s1")
	commit := commitOf(session, session.Gen)
	commit.Snapshot = &domain.Snapshot{Gen: 15, Reason: domain.SnapshotMigration, State: json.RawMessage(`"second"`)}
	must(t, store.CommitMutation(ctx, commit))
	if got, err := store.GetSnapshot(ctx, "s1", 15); err != nil || string(got.State) != `"second"` {
		t.Errorf("got %+v, %v", got, err)
	}
}

func TestADeletedSessionIsHiddenAndComesBackWhole(t *testing.T) {
	store := open(t)
	at := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	create(t, store, sample("s1", "ada"))
	commitWithSnapshot(t, store, "s1")
	before := get(t, store, "s1")
	must(t, store.DeleteSession(ctx, "ada", at))

	if all, err := store.ListSessions(ctx, ports.ListSessionsFilter{}); err != nil || len(all) != 0 {
		t.Errorf("a list still has %+v, %v", all, err)
	}
	if found, err := store.SearchSessions(ctx, "canvas", 0); err != nil || len(found) != 0 {
		t.Errorf("a search still finds %+v, %v", found, err)
	}
	wantError(t, store.CommitMutation(ctx, commitOf(before, before.Gen)), domain.ErrNotFound)

	create(t, store, sample("s2", "ada")) // the name is free
	deleted, err := store.DeletedSession(ctx, "ADA")
	if err != nil || deleted.SessionID != "s1" || deleted.Name != "ada" {
		t.Fatalf("got %+v, %v", deleted, err)
	}
	_, err = store.RestoreSession(ctx, "s1", "ada")
	wantError(t, err, domain.ErrConflict)
	must(t, store.EraseDeletedSessions(ctx, at)) // not before then
	restored, err := store.RestoreSession(ctx, "s1", "ada-2")
	if err != nil {
		t.Fatal(err)
	}
	before.Name = "ada-2"
	if !reflect.DeepEqual(*restored, before) {
		t.Errorf("got %+v, want %+v", *restored, before)
	}
	if kept, err := store.ListSnapshots(ctx, "s1"); err != nil || len(kept) != 1 {
		t.Errorf("got %d snapshots, %v", len(kept), err)
	}
	_, err = store.DeletedSession(ctx, "s1")
	wantError(t, err, domain.ErrNotFound)
	_, err = store.RestoreSession(ctx, "s2", "other")
	must(t, err) // it was never deleted, so nothing changes
	if got := get(t, store, "s2"); got.Name != "ada" {
		t.Errorf("a session in use was renamed to %s", got.Name)
	}
}

func TestAClosedSessionStaysClosedUntilItIsOpenedOrCommittedOpen(t *testing.T) {
	store := open(t)
	create(t, store, sample("s1", "ada"))
	yes, no, title := true, false, "T"
	before := get(t, store, "s1")
	if before.Closed {
		t.Fatal("a new session is closed")
	}
	must(t, store.UpdateSessionMeta(ctx, "s1", ports.SessionMetaPatch{Closed: &yes}, t0))
	must(t, store.UpdateSessionMeta(ctx, "s1", ports.SessionMetaPatch{Title: &title}, t0))
	closed := get(t, store, "s1")
	if !closed.Closed || !closed.UpdatedAt.Equal(before.UpdatedAt) {
		t.Fatalf("got %+v", closed)
	}
	must(t, store.CommitMutation(ctx, commitOf(closed, closed.Gen)))
	if !get(t, store, "s1").Closed {
		t.Fatal("a commit that leaves it closed opened it")
	}
	must(t, store.UpdateSessionMeta(ctx, "s1", ports.SessionMetaPatch{Closed: &no}, t0))
	if get(t, store, "s1").Closed {
		t.Fatal("still closed")
	}
	must(t, store.UpdateSessionMeta(ctx, "s1", ports.SessionMetaPatch{Closed: &yes}, t0))
	closed.Closed = false
	must(t, store.CommitMutation(ctx, commitOf(closed, closed.Gen)))
	if get(t, store, "s1").Closed {
		t.Fatal("still closed after a commit that opens it")
	}
}

func TestADatabaseFromBeforeDeletedAtGetsTheColumn(t *testing.T) {
	path := filepath.Join(t.TempDir(), "babavoss.db")
	store, err := Open(path)
	must(t, err)
	create(t, store, sample("s1", "ada"))
	for _, column := range laterColumns {
		_, err := store.write.Exec("ALTER TABLE sessions DROP COLUMN " + column)
		must(t, err)
	}
	must(t, store.Close())
	store, err = Open(path)
	must(t, err)
	defer store.Close()
	must(t, store.DeleteSession(ctx, "ada", time.Now()))
	_, err = store.DeletedSession(ctx, "ada")
	must(t, err)
}

func TestDelete(t *testing.T) {
	store := open(t)
	at := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	create(t, store, sample("s1", "ada"))
	commitWithSnapshot(t, store, "s1")
	_, err := store.AppendEvent(ctx, domain.AuditEvent{Kind: domain.EventView, SessionID: "s1"})
	must(t, err)
	must(t, store.DeleteSession(ctx, "ADA", at))
	_, err = store.GetSession(ctx, "s1")
	wantError(t, err, domain.ErrNotFound)
	wantError(t, store.DeleteSession(ctx, "ada", at), domain.ErrNotFound)
	must(t, store.EraseDeletedSessions(ctx, at.Add(time.Second)))
	for table, want := range map[string]int{"snapshots": 0, "sessions_fts": 0, "events": 1} {
		var got int
		must(t, store.read.QueryRow("SELECT count(*) FROM "+table).Scan(&got))
		if got != want {
			t.Errorf("%s has %d rows, want %d", table, got, want)
		}
	}
}

func TestFork(t *testing.T) {
	store := open(t)
	create(t, store, sample("s1", "ada"))
	commitWithSnapshot(t, store, "s1")
	must(t, store.SetSessionError(ctx, "s1", "broken", t0))

	live, err := store.ForkSession(ctx, "ADA", nil, "s2", "Ada-Two", after(7))
	must(t, err)
	want := sample("s2", "ada-two")
	want.Gen, want.State, want.CreatedAt, want.UpdatedAt = 4, json.RawMessage(`{"at":4}`), after(7), after(7)
	if !reflect.DeepEqual(*live, want) {
		t.Errorf("got %+v, want %+v", *live, want)
	}

	gen := 3
	old, err := store.ForkSession(ctx, "s1", &gen, "s3", "old", after(8))
	must(t, err)
	if old.Gen != 3 || string(old.State) != string(sample("", "").State) || old.Schema != "canvas/2" || old.Title != "" {
		t.Errorf("got %+v", old)
	}

	missing := 99
	_, err = store.ForkSession(ctx, "s1", &missing, "s4", "gone", t0)
	wantError(t, err, domain.ErrNotFound)
	_, err = store.ForkSession(ctx, "none", nil, "s4", "gone", t0)
	wantError(t, err, domain.ErrNotFound)
	_, err = store.ForkSession(ctx, "s1", nil, "s4", "OLD", t0)
	wantError(t, err, domain.ErrConflict)
	_, err = store.ForkSession(ctx, "s1", nil, "s3", "fresh", t0)
	wantError(t, err, domain.ErrConflict)
	_, err = store.ForkSession(ctx, "s1", nil, "s4", "no name", t0)
	wantError(t, err, &domain.Error{Code: domain.E_INVALID})
}

func TestSearch(t *testing.T) {
	store := open(t)
	board, notes := sample("s1", "board"), sample("s2", "notes")
	notes.Title, notes.Skill, notes.Workdir, notes.UpdatedAt = "Reading list", "notes", "/srv/library", after(1)
	notes.State = json.RawMessage(`{"body":"first line\nsecond caf\u00e9","tags":["deep/nested-tag"],"count":42}`)
	create(t, store, board, notes)

	for query, want := range map[string][]string{
		"checkout":            {"board"}, // a value in the state
		"check":               {"board"}, // the start of a word
		"auth check":          {"board"}, // words of two columns
		"checkout list":       nil,       // all words must be there
		"nodes":               {"board"}, // a key in the state
		"second":              {"notes"}, // after an escaped newline
		"café":                {"notes"}, // escaped in the JSON
		"42":                  {"notes"},
		"nested-tag":          {"notes"},
		"/srv/library":        {"notes"},
		`"body":"first`:       {"notes"},
		"read - list":         {"notes"},
		"title:reading":       nil, // no column filter
		"checkout OR reading": nil, // no operator
		"":                    nil,
		" \t\n":               nil,
		`- / : " * ( ) ^ {}`:  nil,
	} {
		sessions, err := store.SearchSessions(ctx, query, 0)
		must(t, err)
		if got := names(sessions); sessions == nil || !slices.Equal(got, append([]string{}, want...)) {
			t.Errorf("%q found %q, want %q", query, got, want)
		}
	}
	for _, query := range []string{
		`"`, `""`, `a"b`, `"a`, "a*", "a* b", "NEAR(a b)", "a AND", "NOT", "-a", "+a", "^a", "{name}:a", "a:b", "(a", "a;--", "'a'",
		"a\x00b", "\x00", "a\xffb", "\xff", "日本語", "🙂", "🙂a", "ﬁ", `\`, "%_", strings.Repeat("a ", 200),
	} {
		if _, err := store.SearchSessions(ctx, query, 5); err != nil {
			t.Errorf("%q: %v", query, err)
		}
	}
}

func TestSearchFollowsChanges(t *testing.T) {
	store := open(t)
	create(t, store, sample("s1", "ada"))
	search := func(query string, want ...string) {
		t.Helper()
		sessions, err := store.SearchSessions(ctx, query, 0)
		wantNames(t, sessions, err, want...)
	}
	next := sample("s1", "ada")
	next.Gen, next.State = 4, json.RawMessage(`{"label":"Payment"}`)
	must(t, store.CommitMutation(ctx, commitOf(next, 3)))
	search("checkout")
	search("payment", "ada")

	_, err := store.RenameSession(ctx, "ada", "eve", t0)
	must(t, err)
	search("ada")
	search("eve", "eve")

	title := "Zebra"
	must(t, store.UpdateSessionMeta(ctx, "s1", ports.SessionMetaPatch{Title: &title}, t0))
	search("auth")
	search("zebra", "eve")

	_, err = store.ForkSession(ctx, "eve", nil, "s2", "fork-of-eve", after(1))
	must(t, err)
	search("payment", "eve", "fork-of-eve") // the shorter text matches better
	if limited, err := store.SearchSessions(ctx, "payment", 1); err != nil || len(limited) != 1 {
		t.Errorf("got %d, %v", len(limited), err)
	}
	must(t, store.DeleteSession(ctx, "eve", time.Now()))
	search("payment", "fork-of-eve")
}

func TestSearchOrder(t *testing.T) {
	store := open(t)
	often, older, newer := sample("s1", "often"), sample("s2", "older"), sample("s3", "newer")
	often.State = json.RawMessage(`"apple apple apple"`)
	older.State = json.RawMessage(`"apple pear plum"`)
	newer.State, newer.UpdatedAt = older.State, after(1)
	create(t, store, older, newer, often)
	sessions, err := store.SearchSessions(ctx, "apple", 0)
	wantNames(t, sessions, err, "often", "newer", "older")

	for i := range 60 {
		create(t, store, sample(fmt.Sprintf("m%d", i), fmt.Sprintf("many-%d", i)))
	}
	if sessions, err := store.SearchSessions(ctx, "many", 0); err != nil || len(sessions) != defaultSearchLimit {
		t.Errorf("got %d sessions, %v", len(sessions), err)
	}
}

func TestEvents(t *testing.T) {
	store := open(t)
	full := domain.AuditEvent{
		TS: t0, Kind: domain.EventCall, SessionID: "s1", SessionName: "ada", Skill: "canvas", Workdir: "/w", Actor: domain.ActorAgent,
		Gen: 1, GenBefore: 2, GenAfter: 3, Route: "/r", Action: "move", Status: 422, Summary: "sum", Reason: "why",
		CallName: "fs.read", Label: "read it", Unnamed: true, Target: "a.txt", CauseActor: domain.ActorPerson, CauseOp: "act move",
		Outcome: domain.OutcomeFailed, FromStatus: domain.StatusIdle, ToStatus: domain.StatusError, PRNGSeed: "seed",
		ViewBytes: 4, DiffBytes: 5, LatencyMS: 6,
	}
	view := domain.AuditEvent{TS: t0, Kind: domain.EventView, SessionID: "s1", Skill: "canvas", Workdir: "/w", Actor: domain.ActorPerson}
	other := domain.AuditEvent{TS: t0, Kind: domain.EventView, SessionID: "s2", Skill: "notes", Workdir: "/o", Actor: domain.ActorAgent}
	for i, event := range []domain.AuditEvent{full, view, other, view} {
		if id, err := store.AppendEvent(ctx, event); err != nil || id != int64(i+1) {
			t.Fatalf("got id %d, %v", id, err)
		}
	}

	for _, c := range []struct {
		filter domain.EventFilter
		want   []int64
	}{
		{domain.EventFilter{}, []int64{4, 3, 2, 1}},
		{domain.EventFilter{Limit: 2}, []int64{4, 3}},
		{domain.EventFilter{Limit: 2, BeforeID: 3}, []int64{2, 1}},
		{domain.EventFilter{BeforeID: 1}, []int64{}},
		{domain.EventFilter{SessionID: "s1"}, []int64{4, 2, 1}},
		{domain.EventFilter{SessionID: "s1", BeforeID: 4, Limit: 1}, []int64{2}},
		{domain.EventFilter{Skill: "notes"}, []int64{3}},
		{domain.EventFilter{Workdir: "/w", Kind: domain.EventView}, []int64{4, 2}},
		{domain.EventFilter{Actor: domain.ActorAgent}, []int64{3, 1}},
		{domain.EventFilter{UnnamedOnly: true}, []int64{1}},
	} {
		events, err := store.QueryEvents(ctx, c.filter)
		must(t, err)
		ids := []int64{}
		for _, event := range events {
			ids = append(ids, event.ID)
		}
		if events == nil || !slices.Equal(ids, c.want) {
			t.Errorf("%+v: got %v, want %v", c.filter, ids, c.want)
		}
	}

	full.ID = 1
	if events, err := store.QueryEvents(ctx, domain.EventFilter{UnnamedOnly: true}); err != nil || events[0] != full {
		t.Errorf("got %+v, %v", events, err)
	}
	for session, want := range map[string]int64{"s1": 4, "s2": 3, "none": 0} {
		if id, err := store.LatestEventID(ctx, session); err != nil || id != want {
			t.Errorf("%s: got %d, %v", session, id, err)
		}
	}
}

func TestJournals(t *testing.T) {
	store := open(t)
	if none, err := store.QueryJournals(ctx, domain.JournalFilter{}, nil); err != nil || none == nil || len(none) != 0 {
		t.Fatalf("got %v, %v", none, err)
	}
	full := domain.JournalEntry{TS: t0, Skill: "canvas", Workdir: "/w", SessionID: "s1", Gen: 2, Hash: "old", AfterEventID: 9, Text: "hard to find"}
	for i, entry := range []domain.JournalEntry{
		full,
		{TS: t0, Skill: "canvas", Hash: "new"},
		{TS: t0, Skill: "canvas"},
		{TS: t0, Skill: "gone", Hash: "old"},    // a skill without a current program
		{TS: t0, Skill: "notes", Workdir: "/w"}, // about no program
	} {
		if id, err := store.AppendJournal(ctx, entry); err != nil || id != int64(i+1) {
			t.Fatalf("got id %d, %v", id, err)
		}
	}
	current := map[string]string{"canvas": "new", "notes": "n"}
	for _, c := range []struct {
		filter domain.JournalFilter
		want   []int64
	}{
		{domain.JournalFilter{}, []int64{5, 4, 3, 2, 1}},
		{domain.JournalFilter{Skill: "canvas", Limit: 2}, []int64{3, 2}},
		{domain.JournalFilter{Workdir: "/w"}, []int64{5, 1}},
		{domain.JournalFilter{SessionID: "s1"}, []int64{1}},
	} {
		entries, err := store.QueryJournals(ctx, c.filter, current)
		must(t, err)
		ids := []int64{}
		for _, entry := range entries {
			ids = append(ids, entry.ID)
			if entry.Stale != (entry.ID == 1) {
				t.Errorf("entry %d: stale is %v", entry.ID, entry.Stale)
			}
		}
		if !slices.Equal(ids, c.want) {
			t.Errorf("%+v: got %v, want %v", c.filter, ids, c.want)
		}
	}
	full.ID = 1
	if entries, err := store.QueryJournals(ctx, domain.JournalFilter{SessionID: "s1"}, nil); err != nil || entries[0] != full {
		t.Errorf("got %+v, %v", entries, err)
	}
}

// Several writers race for each gen. Every accepted commit must count once, and readers must see whole sessions.
func TestConcurrentCommits(t *testing.T) {
	store := open(t)
	start := sample("s1", "ada")
	start.Gen, start.State = 0, json.RawMessage(`{"at":0}`)
	create(t, store, start)
	const writers, each = 6, 15

	var writing, reading sync.WaitGroup
	done := make(chan struct{})
	for range writers {
		writing.Go(func() {
			for accepted := 0; accepted < each; {
				session, err := store.GetSession(ctx, "ada")
				if err != nil {
					t.Error(err)
					return
				}
				commit := commitOf(*session, session.Gen)
				commit.Session.Gen++
				commit.Session.State = json.RawMessage(fmt.Sprintf(`{"at":%d}`, commit.Session.Gen))
				commit.Snapshot = &domain.Snapshot{Gen: session.Gen, State: session.State}
				commit.Event = &domain.AuditEvent{Kind: domain.EventAct, SessionID: "s1", GenAfter: commit.Session.Gen}
				switch err := store.CommitMutation(ctx, commit); {
				case err == nil:
					accepted++
				case !errors.Is(err, domain.ErrConflict):
					t.Error(err)
					return
				}
			}
		})
	}
	for range 4 {
		reading.Go(func() {
			for {
				select {
				case <-done:
					return
				default:
				}
				session, err := store.GetSession(ctx, "s1")
				if err != nil {
					t.Error(err)
					return
				}
				if want := fmt.Sprintf(`{"at":%d}`, session.Gen); string(session.State) != want {
					t.Errorf("gen %d has state %s", session.Gen, session.State)
				}
				if found, err := store.SearchSessions(ctx, "at", 0); err != nil || len(found) != 1 {
					t.Errorf("found %d, %v", len(found), err)
				}
			}
		})
	}
	writing.Wait()
	close(done)
	reading.Wait()

	if got := get(t, store, "s1").Gen; got != writers*each {
		t.Errorf("ended at gen %d", got)
	}
	events, err := store.QueryEvents(ctx, domain.EventFilter{})
	must(t, err)
	if len(events) != writers*each {
		t.Errorf("got %d events", len(events))
	}
	for i, event := range events {
		if event.GenAfter != writers*each-i {
			t.Fatalf("event %d is of gen %d", event.ID, event.GenAfter)
		}
	}
}

func TestCancelledContext(t *testing.T) {
	store := open(t)
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if err := store.CreateSession(cancelled, sample("s1", "ada")); !errors.Is(err, context.Canceled) {
		t.Errorf("got %v", err)
	}
	create(t, store, sample("s1", "ada")) // the connection still works
}
