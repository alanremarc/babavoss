// Package apptest has stand-ins for the outbound ports, for tests. This file keeps sessions in memory.
package apptest

import (
	"context"
	"encoding/json"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// Store is a ports.Store in memory. It keeps to what the port says, and copies what goes in and out.
type Store struct {
	mu        sync.Mutex
	sessions  map[string]domain.Session
	snapshots map[string][]domain.Snapshot // the newest first
	deleted   []deletedSession             // the oldest first
	events    []domain.AuditEvent
	journals  []domain.JournalEntry
	commits   []ports.MutationCommit
	// FailCommit, when set, is asked before each commit.
	FailCommit func(ports.MutationCommit) error
}

type deletedSession struct {
	session domain.Session
	at      time.Time
}

var _ ports.Store = (*Store)(nil)

func NewStore() *Store {
	return &Store{sessions: map[string]domain.Session{}, snapshots: map[string][]domain.Snapshot{}}
}

// Events returns the events of a kind, the oldest first.
func (s *Store) Events(kind domain.EventKind) []domain.AuditEvent {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.DeleteFunc(slices.Clone(s.events), func(event domain.AuditEvent) bool { return event.Kind != kind })
}

// Commits returns every commit so far.
func (s *Store) Commits() []ports.MutationCommit {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.commits)
}

func (s *Store) lookup(ref string) (domain.Session, error) {
	if session, ok := s.sessions[ref]; ok {
		return session, nil
	}
	for _, session := range s.sessions {
		if strings.EqualFold(session.Name, ref) {
			return session, nil
		}
	}
	return domain.Session{}, domain.NewError(domain.E_NOT_FOUND, "no session %q", ref)
}

func (s *Store) CreateSession(_ context.Context, session domain.Session) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := s.lookup(session.Name); err == nil {
		return domain.NewError(domain.E_CONFLICT, "name taken")
	}
	session.Status, session.Error, session.Viewers = "", "", 0
	s.sessions[session.SessionID] = session
	return nil
}

func read(session domain.Session) *domain.Session {
	session.State = slices.Clone(session.State)
	session.Status = domain.StatusIdle
	if session.Error != "" {
		session.Status = domain.StatusError
	}
	return &session
}

func (s *Store) GetSession(_ context.Context, ref string) (*domain.Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, err := s.lookup(ref)
	if err != nil {
		return nil, err
	}
	return read(session), nil
}

func (s *Store) ListSessions(_ context.Context, filter ports.ListSessionsFilter) ([]domain.Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var found []domain.Session
	for _, session := range s.sessions {
		if (filter.Skill == "" || filter.Skill == session.Skill) && (filter.Workdir == "" || filter.Workdir == session.Workdir) {
			found = append(found, *read(session))
		}
	}
	slices.SortFunc(found, func(a, b domain.Session) int { return b.UpdatedAt.Compare(a.UpdatedAt) })
	if filter.Limit > 0 && len(found) > filter.Limit {
		found = found[:filter.Limit]
	}
	return found, nil
}

func (s *Store) SearchSessions(ctx context.Context, query string, limit int) ([]domain.Session, error) {
	all, err := s.ListSessions(ctx, ports.ListSessionsFilter{})
	found := slices.DeleteFunc(all, func(session domain.Session) bool {
		return !strings.Contains(session.Name+" "+session.Title+" "+session.Skill+" "+string(session.State), query)
	})
	return found[:min(limit, len(found))], err
}

func (s *Store) CommitMutation(_ context.Context, commit ports.MutationCommit) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.FailCommit != nil {
		if err := s.FailCommit(commit); err != nil {
			return err
		}
	}
	saved, ok := s.sessions[commit.Session.SessionID]
	if !ok {
		return domain.ErrNotFound
	}
	if saved.Gen != commit.ExpectedGen {
		return domain.NewError(domain.E_CONFLICT, "the session is at gen %d", saved.Gen)
	}
	next := commit.Session
	next.Name, next.Workdir, next.CreatedAt = saved.Name, saved.Workdir, saved.CreatedAt
	next.Status, next.Error, next.Viewers = "", "", 0
	s.sessions[next.SessionID] = next
	if commit.Snapshot != nil {
		kept := append([]domain.Snapshot{*commit.Snapshot}, s.snapshots[next.SessionID]...)
		s.snapshots[next.SessionID] = kept[:min(len(kept), domain.MaxSnapshotsPerSession)]
	}
	if commit.Event != nil {
		s.append(*commit.Event)
	}
	s.commits = append(s.commits, commit)
	return nil
}

func (s *Store) append(event domain.AuditEvent) int64 {
	event.ID = int64(len(s.events) + 1)
	s.events = append(s.events, event)
	return event.ID
}

func (s *Store) update(id string, now time.Time, change func(*domain.Session)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, ok := s.sessions[id]
	if !ok {
		return domain.ErrNotFound
	}
	change(&session)
	session.UpdatedAt = now
	s.sessions[id] = session
	return nil
}

func (s *Store) UpdateSessionMeta(_ context.Context, id string, patch ports.SessionMetaPatch, now time.Time) error {
	return s.update(id, now, func(session *domain.Session) {
		for from, to := range map[*string]*string{patch.Title: &session.Title, patch.Source: &session.Source, patch.Workdir: &session.Workdir, patch.Route: &session.Route} {
			if from != nil {
				*to = *from
			}
		}
		if patch.Closed != nil {
			session.Closed = *patch.Closed
		}
	})
}

