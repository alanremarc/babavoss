// Events: Studio hears at once what changed on this voss.
package voss

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const heartbeatInterval = 15 * time.Second

// studioEvent is an event and the home it belongs to, or "" when it concerns every home.
type studioEvent struct {
	contracts.StudioEvent
	homeDir string
}

// studioListeners are the open event streams, each with the one home it wants to hear about, or "" for all.
type studioListeners struct {
	mu   sync.RWMutex
	home map[chan studioEvent]string
}

func (l *studioListeners) add(homeDir string) chan studioEvent {
	events := make(chan studioEvent, 64)
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.home == nil {
		l.home = make(map[chan studioEvent]string)
	}
	l.home[events] = homeDir
	return events
}

func (l *studioListeners) remove(events chan studioEvent) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.home, events)
}

func (l *studioListeners) count() int {
	l.mu.RLock()
	defer l.mu.RUnlock()
	return len(l.home)
}

func (l *studioListeners) send(event studioEvent) {
	l.mu.RLock()
	defer l.mu.RUnlock()
	for events, only := range l.home {
		if only != "" && event.homeDir != "" && only != event.homeDir {
			continue
		}
		select {
		case events <- event:
		default: // a stalled listener must not hold up the voss
		}
	}
}

// tell sends an event to Studio. One about a baba goes to the pages that show its home.
func (v *Voss) tell(kind contracts.StudioEventKind, payload any) {
	event := studioEvent{StudioEvent: contracts.StudioEvent{Type: kind, At: nowISO(), Payload: payload}}
	switch about := payload.(type) {
	case map[string]any:
		if babaID, ok := about["babaId"].(string); ok {
			event.homeDir = v.babaHomeDir(context.Background(), babaID)
		}
	case contracts.AuditEvent:
		event.homeDir = about.HomeDir
	}
	v.studio.send(event)
}

func (v *Voss) tellBabaChanged(babaID string) {
	v.tell(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaID})
}

// tellStatusChanged is for a baba that woke, fell asleep, or is gone: its home counts it differently now.
func (v *Voss) tellStatusChanged(babaID string) {
	v.tellBabaChanged(babaID)
	v.tell(contracts.StudioEventHomesChanged, map[string]any{"babaId": babaID})
}

// serveEvents streams events to a page of Studio until it goes away.
func (v *Voss) serveEvents(w http.ResponseWriter, r *http.Request) {
	homeDir, err := v.onlyHome(r)
	if err != nil {
		v.writeError(w, r, err)
		return
	}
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

	events := v.studio.add(homeDir)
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
			raw, err := json.Marshal(event.StudioEvent)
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
