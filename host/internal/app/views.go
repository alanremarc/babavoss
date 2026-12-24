// Views: rendered, remembered by gen and route, told as differences, and sent to streams.
package app

import (
	"context"
	"reflect"
	"slices"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// viewRing remembers the last views of a session. The oldest one goes first.
type viewRing struct {
	size    int
	entries []viewEntry
}

type viewEntry struct {
	gen   int
	route string
	view  domain.SessionView
}

func (r *viewRing) index(gen int, route string) int {
	return slices.IndexFunc(r.entries, func(entry viewEntry) bool { return entry.gen == gen && entry.route == route })
}

func (r *viewRing) get(gen int, route string) (domain.SessionView, bool) {
	i := r.index(gen, route)
	if i < 0 {
		return domain.SessionView{}, false
	}
	return r.entries[i].view, true
}

func (r *viewRing) put(gen int, route string, view domain.SessionView) {
	if i := r.index(gen, route); i >= 0 {
		r.entries = slices.Delete(r.entries, i, i+1)
	} else if len(r.entries) >= r.size {
		r.entries = slices.Delete(r.entries, 0, 1)
	}
	r.entries = append(r.entries, viewEntry{gen: gen, route: route, view: view})
}

// render asks the program for a view and its text.
func (e *Engine) render(ctx context.Context, s *slot, route, actor string) (domain.SessionView, error) {
	view, err := s.vm.View(ctx, e.turn(actor, "view "+route), route)
	if err != nil {
		return domain.SessionView{}, err
	}
	view.Route = routeOr(view.Route, route)
	if view.Text, err = s.vm.Text(ctx, view); err != nil {
		return domain.SessionView{}, err
	}
	view.Text = domain.SpliceViewActions(view)
	return view, nil
}

// changes tells a view as what changed since a gen, or whole when the view of that gen is no longer known.
func changes(s *slot, session *domain.Session, since int, route string, view domain.SessionView) (*domain.ViewDiff, string) {
	before, known := s.views.get(since, route)
	if !known && since == session.Gen {
		before, known = view, true // whoever is at the current gen misses nothing
	}
	if !known {
		return nil, domain.FormatFullViewText(*session, view)
	}
	diff := domain.ComputeViewDiff(since, before, session.Gen, view)
	return &diff, domain.FormatDiffViewText(*session, view, diff)
}

// View answers with a view, whole or as what changed since a gen.
func (e *Engine) View(ctx context.Context, query ports.ViewQuery) (ports.ViewResult, error) {
	began := time.Now()
	s, session, err := e.enter(ctx, query.Ref)
	if err != nil {
		return ports.ViewResult{}, err
	}
	defer s.unlock()
	// A VM never stops halfway because a caller left.
	ctx = context.WithoutCancel(ctx)
	if err := e.wake(ctx, s, session); err != nil {
		return ports.ViewResult{}, err
	}

	actor := actorOr(query.Actor, domain.ActorAgent)
	route := routeOr(query.Route, session.Route)
	view, err := e.render(ctx, s, route, actor)
	if err != nil {
		return ports.ViewResult{}, err
	}
	result := ports.ViewResult{
		Gen: session.Gen, Full: true, SinceGen: query.Since,
		View: view, Text: domain.FormatFullViewText(*session, view),
	}
	event := domain.AuditEvent{Kind: domain.EventView, Actor: actor, Gen: session.Gen, Route: route, ViewBytes: len(result.Text)}
	if query.Since != nil {
		result.Diff, result.Text = changes(s, session, *query.Since, route, view)
		result.Full = result.Diff == nil
		if !result.Full {
			event.DiffBytes = len(result.Text)
		}
	}
	s.views.put(session.Gen, route, view)

	event.LatencyMS = time.Since(began).Milliseconds()
	e.record(ctx, session, event)
	result.Session = e.info(ctx, *session)
	return result, nil
}

// sendViews sends each stream the view of its route, as it changed since a gen. rendered has views that are known already.
// A view that reads the same at the same gen is not sent again.
func (e *Engine) sendViews(ctx context.Context, s *slot, session *domain.Session, since int, rendered map[string]domain.SessionView) {
	byRoute := map[string][]*stream{}
	for _, st := range s.allStreams() {
		route := routeOr(st.route, session.Route)
		byRoute[route] = append(byRoute[route], st)
	}
	for route, streams := range byRoute {
		event, changed := e.viewEvent(ctx, s, session, since, route, rendered)
		if !changed {
			continue
		}
		for _, st := range streams {
			st.box.put(event)
		}
	}
}

func (e *Engine) viewEvent(ctx context.Context, s *slot, session *domain.Session, since int, route string, rendered map[string]domain.SessionView) (event ports.SessionStreamEvent, changed bool) {
	view, known := rendered[route]
	if !known {
		var err error
		if view, err = e.render(ctx, s, route, domain.ActorSystem); err != nil {
			return errorEventOf(err), true
		}
	}
	if since == session.Gen {
		if before, seen := s.views.get(since, route); seen && reflect.DeepEqual(before, view) {
			return event, false
		}
	}
	var diff *domain.ViewDiff
	text := domain.FormatFullViewText(*session, view)
	if _, seen := s.views.get(since, route); seen {
		diff, text = changes(s, session, since, route, view)
	}
	s.views.put(session.Gen, route, view)
	return viewChange(session.Gen, view, text, diff), true
}
