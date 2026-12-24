// The life of a session's VM: found, checked, booted, and ended.
package app

import (
	"bytes"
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
		session.Status, session.Error = domain.StatusActive, ""
		return nil
	}
	if s.vm != nil {
		e.unload(ctx, s, "the program ended", false)
	}
	if err := e.boot(ctx, s, session, false); err != nil {
		return err
	}
	if s.reloadScreens {
		s.sendReload(session.Gen)
		s.reloadScreens = false
	}
	e.sendViews(ctx, s, session, session.Gen, nil)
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

// boot starts a VM from the saved state and saves what boot made of it, at the same gen. A failure is saved with the
// session, whose state stays as it was. retitle takes the title from the program even when the session has one.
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
	if s.prior == nil && hadState && (session.Schema != next.schema || session.Hash != next.bundle.Hash) {
		s.prior = snapshotOf(session, domain.SnapshotMigration, e.cfg.Now())
	}
	if !hadState || session.Error != "" || !sameSaved(session, &next.session) {
		if err := e.cfg.Store.CommitMutation(ctx, ports.MutationCommit{Session: next.session, ExpectedGen: session.Gen}); err != nil {
			e.stop(s.id, vm)
			return err
		}
	}
	*session = next.session
	session.Status, session.Error = domain.StatusActive, ""

	s.vm, s.bundle, s.schema, s.calls = vm, next.bundle, next.schema, calls
	s.setActive(true)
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
	// The state from before a migration is what an undo needs to get out of here.
	e.keepPrior(ctx, s, session)
	if err := e.cfg.Store.SetSessionError(ctx, session.SessionID, message, e.cfg.Now()); err != nil {
		log.Printf("the error of %s was not saved: %v", session.Name, err)
	}
	session.Status, session.Error = domain.StatusError, message
	e.record(ctx, session, domain.AuditEvent{
		Kind: domain.EventVM, Gen: session.Gen, FromStatus: from, ToStatus: domain.StatusError,
		Reason: message, PRNGSeed: seed, LatencyMS: took.Milliseconds(),
	})
	s.send(errorEvent(code, message))
	if before != message {
		e.sessionsChanged(session)
	}
}

// unload ends the VM of a slot whose turn the caller holds. final also saves the state from before a migration, which
// otherwise waits for the first write.
func (e *Engine) unload(ctx context.Context, s *slot, reason string, final bool) {
	if s.vm == nil {
		return
	}
	vm := s.vm
	s.vm, s.bundle, s.schema, s.calls = nil, nil, "", nil
	s.setActive(false)
	e.stop(s.id, vm)

	session, err := e.cfg.Store.GetSession(ctx, s.id)
	if err != nil {
		return // it is gone, and so is what there was to tell
	}
	if final {
		e.keepPrior(ctx, s, session)
	}
	e.record(ctx, session, domain.AuditEvent{
		Kind: domain.EventVM, Gen: session.Gen, FromStatus: domain.StatusActive, ToStatus: domain.StatusIdle, Reason: reason,
	})
	e.sessionsChanged(session)
}

// keepPrior saves the state from before a migration as a snapshot, when no write has done so yet.
func (e *Engine) keepPrior(ctx context.Context, s *slot, session *domain.Session) {
	if s.prior == nil {
		return
	}
	snapshot := s.prior
	s.prior = nil
	if session.Gen != snapshot.Gen {
		return
	}
	err := e.cfg.Store.CommitMutation(ctx, ports.MutationCommit{Session: *session, ExpectedGen: session.Gen, Snapshot: snapshot})
	if err != nil {
		log.Printf("the state of %s before its migration was not kept: %v", session.Name, err)
		return
	}
	e.hasSnapshot(session.SessionID)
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
		e.unload(context.WithoutCancel(e.ctx), s, "the program ended", false)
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

// sameSaved reports whether a boot left what is saved as it was.
func sameSaved(a, b *domain.Session) bool {
	return a.Title == b.Title && a.Source == b.Source && a.Schema == b.Schema && a.Hash == b.Hash && a.Route == b.Route &&
		bytes.Equal(compactJSON(a.State), compactJSON(b.State))
}

func compactJSON(raw json.RawMessage) []byte {
	var out bytes.Buffer
	if json.Compact(&out, raw) != nil {
		return raw
	}
	return out.Bytes()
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
