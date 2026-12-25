// Package app runs the sessions: their VMs, views, writes, and streams. This file holds the engine and its life.
package app

import (
	"context"
	"errors"
	"io"
	"log"
	"slices"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const (
	defaultIdleTimeout  = 15 * time.Minute
	defaultViewRingSize = 32

	eraseEvery = time.Hour // looks for deleted sessions whose time is up

	launchTimeout = 30 * time.Second
	stopTimeout   = 5 * time.Second
)

// Config is what the engine works with. Store, Skills, and VM are needed. Without Config there are only the default
// settings, without HostIO no host calls, without Git nothing is known of repositories, and without Service there is no
// login service.
type Config struct {
	Store   ports.Store
	Config  ports.ConfigStore
	Skills  ports.SkillRegistry
	VM      ports.VMRunner
	HostIO  ports.HostIO
	Git     ports.GitInspector
	Service ports.ServiceManager

	IdleTimeout  time.Duration    // how long an unused VM stays, 15 minutes by default
	ViewRingSize int              // how many views a session remembers to tell differences from, 32 by default
	Now          func() time.Time // the clock of everything saved
}

// Engine implements ports.Engine.
type Engine struct {
	cfg Config

	// ctx ends the work in the background, which bg counts.
	ctx     context.Context
	cancel  context.CancelFunc
	bg      sync.WaitGroup
	watcher io.Closer

	mu       sync.Mutex
	closed   bool
	slots    map[string]*slot // by session id
	undoable map[string]bool  // whether a session has a snapshot, once that was asked
	globals  map[*mailbox[ports.SSEGlobalEvent]]struct{}
}

var _ ports.Engine = (*Engine)(nil)

// New starts an engine, which runs until Close.
func New(cfg Config) *Engine {
	if cfg.IdleTimeout <= 0 {
		cfg.IdleTimeout = defaultIdleTimeout
	}
	if cfg.ViewRingSize <= 0 {
		cfg.ViewRingSize = defaultViewRingSize
	}
	if cfg.Now == nil {
		cfg.Now = time.Now
	}
	ctx, cancel := context.WithCancel(context.Background())
	e := &Engine{
		cfg: cfg, ctx: ctx, cancel: cancel,
		slots:    map[string]*slot{},
		undoable: map[string]bool{},
		globals:  map[*mailbox[ports.SSEGlobalEvent]]struct{}{},
	}
	if cfg.Skills != nil {
		watcher, err := cfg.Skills.Watch(e.onSkillChange)
		if err != nil {
			log.Printf("built skills are not watched, so a new build needs a reload: %v", err)
		}
		e.watcher = watcher
	}
	e.background(e.sweepUntilClosed)
	return e
}

// Close ends every VM and stream.
func (e *Engine) Close(ctx context.Context) error {
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return nil
	}
	e.closed = true
	slots := make([]*slot, 0, len(e.slots))
	for _, s := range e.slots {
		slots = append(slots, s)
	}
	globals := e.globals
	e.globals = map[*mailbox[ports.SSEGlobalEvent]]struct{}{}
	e.mu.Unlock()

	e.cancel()
	var errs []error
	if e.watcher != nil {
		errs = append(errs, e.watcher.Close())
	}
	for box := range globals {
		box.close()
	}
	for _, s := range slots {
		s.closeStreams()
	}
	for _, s := range slots {
		if err := s.lock(ctx); err != nil {
			errs = append(errs, err)
			continue
		}
		e.unload(context.WithoutCancel(ctx), s, "babavoss stopped")
		s.unlock()
	}

	done := make(chan struct{})
	go func() { e.bg.Wait(); close(done) }()
	select {
	case <-done:
	case <-ctx.Done():
		errs = append(errs, ctx.Err())
	}
	return errors.Join(errs...)
}

// background runs work that Close waits for. It does nothing once the engine is closed.
func (e *Engine) background(work func()) {
	e.mu.Lock()
	defer e.mu.Unlock()
	if !e.closed {
		e.bg.Go(work)
	}
}

func (e *Engine) isClosed() bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.closed
}

func errStopping() error {
	return domain.NewError(domain.E_TIMEOUT, "babavoss is stopping")
}

// sweepUntilClosed ends the VMs nobody has used for the idle timeout, and erases the sessions deleted long ago.
func (e *Engine) sweepUntilClosed() {
	e.eraseDeleted()
	erasing := time.NewTicker(eraseEvery)
	defer erasing.Stop()
	ticker := time.NewTicker(min(max(e.cfg.IdleTimeout/4, 10*time.Millisecond), time.Minute))
	defer ticker.Stop()
	for {
		select {
		case <-e.ctx.Done():
			return
		case <-ticker.C:
			e.sweep()
		case <-erasing.C:
			e.eraseDeleted()
		}
	}
}

