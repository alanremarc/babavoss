// The host calls of a program: run, named, scrubbed, and logged.
package app

import (
	"context"
	"encoding/json"
	"errors"
	"sync"
	"sync/atomic"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// vmCalls takes the host calls of one VM. A call comes while a turn is under way, so it never waits for the turn.
type vmCalls struct {
	engine *Engine
	slot   *slot
	about  domain.ProgramAbout

	mu      sync.Mutex
	session domain.Session // without its state

	// refreshing is true while a refresh of the views waits for the turn, which covers every event until then.
	refreshing atomic.Bool
}

var _ ports.VMCalls = (*vmCalls)(nil)

// follow keeps the session that calls are logged for up to date.
func (c *vmCalls) follow(session *domain.Session) {
	if c == nil {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.session = *session
	c.session.State = nil
}

func (c *vmCalls) current() domain.Session {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.session
}

func (c *vmCalls) Call(ctx context.Context, vm ports.VM, call domain.HostCallName, rawParams json.RawMessage, cause ports.CallCause) (any, error) {
	session := c.current()
	var named struct {
		Label string `json:"label"`
	}
	_ = json.Unmarshal(rawParams, &named) // whoever runs the call says what is wrong with its parameters
	decl, unnamed := domain.MatchCallDecl(c.about.Calls, call, named.Label)
	sensitive := decl != nil && decl.Sensitive

	began := time.Now()
	result, err := c.run(ctx, vm, call, rawParams, cause, session)
	event := domain.AuditEvent{
		Kind: domain.EventCall, Actor: cause.Actor, Gen: session.Gen,
		CallName: call, Label: domain.CleanCallLabel(named.Label), Unnamed: unnamed,
		Target:     domain.SummarizeCallTarget(call, rawParams, sensitive),
		CauseActor: cause.Actor, CauseOp: cause.Op,
		Outcome: domain.OutcomeOK, LatencyMS: time.Since(began).Milliseconds(),
	}
	if err != nil {
		event.Outcome = domain.OutcomeFailed
		if errors.Is(err, domain.ErrOff) {
			event.Outcome = domain.OutcomeOff
		}
		event.Reason = domain.SummarizeCallFailure(err.Error(), sensitive)
	}
	c.engine.record(ctx, &session, event)
	return result, err
}

func (c *vmCalls) run(ctx context.Context, vm ports.VM, call domain.HostCallName, rawParams json.RawMessage, cause ports.CallCause, session domain.Session) (any, error) {
	if c.engine.cfg.HostIO == nil {
		return nil, domain.NewError(domain.E_OFF, "this host makes no host calls")
	}
	return c.engine.cfg.HostIO.Execute(ctx, call, rawParams, ports.HostCallContext{
		SessionID: session.SessionID, SessionName: session.Name, Skill: session.Skill,
		Workdir: session.Workdir, Gen: session.Gen,
		Paths: c.about.Paths, Calls: c.about.Calls, Cause: cause,
		EmitWatch: func(event domain.FsWatchEvent) {
			vm.NotifyWatch(event)
			c.refresh(vm)
		},
	})
}

// refresh sends the views that a watched file changed. The gen stays, since the state did not change.
func (c *vmCalls) refresh(vm ports.VM) {
	if !c.refreshing.CompareAndSwap(false, true) {
		return
	}
	e, s := c.engine, c.slot
	e.background(func() {
		err := s.lock(e.ctx)
		c.refreshing.Store(false)
		if err != nil {
			return
		}
		defer s.unlock()
		if s.vm != vm || e.isClosed() {
			return
		}
		ctx := context.WithoutCancel(e.ctx)
		session, err := e.cfg.Store.GetSession(ctx, s.id)
		if err != nil {
			return
		}
		session.Status = domain.StatusActive
		e.sendViews(ctx, s, session, session.Gen, nil)
	})
}
