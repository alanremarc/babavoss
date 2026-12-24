// What the engine holds of one session in memory: its turn, its VM, its recent views, and its streams.
package app

import (
	"context"
	"errors"
	"maps"
	"slices"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// slot is a session in memory. Whoever holds its turn has the session and its VM alone.
type slot struct {
	id    string
	skill string
	turn  chan struct{} // full while the turn is taken

	// These belong to whoever holds the turn.
	vm     ports.VM
	bundle *domain.SkillBundle
	schema string // the one the program writes
	calls  *vmCalls
	views  viewRing
	// reloadScreens is true when the next VM is a new start for open screens too, and not only one in place of another.
	reloadScreens bool

	mu         sync.Mutex
	active     bool // mirrors vm != nil
	liveSchema string
	liveHash   string
	lastUsed   time.Time
	streams    map[*stream]struct{}
}

// stream is one subscriber of a session. An empty route follows the session's own.
type stream struct {
	route  string
	viewer bool
	box    *mailbox[ports.SessionStreamEvent]

	// What the stream was told last belongs to whoever holds the turn. lastView is nil before the first view and after an
	// error. Other readers share the ring of the slot, so it cannot say what this one has seen.
	lastGen  int
	lastView *domain.SessionView
}

func (s *slot) lock(ctx context.Context) error {
	select {
	case s.turn <- struct{}{}:
		return nil
	default:
	}
	select {
	case s.turn <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (s *slot) tryLock() bool {
	select {
	case s.turn <- struct{}{}:
		return true
	default:
		return false
	}
}

func (s *slot) unlock() { <-s.turn }

func (s *slot) used(now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.lastUsed = now
}

// idleFor reports whether a VM runs that no stream follows and nobody has used for the timeout. A stream that is no viewer
// counts too: it may wait for a file that only the VM watches.
func (s *slot) idleFor(now time.Time, timeout time.Duration) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.active && len(s.streams) == 0 && now.Sub(s.lastUsed) >= timeout
}

func (s *slot) setActive(active bool, schema, hash string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.active = active
	s.liveSchema = schema
	s.liveHash = hash
}

func (s *slot) status() (active bool, viewers int, schema, hash string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.active, s.viewersLocked(), s.liveSchema, s.liveHash
}

func (s *slot) viewersLocked() int {
	count := 0
	for st := range s.streams {
		if st.viewer {
			count++
		}
	}
	return count
}

func (s *slot) join(st *stream) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.streams[st] = struct{}{}
}

func (s *slot) leave(st *stream, now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.streams, st)
	s.lastUsed = now
}

func (s *slot) hasStreams() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.streams) > 0
}

func (s *slot) allStreams() []*stream {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Collect(maps.Keys(s.streams))
}

func (s *slot) send(event ports.SessionStreamEvent) {
	for _, st := range s.allStreams() {
		st.box.put(event)
	}
}

func (s *slot) sendReload(gen int) {
	s.send(ports.SessionStreamEvent{Kind: ports.SessionEventReload, Reload: &ports.SSEReloadEvent{Gen: gen}})
}

func (s *slot) closeStreams() {
	for _, st := range s.allStreams() {
		st.box.close()
	}
}

// find reads a session. A skill's name in place of a session gets its own error.
func (e *Engine) find(ctx context.Context, ref string) (*domain.Session, error) {
	session, err := e.cfg.Store.GetSession(ctx, ref)
	if err == nil || !errors.Is(err, domain.ErrNotFound) {
		return session, err
	}
	if domain.IsValidSlug(ref) && e.isSkill(ctx, ref) {
		return nil, domain.NewError(domain.E_SKILL_NAME, "%q is a skill, not a session; run 'babavoss new %s' or pick an existing session", ref, ref)
	}
	return nil, domain.NewError(domain.E_NOT_FOUND, "there is no session %q", ref)
}

func (e *Engine) isSkill(ctx context.Context, name string) bool {
	if _, err := e.cfg.Skills.Find(ctx, "", name); err == nil {
		return true
	}
	// A skill that only some workdir has is known by its sessions.
	sessions, err := e.cfg.Store.ListSessions(ctx, ports.ListSessionsFilter{Skill: name, Limit: 1})
	return err == nil && len(sessions) > 0
}

// enter waits for the turn of a session and reads the session as it is then. The caller unlocks the slot.
func (e *Engine) enter(ctx context.Context, ref string) (*slot, *domain.Session, error) {
	session, err := e.find(ctx, ref)
	if err != nil {
		return nil, nil, err
	}
	s := e.slotOf(session)
	if err := s.lock(ctx); err != nil {
		return nil, nil, err
	}
	if e.isClosed() {
		s.unlock()
		return nil, nil, errStopping()
	}
	session, err = e.cfg.Store.GetSession(ctx, s.id)
	if err != nil {
		if errors.Is(err, domain.ErrNotFound) {
			e.drop(s)
			err = domain.NewError(domain.E_NOT_FOUND, "there is no session %q", ref)
		}
		s.unlock()
		return nil, nil, err
	}
	s.used(e.cfg.Now())
	return s, session, nil
}

func (e *Engine) slotOf(session *domain.Session) *slot {
	e.mu.Lock()
	defer e.mu.Unlock()
	s := e.slots[session.SessionID]
	if s == nil {
		s = &slot{
			id: session.SessionID, skill: session.Skill, turn: make(chan struct{}, 1),
			views: viewRing{size: e.cfg.ViewRingSize}, streams: map[*stream]struct{}{},
		}
		e.slots[s.id] = s
	}
	return s
}

// drop forgets a session that is gone and ends its streams.
func (e *Engine) drop(s *slot) {
	e.mu.Lock()
	if e.slots[s.id] == s {
		delete(e.slots, s.id)
	}
	delete(e.undoable, s.id)
	e.mu.Unlock()
	s.closeStreams()
}
