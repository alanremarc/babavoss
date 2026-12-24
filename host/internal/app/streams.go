// The streams that follow one session, or what changes across all of them.
package app

import (
	"context"
	"errors"
	"reflect"
	"slices"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// maxWaitingEvents is how many events wait for a slow reader. The oldest go first: each view is whole.
const maxWaitingEvents = 64

// SubscribeView follows a session until ctx ends. A session that cannot run, or cannot show the route, is followed too, and
// starts with its error.
func (e *Engine) SubscribeView(ctx context.Context, sub ports.ViewSubscription) (<-chan ports.SessionStreamEvent, error) {
	s, session, err := e.enter(ctx, sub.Ref)
	if err != nil {
		return nil, err
	}
	defer s.unlock()
	inside := context.WithoutCancel(ctx)

	st := &stream{route: sub.Route, viewer: sub.Viewer, box: newMailbox(func(waiting []ports.SessionStreamEvent, event ports.SessionStreamEvent) []ports.SessionStreamEvent {
		if len(waiting) >= maxWaitingEvents {
			waiting = waiting[1:]
		}
		return append(waiting, event)
	})}
	if err := e.wake(inside, s, session); err != nil {
		if session.Status != domain.StatusError {
			return nil, err
		}
		st.tellError(errorEventOf(err))
	} else {
		route := routeOr(sub.Route, session.Route)
		if view, err := e.render(inside, s, route, domain.ActorSystem); err != nil {
			st.tellError(errorEventOf(err)) // a refused stream would make a screen load again and again
		} else {
			s.views.put(session.Gen, route, view)
			st.tell(session, view)
		}
	}
	s.join(st)
	if e.isClosed() { // Close may have looked at the streams before this one joined
		st.box.close()
	}
	if st.viewer {
		e.sessionsChanged(session)
	}

	out := make(chan ports.SessionStreamEvent)
	go func() {
		defer close(out)
		st.box.deliver(ctx, out)
		s.leave(st, e.cfg.Now())
		if st.viewer {
			e.sessionsChanged(session)
		}
	}()
	return out, nil
}

// SubscribeGlobal follows what changes across sessions until ctx ends.
func (e *Engine) SubscribeGlobal(ctx context.Context) (<-chan ports.SSEGlobalEvent, error) {
	// An event only says to read a list again, so one that already waits says it for both.
	box := newMailbox(func(waiting []ports.SSEGlobalEvent, event ports.SSEGlobalEvent) []ports.SSEGlobalEvent {
		if slices.Contains(waiting, event) {
			return waiting
		}
		return append(waiting, event)
	})
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		return nil, errStopping()
	}
	e.globals[box] = struct{}{}
	e.mu.Unlock()

	out := make(chan ports.SSEGlobalEvent)
	go func() {
		defer close(out)
		box.deliver(ctx, out)
		e.mu.Lock()
		delete(e.globals, box)
		e.mu.Unlock()
	}()
	return out, nil
}

// tell sends a view as it changed since the last one of this stream, or whole when that one was of another route. A view that
// reads the same at the same gen is not sent again. The caller holds the turn.
func (st *stream) tell(session *domain.Session, view domain.SessionView) {
	from, before := st.lastGen, st.lastView
	if before != nil && from == session.Gen && reflect.DeepEqual(*before, view) {
		return
	}
	var diff *domain.ViewDiff
	text := domain.FormatFullViewText(*session, view)
	if before != nil && before.Route == view.Route {
		computed := domain.ComputeViewDiff(from, *before, session.Gen, view)
		diff, text = &computed, domain.FormatDiffViewText(*session, view, computed)
	}
	st.lastGen, st.lastView = session.Gen, &view
	st.box.put(viewChange(session.Gen, view, text, diff))
}

// tellError sends an error. The next view is sent whole, also when it reads as it did before. The caller holds the turn.
func (st *stream) tellError(event ports.SessionStreamEvent) {
	st.lastView = nil
	st.box.put(event)
}

func viewChange(gen int, view domain.SessionView, text string, diff *domain.ViewDiff) ports.SessionStreamEvent {
	return ports.SessionStreamEvent{
		Kind:       ports.SessionEventViewChange,
		ViewChange: &ports.SSEViewChangeEvent{Gen: gen, View: view, Text: text, Diff: diff},
	}
}

func errorEvent(code domain.ErrorCode, message string) ports.SessionStreamEvent {
	return ports.SessionStreamEvent{
		Kind:  ports.SessionEventError,
		Error: &ports.SSESessionErrorEvent{Code: code, Message: message},
	}
}

func errorEventOf(err error) ports.SessionStreamEvent {
	if known, ok := errors.AsType[*domain.Error](err); ok {
		return errorEvent(known.Code, known.Message)
	}
	return errorEvent(domain.E_PROGRAM, err.Error())
}
