// Tests the screens that show a baba.
package voss

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestScreensShowOneRunningBaba(t *testing.T) {
	b := newCounterBenchWith(t, Options{ScreenGrace: 20 * time.Millisecond})
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.act(b.v, id, "inc", 1)

	first := b.page(id)
	if frame := first.wait(t, "screen"); frame.Gen != 2 {
		t.Fatalf("the tab did not join the baba as it is: %+v", frame)
	}
	if b.v.status(id) != contracts.BabaShown {
		t.Fatalf("status with a tab = %s", b.v.status(id))
	}
	if notices := fmt.Sprint(b.v.babas.PeekNotices()); !strings.Contains(notices, "opened_by_person") {
		t.Fatalf("the agent was not told that a person opened it: %s", notices)
	}
	second := b.page(id)
	second.wait(t, "screen")

	// A person's action runs in the same firmware the agent uses, and every other tab is told.
	if frame := first.act(t, "inc"); frame.Gen != 3 || fmt.Sprint(frame.View.Facts) != "map[n:3 version:v1]" {
		t.Fatalf("person's action: %+v", frame)
	}
	if frame := second.wait(t, "view_push"); frame.Gen != 3 || fmt.Sprint(frame.View.Facts) != "map[n:3 version:v1]" {
		t.Fatalf("the other tab was shown %+v", frame)
	}
	b.act(b.v, id, "inc", 3)
	for _, page := range []*counterPage{first, second} {
		if frame := page.wait(t, "view_push"); frame.Gen != 4 {
			t.Fatalf("after the agent's action a tab was shown %+v", frame)
		}
	}

	// Tabs leave, and the baba runs on.
	_ = first.conn.Close(websocket.StatusNormalClosure, "left")
	_ = second.conn.Close(websocket.StatusNormalClosure, "left")
	pollUntil(t, 10*time.Second, 5*time.Millisecond, "the baba to be on no screen", func() bool {
		return b.v.status(id) == contracts.BabaAwake
	})
	if notices := fmt.Sprint(b.v.babas.PeekNotices()); !strings.Contains(notices, "closed_by_person") {
		t.Fatalf("the agent was not told that the person left: %s", notices)
	}
	b.expect(b.v, id, "v1", 4, 4)
}

func TestReloadedPageShowsTheSameBaba(t *testing.T) {
	b := newCounterBench(t)
	first := b.page("counter-1")
	first.act(t, "peek")
	_ = first.conn.Close(websocket.StatusNormalClosure, "reload")
	again := b.page("counter-1")
	again.send(t, map[string]any{"type": "view", "id": "v1", "route": "/"})
	if frame := again.wait(t, "view_result"); frame.View == nil || fmt.Sprint(frame.View.Facts) != "map[n:1 version:v1]" {
		t.Fatalf("after a page reload the baba shows %+v", frame.View)
	}
}

func TestAScreenCannotMakeHostCalls(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	page := b.page(id)
	target := filepath.Join(b.folder, "written-by-a-screen")
	page.send(t, map[string]any{"type": "call", "id": "c1", "method": "exec", "params": map[string]any{"command": []string{"touch", target}}})
	if frame := page.wait(t, "error"); frame.ID != "c1" || frame.Error == nil || frame.Error.Code != contracts.E_INVALID_REQUEST {
		t.Fatalf("answered with %+v %+v", frame, frame.Error)
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatal("the screen's host call ran")
	}
	events, err := b.v.audit.Read(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	for _, event := range events {
		if event.Kind == contracts.AuditKindCall {
			t.Fatalf("the screen's host call was taken: %+v", event)
		}
	}
	page.act(t, "inc") // the screen still works
}
