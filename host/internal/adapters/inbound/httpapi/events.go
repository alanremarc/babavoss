// The event streams (SSE) of one session and of the whole daemon.
package httpapi

import (
	"encoding/json"
	"fmt"
	"net/http"
	"reflect"
	"time"

	"github.com/alanremarc/babavoss/host/internal/ports"
)

// sessionEvents streams a session. With since, it starts silent when nothing changed since that gen, and otherwise with
// what did, or with the whole view when the engine no longer knows that gen.
func (s *Server) sessionEvents(w http.ResponseWriter, r *http.Request) error {
	query := r.URL.Query()
	since, err := genParam(query, "since")
	if err != nil {
		return err
	}
	viewer := query.Get("viewer") == "1" || query.Get("viewer") == "true"
	sub := ports.ViewSubscription{Ref: r.PathValue("ref"), Route: query.Get("route"), Viewer: viewer}
	var missed *ports.ViewResult
	if since != nil {
		// This comes before the subscription, whose own first view would make a gen look known that nobody has read.
		told, err := s.engine.View(r.Context(), ports.ViewQuery{
			Ref: sub.Ref, Route: sub.Route, Since: since, Actor: s.actor(r, query.Get("actor")),
		})
		if err == nil { // the subscription says what is wrong otherwise
			missed = &told
		}
	}
	events, err := s.engine.SubscribeView(r.Context(), sub)
	if err != nil {
		return err
	}

	out := openStream(w)
	return follow(r, out, events, func(event ports.SessionStreamEvent) error {
		change := event.ViewChange
		// A view that came in between is another one than was missed, and goes out whole.
		if told := missed; told != nil && change != nil && change.Gen == told.Gen && reflect.DeepEqual(change.View, told.View) {
			if told.Gen <= *since && !told.Full { // at the same gen, only a view that reads the same is told as a difference
				missed = nil
				return nil
			}
			change = &ports.SSEViewChangeEvent{Gen: told.Gen, View: told.View, Text: told.Text, Diff: told.Diff}
		}
		missed = nil
		switch event.Kind {
		case ports.SessionEventViewChange:
			return out.send(string(event.Kind), change)
		case ports.SessionEventReload:
			return out.send(string(event.Kind), event.Reload)
		case ports.SessionEventAppearance:
			return out.send(string(event.Kind), event.Appearance)
		case ports.SessionEventError:
			return out.send(string(event.Kind), event.Error)
		default:
			return nil
		}
	})
}

func (s *Server) globalEvents(w http.ResponseWriter, r *http.Request) error {
	events, err := s.engine.SubscribeGlobal(r.Context())
	if err != nil {
		return err
	}
	out := openStream(w)
	return follow(r, out, events, func(event ports.SSEGlobalEvent) error {
		return out.send("global", event)
	})
}

type eventStream struct {
	w     http.ResponseWriter
	flush func() error
}

func openStream(w http.ResponseWriter) *eventStream {
	header := w.Header()
	header.Set("Content-Type", "text/event-stream; charset=utf-8")
	header.Set("Cache-Control", "no-store")
	header.Set("X-Accel-Buffering", "no")
	w.WriteHeader(http.StatusOK)
	controller := http.NewResponseController(w)
	_ = controller.SetWriteDeadline(time.Time{}) // a stream outlives any timeout of the server
	out := &eventStream{w: w, flush: controller.Flush}
	_ = out.flush() // the reader knows at once that it is connected
	return out
}

func (o *eventStream) send(kind string, data any) error {
	raw, err := json.Marshal(data)
	if err != nil {
		return err
	}
	return o.write(fmt.Sprintf("event: %s\ndata: %s\n\n", kind, raw))
}

func (o *eventStream) write(text string) error {
	if _, err := o.w.Write([]byte(text)); err != nil {
		return err
	}
	return o.flush()
}

// follow passes events on until either side ends. The answer has begun, so what goes wrong now can only end it.
func follow[T any](r *http.Request, out *eventStream, events <-chan T, send func(T) error) error {
	ticker := time.NewTicker(keepAlive)
	defer ticker.Stop()
	for {
		select {
		case event, open := <-events:
			if !open || send(event) != nil {
				return nil
			}
		case <-ticker.C:
			if out.write(": still here\n\n") != nil {
				return nil
			}
		case <-r.Context().Done():
			return nil
		}
	}
}
