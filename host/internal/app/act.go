// Acts: checked against the expected gen, run step by step, and saved before they are answered.
package app

import (
	"context"
	"errors"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// Act runs the steps of a command until one is refused.
func (e *Engine) Act(ctx context.Context, cmd ports.ActCommand) (ports.ActOutcome, error) {
	if len(cmd.Steps) == 0 {
		return ports.ActOutcome{}, domain.NewError(domain.E_INVALID, "an act needs an action")
	}
	for i, step := range cmd.Steps {
		if step.Action == "" {
			return ports.ActOutcome{}, domain.NewError(domain.E_INVALID, "step %d needs an action", i+1)
		}
	}
	began := time.Now()
	s, session, err := e.enter(ctx, cmd.Ref)
	if err != nil {
		return ports.ActOutcome{}, err
	}
	defer s.unlock()
	// From here on the caller may leave, but a write is never cut in half.
	ctx = context.WithoutCancel(ctx)
	if err := e.wake(ctx, s, session); err != nil {
		return ports.ActOutcome{}, err
	}

	actor := actorOr(cmd.Actor, domain.ActorAgent)
	route := routeOr(cmd.Steps[0].Route, session.Route)
	if cmd.IfGen != nil && *cmd.IfGen != session.Gen {
		return e.conflict(ctx, s, session, cmd, route, actor, began)
	}

	start := session.Gen
	outcome := ports.ActOutcome{}
	for i, step := range cmd.Steps {
		route = routeOr(step.Route, route)
		result, view, err := e.step(ctx, s, session, step, route, actor)
		if err != nil {
			if session.Gen > start {
				code := domain.E_PROGRAM
				if known, ok := errors.AsType[*domain.Error](err); ok {
					code = known.Code
				}
				return ports.ActOutcome{}, domain.NewError(code, "step %d (%s) failed after committing through gen %d: %v", i+1, step.Action, session.Gen, err)
			}
			return ports.ActOutcome{}, err
		}
		outcome.Result = result
		if !result.OK {
			outcome.View = nil
			break
		}
		route = routeOr(result.Route, route)
		outcome.View = &view
	}

	outcome.Gen = session.Gen
	if outcome.View == nil {
		// The answer is the refusal. It stands without a view that cannot be shown.
		if view, err := e.render(ctx, s, route, actor); err == nil {
			s.views.put(session.Gen, route, view)
			outcome.View = &view
		}
	}
	switch {
	case outcome.View == nil:
	case start == session.Gen: // nothing was done, so the caller needs all of what it can do
		outcome.Text = domain.FormatFullViewText(*session, *outcome.View)
	default:
		_, outcome.Text = changes(s, session, start, route, *outcome.View)
	}
	outcome.Session = e.info(ctx, *session)
	return outcome, nil
}

// step runs one action and saves what it did as the next gen. The view is the one after it, when it was accepted.
func (e *Engine) step(ctx context.Context, s *slot, session *domain.Session, step ports.ActStep, route, actor string) (domain.ActResult, domain.SessionView, error) {
	began := time.Now()
	event := domain.AuditEvent{
		Kind: domain.EventAct, Actor: actor, Action: step.Action, Route: route,
		Gen: session.Gen, GenBefore: session.Gen, GenAfter: session.Gen,
	}
	// What the VM holds is no longer what is saved, so the next request starts it again from there.
	discard := func(err error) (domain.ActResult, domain.SessionView, error) {
		event.Reason = err.Error()
		event.LatencyMS = time.Since(began).Milliseconds()
		e.record(ctx, session, event)
		e.unload(ctx, s, "the action "+step.Action+" failed")
		return domain.ActResult{}, domain.SessionView{}, err
	}

	result, err := s.vm.Act(ctx, e.turn(actor, "act "+step.Action), step.Action, step.Payload, route)
	if err != nil {
		return discard(err)
	}
	if !result.OK {
		result.Status = 422
		if result.Reason == "" {
			result.Reason = "the program refused the action and gave no reason"
		}
		event.Status, event.Reason = 422, result.Reason
		event.LatencyMS = time.Since(began).Milliseconds()
		e.record(ctx, session, event)
		return result, domain.SessionView{}, nil
	}
	result.Status = 200

	next := *session
	next.Gen++
	next.Schema, next.Hash, next.UpdatedAt = s.schema, s.bundle.Hash, e.cfg.Now()
	next.Route = routeOr(result.Route, session.Route)
	viewRoute := routeOr(result.Route, route)
	if next.State, err = dump(ctx, s.vm); err != nil {
		return discard(err)
	}
	view, err := e.render(ctx, s, viewRoute, actor)
	if err != nil {
		return discard(err)
	}
	next.Title = titleOr(view.Title, session.Title)

	var snapshot *domain.Snapshot
	if hasState(session) && (session.Schema != s.schema || session.Hash != s.bundle.Hash) {
		snapshot = snapshotOf(session, domain.SnapshotMigration, e.cfg.Now())
	}
	event.Gen, event.GenAfter = next.Gen, next.Gen
	event.Status, event.Summary = 200, result.Summary
	event.LatencyMS = time.Since(began).Milliseconds()
	if err := e.commit(ctx, session, next, snapshot, event); err != nil {
		event.Gen, event.GenAfter = session.Gen, session.Gen
		event.Status, event.Summary = 0, ""
		return discard(err)
	}
	before := session.Gen
	*session = next
	s.calls.follow(session)

	s.views.put(session.Gen, viewRoute, view)
	e.sendViews(ctx, s, session, before, map[string]domain.SessionView{viewRoute: view})
	e.sessionsChanged(session)
	return result, view, nil
}

// commit saves the session after a write, with the event that tells of it.
func (e *Engine) commit(ctx context.Context, session *domain.Session, next domain.Session, snapshot *domain.Snapshot, event domain.AuditEvent) error {
	event = e.describeEvent(session, event)
	err := e.cfg.Store.CommitMutation(ctx, ports.MutationCommit{
		Session: next, ExpectedGen: session.Gen, Snapshot: snapshot, Event: &event,
	})
	if err != nil {
		return err
	}
	if snapshot != nil {
		e.hasSnapshot(session.SessionID)
	}
	e.auditAppended(session)
	return nil
}

// conflict answers a command that expected another gen with what the session is now.
func (e *Engine) conflict(ctx context.Context, s *slot, session *domain.Session, cmd ports.ActCommand, route, actor string, began time.Time) (ports.ActOutcome, error) {
	view, err := e.render(ctx, s, route, actor)
	if err != nil {
		return ports.ActOutcome{}, err
	}
	expected := *cmd.IfGen
	diff, text := changes(s, session, expected, route, view)
	s.views.put(session.Gen, route, view)
	e.record(ctx, session, domain.AuditEvent{
		Kind: domain.EventAct, Actor: actor, Action: cmd.Steps[0].Action, Route: route,
		Gen: session.Gen, GenBefore: session.Gen, GenAfter: session.Gen, Status: 409,
		Reason:    domain.NewError(domain.E_CONFLICT, "expected gen %d, not %d", expected, session.Gen).Message,
		LatencyMS: time.Since(began).Milliseconds(),
	})
	return ports.ActOutcome{
		Session: e.info(ctx, *session), Gen: session.Gen, View: &view, Text: text,
		Conflict: &ports.ActConflict{ExpectedGen: expected, CurrentGen: session.Gen, Diff: diff, View: view, Text: text},
	}, nil
}
