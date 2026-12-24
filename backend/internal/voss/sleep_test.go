// Tests when babas fall asleep and what is left of them.
package voss

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestUnusedBabaFallsAsleep(t *testing.T) {
	b := newCounterBenchWith(t, Options{RestAfter: 150 * time.Millisecond, ScreenGrace: 20 * time.Millisecond})
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.act(b.v, id, "peek", 1)
	page := b.page(id)
	page.wait(t, "screen")
	slot := b.v.liveBaba(id)
	pollUntil(t, 10*time.Second, 10*time.Millisecond, "the rest time to pass twice", func() bool {
		return slot.unusedFor() > 300*time.Millisecond
	})
	if b.v.status(id) != contracts.BabaShown { // a baba somebody looks at stays awake
		t.Fatalf("a shown baba fell asleep: %s", b.v.status(id))
	}
	_ = page.conn.Close(websocket.StatusNormalClosure, "left")
	pollUntil(t, 10*time.Second, 10*time.Millisecond, "the baba to fall asleep, closed and unclaimed", func() bool {
		_, open := b.v.open.get(id)
		return b.v.status(id) == contracts.BabaAsleep && !open && b.claim(id) == nil
	})
	if saved := b.saved(id); saved == nil || saved.Gen != 1 || fmt.Sprint(saved.State) != "map[n:2]" {
		t.Fatalf("it fell asleep without its quiet change: %+v", saved)
	}
	b.expect(b.v, id, "v1", 2, 1)
}

func TestUnchangedBabaLeavesNothing(t *testing.T) {
	b := newCounterBenchWith(t, Options{RestAfter: 50 * time.Millisecond, ScreenGrace: 20 * time.Millisecond})
	gone := func(when string) {
		t.Helper()
		pollUntil(t, 10*time.Second, 10*time.Millisecond, "nothing left "+when, func() bool {
			_, err := os.Stat(filepath.Join(b.folder, ".baba"))
			return os.IsNotExist(err)
		})
	}

	id := b.open(b.v, "")
	b.act(b.v, id, "peek", 0)
	if !b.hasFolder(id) {
		t.Fatal("an awake baba has no folder")
	}
	if res := b.close(b.v, id); res.Saved || b.row(b.v, id) != nil {
		t.Fatalf("closed %+v, listed %+v", res, b.row(b.v, id))
	}
	gone("after closing")

	if res, _ := b.get(b.info, "counter-left", "/"); res.StatusCode != 200 {
		t.Fatalf("page = %d", res.StatusCode)
	}
	gone("after a page that never connected")

	page := b.page("counter-page")
	if frame := page.act(t, "peek"); fmt.Sprint(frame.View.Facts) != "map[n:1 version:v1]" {
		t.Fatalf("quiet action: %+v", frame)
	}
	_ = page.conn.Close(websocket.StatusNormalClosure, "left")
	gone("after a person left")

	// A voss that crashed leaves a folder, and the next start clears it.
	id = b.open(b.v, "counter-crash")
	if err := os.CopyFS(filepath.Join(b.folder, "copy"), os.DirFS(b.babaDir(id))); err != nil {
		t.Fatal(err)
	}
	b.close(b.v, id)
	if err := os.MkdirAll(filepath.Dir(b.babaDir(id)), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(filepath.Join(b.folder, "copy"), b.babaDir(id)); err != nil {
		t.Fatal(err)
	}
	if err := b.v.saves.SetClaim(id, &contracts.RuntimeClaim{PID: 1 << 30, Port: 1}); err != nil {
		t.Fatal(err)
	}
	b.start(b.v.dataDir)
	gone("after a crash and a new start")
}
