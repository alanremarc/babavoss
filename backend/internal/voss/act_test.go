// Tests what an action leaves behind, by whoever acted.
package voss

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestLastChangeOfAgentAndPerson(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	expect := func(when, want string) {
		t.Helper()
		got := "none"
		if c := b.row(b.v, id).Change; c != nil {
			got = fmt.Sprintf("%s %s %s", c.By, c.Action, c.Summary)
			if _, err := time.Parse(time.RFC3339, c.At); err != nil {
				t.Fatalf("%s: at %q", when, c.At)
			}
		}
		if got != want {
			t.Fatalf("%s: last change is %q, want %q", when, got, want)
		}
	}
	b.act(b.v, id, "peek", 0)
	expect("after a quiet action", "none")
	b.act(b.v, id, "inc", 0)
	expect("after an agent's action", "agent inc now 2")

	b.page(id).act(t, "add")
	expect("after a person's action", "person add now 3")
	b.close(b.v, id)
	expect("while it sleeps", "person add now 3")
	if _, err := b.v.resetBaba(context.Background(), id, ""); err != nil {
		t.Fatal(err)
	}
	expect("after a reset", "none")
	if _, err := b.v.undoReset(context.Background(), id, ""); err != nil {
		t.Fatal(err)
	}
	expect("after the undo", "person add now 3")
}

// fullDisk is a store that cannot save while full is set.
type fullDisk struct {
	contracts.BabaStore
	full atomic.Bool
}

func (s *fullDisk) Save(ctx context.Context, saved contracts.SavedBaba) error {
	if s.full.Load() {
		return errors.New("no space left")
	}
	return s.BabaStore.Save(ctx, saved)
}

func TestAPersonsActionIsNotAcknowledgedUnsaved(t *testing.T) {
	b := newCounterBench(t)
	disk := &fullDisk{BabaStore: b.v.saves}
	b.v.saves = disk
	id := b.open(b.v, "")
	page := b.page(id)

	disk.full.Store(true)
	page.send(t, map[string]any{"type": "act", "id": "a1", "action": "inc"})
	for answered := false; !answered; {
		select {
		case frame := <-page.frames:
			if frame.Type == "act_result" {
				t.Fatalf("an unsaved action was acknowledged: %+v", frame)
			}
			if answered = frame.Type == "error"; answered && (frame.ID != "a1" || frame.Error == nil || !strings.Contains(frame.Error.Message, "The change was not saved: no space left")) {
				t.Fatalf("answered with %+v %+v", frame, frame.Error)
			}
		case <-time.After(10 * time.Second):
			t.Fatal("no answer came")
		}
	}

	if row := b.row(b.v, id); row.Gen != 0 || row.Change != nil {
		t.Fatalf("an unsaved action counts: %+v", row)
	}

	disk.full.Store(false)
	if frame := page.act(t, "inc"); frame.Result == nil || !frame.Result.OK || frame.Gen != 1 {
		t.Fatalf("with space again: %+v", frame)
	}
}

func TestAnUnsavedActionOfAnAgentLeavesTheGen(t *testing.T) {
	b := newCounterBench(t)
	disk := &fullDisk{BabaStore: b.v.saves}
	b.v.saves = disk
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	before := b.row(b.v, id)

	disk.full.Store(true)
	if res, err := b.v.actForAgent(context.Background(), contracts.ApiActRequest{BabaID: id, Action: "inc", Gen: 1}); err == nil {
		t.Fatalf("an unsaved action was acknowledged: %+v", res)
	}
	if row := b.row(b.v, id); row.Gen != 1 || *row.Change != *before.Change {
		t.Fatalf("an unsaved action counts: %+v", row)
	}

	disk.full.Store(false)
	b.act(b.v, id, "inc", 1)
	if row := b.row(b.v, id); row.Gen != 2 || row.Change.Summary != "now 3" {
		t.Fatalf("with space again: %+v", row)
	}
}
