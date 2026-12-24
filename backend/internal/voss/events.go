// Events: Studio hears at once what changed on this voss.
package voss

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const heartbeatInterval = 15 * time.Second

// studioListeners are the open event streams.
type studioListeners struct {
	mu   sync.RWMutex
	open map[chan contracts.StudioEvent]bool
}

func (l *studioListeners) add() chan contracts.StudioEvent {
	events := make(chan contracts.StudioEvent, 64)
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.open == nil {
		l.open = make(map[chan contracts.StudioEvent]bool)
	}
	l.open[events] = true
	return events
}

func (l *studioListeners) remove(events chan contracts.StudioEvent) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.open, events)
}

func (l *studioListeners) count() int {
	l.mu.RLock()
	defer l.mu.RUnlock()
	return len(l.open)
}

// tell sends an event to every page of Studio.
func (v *Voss) tell(kind contracts.StudioEventKind, payload any) {
	event := contracts.StudioEvent{Type: kind, At: nowISO(), Payload: payload}
	v.studio.mu.RLock()
	defer v.studio.mu.RUnlock()
	for events := range v.studio.open {
		select {
		case events <- event:
		default: // a stalled listener must not hold up the voss
		}
	}
}

func (v *Voss) tellBabaChanged(babaID string) {
	v.tell(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
}

// serveEvents streams events to a page of Studio until it goes away.
func (v *Voss) serveEvents(w http.ResponseWriter, r *http.Request) {
	stream := http.NewResponseController(w)
	header := w.Header()
	header.Set("Content-Type", "text/event-stream; charset=utf-8")
	header.Set("Cache-Control", "no-cache")
	header.Set("Connection", "keep-alive")
	write := func(frame string) bool {
		_, err := fmt.Fprintf(w, "%s\n\n", frame)
		return err == nil && stream.Flush() == nil
	}
	if !write(": connected") {
		return
	}

	events := v.studio.add()
	defer v.studio.remove(events)
	heartbeat := time.NewTicker(heartbeatInterval)
	defer heartbeat.Stop()
	for {
		frame := ": ping"
		select {
		case <-r.Context().Done():
			return
		case <-v.closing:
			return
		case <-heartbeat.C:
		case event := <-events:
			if event.Type == contracts.StudioEventCallsChanged {
				event.Payload = contracts.ApiHeldCallsResponse{Calls: v.held.all()}
			}
			raw, err := json.Marshal(event)
			if err != nil {
				continue
			}
			frame = "data: " + string(raw)
		}
		if !write(frame) {
			return
		}
	}
}