func (e *Engine) sweep() {
	for _, s := range e.allSlots() {
		// A session whose turn is taken is in use.
		if !s.idleFor(e.cfg.Now(), e.cfg.IdleTimeout) || !s.tryLock() {
			continue
		}
		if s.idleFor(e.cfg.Now(), e.cfg.IdleTimeout) {
			e.unload(context.Background(), s, "idle")
		}
		s.unlock()
	}
}

// onSkillChange moves the running sessions of a skill, the ones someone looks at, and the ones that failed to its new build.
func (e *Engine) onSkillChange(skill string) {
	e.broadcast(ports.SSEGlobalEvent{Type: ports.SkillsChanged, Skill: skill})
	e.background(func() {
		for _, id := range e.concernedBy(skill) {
			s, session, err := e.enter(e.ctx, id)
			if err != nil {
				continue
			}
			e.moveToNewBuild(context.WithoutCancel(e.ctx), s, session)
			s.unlock()
		}
	})
}

// concernedBy returns the ids of the sessions of a skill that are in memory, and of the failed ones that are only saved.
func (e *Engine) concernedBy(skill string) []string {
	var ids []string
	for _, s := range e.allSlots() {
		if s.skill == skill {
			ids = append(ids, s.id)
		}
	}
	saved, err := e.cfg.Store.ListSessions(e.ctx, ports.ListSessionsFilter{Skill: skill})
	if err != nil && e.ctx.Err() == nil {
		log.Printf("the failed sessions of %s were not looked up, so they wait for their next use: %v", skill, err)
	}
	for _, session := range saved {
		if session.Status == domain.StatusError && !slices.Contains(ids, session.SessionID) {
			ids = append(ids, session.SessionID)
		}
	}
	return ids
}

func (e *Engine) moveToNewBuild(ctx context.Context, s *slot, session *domain.Session) {
	if s.vm == nil && !s.hasStreams() && session.Status != domain.StatusError {
		return // it wakes with the new build when someone needs it
	}
	if s.vm != nil && !hasEnded(s.vm) {
		if bundle, _, err := e.program(ctx, session); err == nil && bundle.Hash == s.bundle.Hash {
			// The program is the same, or the session woke with the new one already. The screen can still be another.
			s.sendReload(session.Gen)
			return
		}
	}
	s.reloadScreens = true
	e.unload(ctx, s, "the skill has a new build")
	_ = e.wake(ctx, s, session) // a failure is saved with the session and sent to its streams
}

func (e *Engine) allSlots() []*slot {
	e.mu.Lock()
	defer e.mu.Unlock()
	slots := make([]*slot, 0, len(e.slots))
	for _, s := range e.slots {
		slots = append(slots, s)
	}
	return slots
}

// broadcast tells everyone who follows all sessions what changed.
func (e *Engine) broadcast(event ports.SSEGlobalEvent) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for box := range e.globals {
		box.put(event)
	}
}

func (e *Engine) sessionsChanged(session *domain.Session) {
	e.broadcast(ports.SSEGlobalEvent{Type: ports.SessionsChanged, SessionID: session.SessionID, Skill: session.Skill})
}

// describeEvent adds to an event when it happened and in which session.
func (e *Engine) describeEvent(session *domain.Session, event domain.AuditEvent) domain.AuditEvent {
	event.TS = e.cfg.Now()
	event.SessionID, event.SessionName = session.SessionID, session.Name
	event.Skill, event.Workdir = session.Skill, session.Workdir
	event.Actor = actorOr(event.Actor, domain.ActorSystem)
	return event
}

// record appends an event to the log. What it tells of has happened, so a failure to log it fails nothing else.
func (e *Engine) record(ctx context.Context, session *domain.Session, event domain.AuditEvent) {
	event = e.describeEvent(session, event)
	if _, err := e.cfg.Store.AppendEvent(context.WithoutCancel(ctx), event); err != nil {
		log.Printf("a %s event of %s was not logged: %v", event.Kind, session.Name, err)
		return
	}
	e.auditAppended(session)
}

func (e *Engine) auditAppended(session *domain.Session) {
	e.broadcast(ports.SSEGlobalEvent{Type: ports.AuditAppended, SessionID: session.SessionID, Skill: session.Skill})
}

func actorOr(actor, fallback string) string {
	if actor == "" {
		return fallback
	}
	return actor
}
