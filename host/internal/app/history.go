// Going back and starting over: reset, undo, snapshots, forks, and sessions that travel as JSON.
package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// ResetSession starts a session over at the next gen. It also gets a session going again whose state no longer boots.
func (e *Engine) ResetSession(ctx context.Context, ref, actor string) (ports.SessionInfo, error) {
	s, session, err := e.enter(ctx, ref)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	defer s.unlock()

	next := *session
	next.Schema, next.Hash, next.State = "", "", json.RawMessage("null")
	next.Route = domain.DefaultRoute
	return e.replace(context.WithoutCancel(ctx), s, session, next, domain.SnapshotReset, actor, "started over")
}

// UndoSession brings a snapshot back at the next gen. What it replaces is kept as a snapshot too, so an undo can be undone.
func (e *Engine) UndoSession(ctx context.Context, ref string, gen *int, actor string) (ports.SessionInfo, error) {
	s, session, err := e.enter(ctx, ref)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	defer s.unlock()

	target, err := e.snapshot(ctx, session, gen)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	next := *session
	next.Schema, next.Hash, next.State = target.Schema, target.Hash, target.State
	return e.replace(context.WithoutCancel(ctx), s, session, next, domain.SnapshotUndo, actor, fmt.Sprintf("back to gen %d", target.Gen))
}

func (e *Engine) snapshot(ctx context.Context, session *domain.Session, gen *int) (*domain.Snapshot, error) {
	if gen != nil {
		snapshot, err := e.cfg.Store.GetSnapshot(ctx, session.SessionID, *gen)
		if errors.Is(err, domain.ErrNotFound) {
			return nil, domain.NewError(domain.E_NOT_FOUND, "%s has no snapshot at gen %d", session.Name, *gen)
		}
		return snapshot, err
	}
	snapshots, err := e.cfg.Store.ListSnapshots(ctx, session.SessionID)
	if err != nil {
		return nil, err
	}
	if len(snapshots) == 0 {
		return nil, domain.NewError(domain.E_NOT_FOUND, "%s has no snapshot to go back to", session.Name)
	}
	return &snapshots[0], nil
}

// replace puts another state in place of the current one, which it keeps as a snapshot, and boots it.
func (e *Engine) replace(ctx context.Context, s *slot, session *domain.Session, next domain.Session, reason domain.SnapshotReason, actor, summary string) (ports.SessionInfo, error) {
	next.Gen = session.Gen + 1
	next.UpdatedAt = e.cfg.Now()
	// A state that nothing can run stays out: the current one may still work.
	if _, _, err := e.program(ctx, &next); err != nil {
		return ports.SessionInfo{}, err
	}

	var snapshot *domain.Snapshot
	switch {
	case s.prior != nil: // the state as its own build saved it, not as the new one migrated it
		snapshot = snapshotOf(session, reason, e.cfg.Now())
		snapshot.Schema, snapshot.Hash, snapshot.State = s.prior.Schema, s.prior.Hash, s.prior.State
	case hasState(session):
		snapshot = snapshotOf(session, reason, e.cfg.Now())
	}
	err := e.commit(ctx, session, next, snapshot, domain.AuditEvent{
		Kind: domain.EventAct, Actor: actorOr(actor, domain.ActorAgent), Action: string(reason), Status: 200,
		Gen: next.Gen, GenBefore: session.Gen, GenAfter: next.Gen, Summary: summary,
	})
	if err != nil {
		return ports.SessionInfo{}, err
	}
	s.prior = nil
	before := session.Gen
	e.unload(ctx, s, string(reason), false)

	next.Status, next.Error = domain.StatusIdle, ""
	if err := e.boot(ctx, s, &next, true); err != nil {
		return ports.SessionInfo{}, err
	}
	e.sendViews(ctx, s, &next, before, nil)
	e.sessionsChanged(&next)
	return e.info(ctx, next), nil
}

// ListSnapshots returns what an undo can bring back, the newest first.
func (e *Engine) ListSnapshots(ctx context.Context, ref string) ([]domain.Snapshot, error) {
	session, err := e.find(ctx, ref)
	if err != nil {
		return nil, err
	}
	return e.cfg.Store.ListSnapshots(ctx, session.SessionID)
}

// ForkSession copies a session, as it is or as it was at a snapshot, into a new one.
func (e *Engine) ForkSession(ctx context.Context, ref string, gen *int, name string) (ports.SessionInfo, error) {
	session, err := e.find(ctx, ref)
	if err != nil {
		return ports.SessionInfo{}, err
	}
	if gen != nil && *gen == session.Gen {
		gen = nil // the current state needs no snapshot
	}
	if gen != nil {
		if _, err := e.snapshot(ctx, session, gen); err != nil {
			return ports.SessionInfo{}, err
		}
	}
	var fork *domain.Session
	err = e.withName(ctx, name, func(id, name string) error {
		fork, err = e.cfg.Store.ForkSession(ctx, session.SessionID, gen, id, name, e.cfg.Now())
		return err
	})
	if err != nil {
		return ports.SessionInfo{}, err
	}
	e.sessionsChanged(fork)
	return e.info(ctx, *fork), nil
}

// ExportSession returns a session as it travels.
func (e *Engine) ExportSession(ctx context.Context, ref string) (domain.ExportedSession, error) {
	session, err := e.find(ctx, ref)
	if err != nil {
		return domain.ExportedSession{}, err
	}
	return session.Export(), nil
}

// ImportSession makes a session from one that travelled. Its skill is needed only when it wakes.
func (e *Engine) ImportSession(ctx context.Context, exported domain.ExportedSession) (ports.SessionInfo, error) {
	if err := exported.Validate(); err != nil {
		return ports.SessionInfo{}, err
	}
	now := e.cfg.Now()
	session := domain.Session{
		Title: exported.Title, Skill: exported.Skill, Source: exported.Source, Schema: exported.Schema,
		Gen: exported.Gen, Route: domain.DefaultRoute, State: exported.State, Workdir: e.localWorkdir(exported.Workdir),
		Status: domain.StatusIdle, CreatedAt: now, UpdatedAt: now,
	}
	if !hasState(&session) {
		session.Schema, session.State = "", json.RawMessage("null")
	}
	create := func(id, name string) error {
		session.SessionID, session.Name = id, name
		return e.cfg.Store.CreateSession(ctx, session)
	}
	name := exported.Name
	if domain.IsReservedSessionName(name) {
		name = ""
	}
	err := e.withName(ctx, name, create)
	if name != "" && errors.Is(err, domain.ErrConflict) {
		err = e.withName(ctx, "", create)
	}
	if err != nil {
		return ports.SessionInfo{}, err
	}
	e.sessionsChanged(&session)
	return e.info(ctx, session), nil
}
