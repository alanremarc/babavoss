// The streams that follow one session, or what changes across all of them.
package app

import (
	"context"
	"errors"
	"slices"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// maxWaitingEvents is how many events wait for a slow reader. The oldest go first: each view is whole.
const maxWaitingEvents = 64

// SubscribeView follows a session until ctx ends. A session that cannot run is followed too, and starts with its error.
func (e *Engine) SubscribeView(ctx context.Context, sub ports.ViewSubscription) (<-chan ports.SessionStreamEvent, error) {
	s, session, err := e.enter(ctx, sub.Ref)
	if err != nil {
		return nil, err
	}
	defer s.unlock()
	inside := context.WithoutCancel(ctx)

	var first ports.SessionStreamEvent
	if err := e.wake(inside, s, session); err != nil {
		if session.Status != domain.StatusError {
			return nil, err
		}
		first = errorEventOf(err)
	} else {
		route := routeOr(sub.Route, session.Route)
		view, err := e.render(inside, s, route, domain.ActorSystem)
		if err != nil {
			return nil, err
		}
		s.views.put(session.Gen, route, view)
		first = viewChange(session.Gen, view, domain.FormatFullViewText(*session, view), nil)
	}

	st := &stream{route: sub.Route, viewer: sub.Viewer, box: newMailbox(func(waiting []ports.SessionStreamEvent, event ports.SessionStreamEvent) []ports.SessionStreamEvent {
		if len(waiting) >= maxWaitingEvents {
			waiting = waiting[1:]
		}
		return append(waiting, event)
	})}
	st.box.put(first)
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
