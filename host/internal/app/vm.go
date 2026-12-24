// The life of a session's VM: found, checked, booted, and ended.
package app

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// program finds the build that can run a session, and the schema it writes.
func (e *Engine) program(ctx context.Context, session *domain.Session) (*domain.SkillBundle, string, error) {
	bundle, err := e.runnable(ctx, session.Workdir, session.Skill)
	if err != nil {
		return nil, "", err
	}
	schema, err := domain.ValidateSchemas(bundle.Schemas)
	if err != nil {
		return nil, "", err
	}
	if session.Schema != "" && !domain.SupportsSchema(bundle.Schemas, session.Schema) {
		return nil, "", domain.NewError(domain.E_SCHEMA, "needs %s", session.Schema)
	}
	return bundle, schema, nil
}

func (e *Engine) runnable(ctx context.Context, workdir, skill string) (*domain.SkillBundle, error) {
	bundle, err := e.cfg.Skills.Find(ctx, workdir, skill)
	if errors.Is(err, domain.ErrNotFound) {
		return nil, domain.NewError(domain.E_PROGRAM, "the skill %q has no built program", skill)
	}
	if err != nil {
		return nil, err
	}
	if bundle.Broken != "" {
		return nil, domain.NewError(domain.E_PROGRAM, "the skill %q cannot run: %s", skill, bundle.Broken)
	}
	return bundle, nil
}

// wake makes sure the session's VM runs. Streams that were open before a new VM get what it shows.
func (e *Engine) wake(ctx context.Context, s *slot, session *domain.Session) error {
	if s.vm != nil && !hasEnded(s.vm) {
		if bundle, err := e.cfg.Skills.Find(ctx, session.Workdir, session.Skill); err == nil && bundle.Hash == s.bundle.Hash {
			session.Status, session.Error = domain.StatusActive, ""
			return nil
		}
		s.reloadScreens = true
		e.unload(ctx, s, "the skill has a new build")
	} else if s.vm != nil {
		e.unload(ctx, s, "the program ended")
	}
	if err := e.boot(ctx, s, session, false); err != nil {
		return err
	}
	if s.reloadScreens {
		s.sendReload(session.Gen)
		s.reloadScreens = false
	}
	e.sendViews(ctx, s, session, nil)
	return nil
}

func hasEnded(vm ports.VM) bool {
	select {
	case <-vm.Done():
		return true
	default:
		return false
	}
}

// boot starts a VM from the saved state. What boot made of it is saved, at the same gen, only for a new or reset session.
// Any other session keeps its saved state, schema, and hash until its first write. A failure is saved with the session, whose
// state stays as it was. retitle takes the title from the program even when the session has one.
func (e *Engine) boot(ctx context.Context, s *slot, session *domain.Session, retitle bool) error {
	seed := newID(16)
	began := time.Now()
	next, vm, calls, err := e.start(ctx, s, session, seed, retitle)
	if err != nil {
		e.fail(ctx, s, session, seed, err, time.Since(began))
		return err
	}

	from := session.Status
	hadState := hasState(session)
	if !hadState {
		if err := e.cfg.Store.CommitMutation(ctx, ports.MutationCommit{Session: next.session, ExpectedGen: session.Gen}); err != nil {
			e.stop(s.id, vm)
			return err
		}
		*session = next.session
	} else {
		if session.Error != "" {
			if err := e.cfg.Store.SetSessionError(ctx, session.SessionID, "", e.cfg.Now()); err != nil {
				e.stop(s.id, vm)
				return err
			}
			session.Error = ""
		}
		var patch ports.SessionMetaPatch
		if next.session.Title != session.Title {
			title := next.session.Title
			patch.Title = &title
		}
		if next.session.Source != session.Source {
			source := next.session.Source
			patch.Source = &source
		}
		if patch.Title != nil || patch.Source != nil {
			if err := e.cfg.Store.UpdateSessionMeta(ctx, session.SessionID, patch, e.cfg.Now()); err != nil {
				e.stop(s.id, vm)
				return err
			}
			session.Title, session.Source = next.session.Title, next.session.Source
		}
	}
	session.Status, session.Error = domain.StatusActive, ""

	s.vm, s.bundle, s.schema, s.calls = vm, next.bundle, next.schema, calls
	s.setActive(true, next.schema, next.bundle.Hash)
	calls.follow(session)
	e.record(ctx, session, domain.AuditEvent{
		Kind: domain.EventVM, Gen: session.Gen, FromStatus: from, ToStatus: domain.StatusActive,
		PRNGSeed: seed, LatencyMS: time.Since(began).Milliseconds(),
	})
	e.sessionsChanged(session)
	e.background(func() { e.noticeEnd(s, vm) })
	return nil
}

// booted is what a VM that has booted gives its session.
type booted struct {
	session domain.Session
	bundle  *domain.SkillBundle
	schema  string
}