func (s *Store) SetSessionError(_ context.Context, id, message string, now time.Time) error {
	return s.update(id, now, func(session *domain.Session) { session.Error = message })
}

func (s *Store) RenameSession(_ context.Context, ref, name string, now time.Time) (*domain.Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, err := s.lookup(ref)
	if err != nil {
		return nil, err
	}
	if other, err := s.lookup(name); err == nil && other.SessionID != session.SessionID {
		return nil, domain.NewError(domain.E_CONFLICT, "name taken")
	}
	session.Name, session.UpdatedAt = name, now
	s.sessions[session.SessionID] = session
	return read(session), nil
}

func (s *Store) DeleteSession(_ context.Context, ref string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, err := s.lookup(ref)
	if err != nil {
		return err
	}
	delete(s.sessions, session.SessionID)
	s.deleted = append(s.deleted, deletedSession{session, now})
	return nil
}

func (s *Store) DeletedSession(_ context.Context, ref string) (*domain.Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, gone := range slices.Backward(s.deleted) {
		if gone.session.SessionID == ref || strings.EqualFold(gone.session.Name, ref) {
			return read(gone.session), nil
		}
	}
	return nil, domain.NewError(domain.E_NOT_FOUND, "no deleted session %q", ref)
}

func (s *Store) RestoreSession(_ context.Context, id, name string) (*domain.Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if _, err := s.lookup(name); err == nil {
		return nil, domain.NewError(domain.E_CONFLICT, "name taken")
	}
	at := slices.IndexFunc(s.deleted, func(gone deletedSession) bool { return gone.session.SessionID == id })
	if at < 0 {
		return nil, domain.ErrNotFound
	}
	session := s.deleted[at].session
	session.Name = name
	s.deleted = slices.Delete(s.deleted, at, at+1)
	s.sessions[id] = session
	return read(session), nil
}

func (s *Store) EraseSession(_ context.Context, id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.sessions, id)
	delete(s.snapshots, id)
	return nil
}

func (s *Store) EraseDeletedSessions(_ context.Context, before time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.deleted = slices.DeleteFunc(s.deleted, func(gone deletedSession) bool {
		if gone.at.Before(before) {
			delete(s.snapshots, gone.session.SessionID)
			return true
		}
		return false
	})
	return nil
}

func (s *Store) ForkSession(ctx context.Context, ref string, gen *int, id, name string, now time.Time) (*domain.Session, error) {
	session, err := s.GetSession(ctx, ref)
	if err != nil {
		return nil, err
	}
	if gen != nil {
		snapshot, err := s.GetSnapshot(ctx, session.SessionID, *gen)
		if err != nil {
			return nil, err
		}
		session.Gen, session.Schema, session.Hash, session.State = snapshot.Gen, snapshot.Schema, snapshot.Hash, snapshot.State
	}
	session.SessionID, session.Name, session.CreatedAt, session.UpdatedAt = id, name, now, now
	session.Closed = false
	return session, s.CreateSession(ctx, *session)
}

func (s *Store) ListSnapshots(_ context.Context, id string) ([]domain.Snapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.snapshots[id]), nil
}

func (s *Store) GetSnapshot(_ context.Context, id string, gen int) (*domain.Snapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, snapshot := range s.snapshots[id] {
		if snapshot.Gen == gen {
			return &snapshot, nil
		}
	}
	return nil, domain.ErrNotFound
}

func (s *Store) AppendEvent(_ context.Context, event domain.AuditEvent) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.append(event), nil
}

func (s *Store) QueryEvents(_ context.Context, filter domain.EventFilter) ([]domain.AuditEvent, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var found []domain.AuditEvent
	for _, event := range slices.Backward(s.events) {
		if (filter.SessionID == "" || filter.SessionID == event.SessionID) && (filter.Kind == "" || filter.Kind == event.Kind) &&
			(!filter.UnnamedOnly || event.Unnamed) && len(found) < filter.Limit {
			found = append(found, event)
		}
	}
	return found, nil
}

func (s *Store) LatestEventID(_ context.Context, id string) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, event := range slices.Backward(s.events) {
		if event.SessionID == id {
			return event.ID, nil
		}
	}
	return 0, nil
}

func (s *Store) AppendJournal(_ context.Context, entry domain.JournalEntry) (int64, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	entry.ID = int64(len(s.journals) + 1)
	s.journals = append(s.journals, entry)
	return entry.ID, nil
}

func (s *Store) QueryJournals(_ context.Context, filter domain.JournalFilter, hashes map[string]string) ([]domain.JournalEntry, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var found []domain.JournalEntry
	for _, entry := range slices.Backward(s.journals) {
		if filter.Skill != "" && filter.Skill != entry.Skill {
			continue
		}
		hash, known := hashes[entry.Skill]
		entry.Stale = known && hash != entry.Hash
		found = append(found, entry)
	}
	return found, nil
}

func (s *Store) Close() error { return nil }

// State returns the saved state of a session, as text.
func (s *Store) State(ref string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, _ := s.lookup(ref)
	return string(session.State)
}

// SetState replaces the saved state of a session, as an older build would have left it.
func (s *Store) SetState(ref, schema, hash, state string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	session, _ := s.lookup(ref)
	session.Schema, session.Hash, session.State = schema, hash, json.RawMessage(state)
	s.sessions[session.SessionID] = session
}