func (e *Engine) start(ctx context.Context, s *slot, session *domain.Session, seed string, retitle bool) (booted, ports.VM, *vmCalls, error) {
	bundle, schema, err := e.program(ctx, session)
	if err != nil {
		return booted{}, nil, nil, err
	}
	calls := &vmCalls{engine: e, slot: s, about: bundle.About}
	calls.follow(session)

	launchCtx, cancel := context.WithTimeout(ctx, launchTimeout)
	defer cancel()
	vm, err := e.cfg.VM.Launch(launchCtx, ports.VMSpec{
		SessionID: session.SessionID, Skill: session.Skill, Hash: bundle.Hash, Code: bundle.Code,
		Seed: seed, StartedAt: e.cfg.Now(), Calls: calls,
	})
	if err != nil {
		return booted{}, nil, nil, err
	}

	next := *session
	next.Schema, next.Hash, next.Error = schema, bundle.Hash, ""
	if bundle.Source != "" {
		next.Source = bundle.Source
	} else if bundle.About.Source != "" {
		next.Source = bundle.About.Source
	}
	next.Route = routeOr(session.Route, domain.DefaultRoute)
	err = func() error {
		var found *domain.BootFound
		if hasState(session) {
			found = &domain.BootFound{Schema: session.Schema, Hash: session.Hash, State: session.State}
		} else {
			next.UpdatedAt = e.cfg.Now()
		}
		if err := vm.Boot(ctx, e.turn(domain.ActorSystem, "boot"), found); err != nil {
			return err
		}
		if next.State, err = dump(ctx, vm); err != nil {
			return err
		}
		if session.Title == "" || retitle {
			view, err := vm.View(ctx, e.turn(domain.ActorSystem, "view "+next.Route), next.Route)
			if err != nil {
				return err
			}
			next.Title = titleOr(view.Title, session.Title)
		}
		return nil
	}()
	if err != nil {
		e.stop(s.id, vm)
		return booted{}, nil, nil, err
	}
	return booted{session: next, bundle: bundle, schema: schema}, vm, calls, nil
}

// fail saves why a session cannot run, and tells its streams.
func (e *Engine) fail(ctx context.Context, s *slot, session *domain.Session, seed string, cause error, took time.Duration) {
	code, message := domain.E_PROGRAM, cause.Error()
	if known, ok := errors.AsType[*domain.Error](cause); ok {
		code, message = known.Code, known.Message
	}
	from, before := session.Status, session.Error
	if err := e.cfg.Store.SetSessionError(ctx, session.SessionID, message, e.cfg.Now()); err != nil {
		log.Printf("the error of %s was not saved: %v", session.Name, err)
	}
	session.Status, session.Error = domain.StatusError, message
	e.record(ctx, session, domain.AuditEvent{
		Kind: domain.EventVM, Gen: session.Gen, FromStatus: from, ToStatus: domain.StatusError,
		Reason: message, PRNGSeed: seed, LatencyMS: took.Milliseconds(),
	})
	for _, st := range s.allStreams() {
		st.tellError(errorEvent(code, message))
	}
	if before != message {
		e.sessionsChanged(session)
	}
}

// unload ends the VM of a slot whose turn the caller holds.
func (e *Engine) unload(ctx context.Context, s *slot, reason string) {
	if s.vm == nil {
		return
	}
	vm := s.vm
	s.vm, s.bundle, s.schema, s.calls = nil, nil, "", nil
	s.setActive(false, "", "")
	e.stop(s.id, vm)

	session, err := e.cfg.Store.GetSession(ctx, s.id)
	if err != nil {
		return // it is gone, and so is what there was to tell
	}
	e.record(ctx, session, domain.AuditEvent{
		Kind: domain.EventVM, Gen: session.Gen, FromStatus: domain.StatusActive, ToStatus: domain.StatusIdle, Reason: reason,
	})
	e.sessionsChanged(session)
}

// stop ends a VM and its watches.
func (e *Engine) stop(sessionID string, vm ports.VM) {
	ctx, cancel := context.WithTimeout(context.Background(), stopTimeout)
	defer cancel()
	if err := vm.Stop(ctx); err != nil {
		log.Printf("the VM of session %s did not stop: %v", sessionID, err)
	}
	if e.cfg.HostIO != nil {
		if err := e.cfg.HostIO.CloseWatches(sessionID); err != nil {
			log.Printf("the watches of session %s did not close: %v", sessionID, err)
		}
	}
}

// noticeEnd clears a VM that ends by itself.
func (e *Engine) noticeEnd(s *slot, vm ports.VM) {
	select {
	case <-vm.Done():
	case <-e.ctx.Done():
		return
	}
	if s.lock(e.ctx) != nil {
		return
	}
	defer s.unlock()
	if s.vm == vm {
		e.unload(context.WithoutCancel(e.ctx), s, "the program ended")
	}
}

func (e *Engine) turn(actor, op string) ports.VMTurn {
	return ports.VMTurn{At: e.cfg.Now(), Cause: ports.CallCause{Actor: actor, Op: op}}
}

func dump(ctx context.Context, vm ports.VM) (json.RawMessage, error) {
	state, err := vm.Dump(ctx)
	if err != nil {
		return nil, err
	}
	if !json.Valid(state) {
		return nil, domain.NewError(domain.E_PROGRAM, "dump() returned no JSON")
	}
	return state, nil
}

func hasState(session *domain.Session) bool {
	return session.Schema != "" && len(session.State) > 0 && string(session.State) != "null"
}

func snapshotOf(session *domain.Session, reason domain.SnapshotReason, now time.Time) *domain.Snapshot {
	return &domain.Snapshot{
		SessionID: session.SessionID, Gen: session.Gen, Schema: session.Schema, Hash: session.Hash,
		Reason: reason, State: session.State, CreatedAt: now,
	}
}

func newID(bytes int) string {
	raw := make([]byte, bytes)
	_, _ = rand.Read(raw) // never fails
	return hex.EncodeToString(raw)
}

func routeOr(route, fallback string) string {
	if route == "" {
		return fallback
	}
	return route
}

func titleOr(title, fallback string) string {
	if strings.TrimSpace(title) == "" {
		return fallback
	}
	return title
}
