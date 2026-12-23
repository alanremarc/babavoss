// Tests boot: what a program finds at the start of a run, and what the envelope then says of the body.
package voss

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// bootsJS is a program that shows every boot of its run. takes can make a version that refuses what it finds.
func bootsJS(version, takes string) string {
	return fmt.Sprintf(`// %s
let n = 0;
const boots = [];
window.__baba = {
  form: "boots/%s",
  about: { name: "counter", description: "c" },
  view: (route) => ({ route, title: "Boots", facts: { n, boots }, actions: [{ name: "inc" }] }),
  act: () => { n += 1; return { ok: true }; },
  dump: () => ({ n }),
  boot: (found) => { %s; boots.push(found && [found.form, found.version, found.body.n].join(" ")); n = found ? found.body.n : 100; },
};`, version, version, takes)
}

// boots returns what the running program found at each boot of this run.
func (b *counterBench) boots(id string) string {
	b.t.Helper()
	res, err := b.v.viewForAgent(context.Background(), contracts.ApiViewRequest{BabaID: id, Full: true})
	if err != nil {
		b.t.Fatalf("view: %v", err)
	}
	raw, _ := json.Marshal(res.Result.View.Facts["boots"])
	return string(raw)
}

func (b *counterBench) expectBoots(id, when, want string) {
	b.t.Helper()
	if got := b.boots(id); got != want {
		b.t.Fatalf("%s the program booted with %s, want %s", when, got, want)
	}
}

func (b *counterBench) expectSaved(id, form, version string, state any) {
	b.t.Helper()
	saved := b.saved(id)
	if saved == nil || saved.Form != form || saved.Version != version || fmt.Sprint(saved.State) != fmt.Sprint(state) {
		b.t.Fatalf("saved %+v, want %v in the form %q by %q", saved, state, form, version)
	}
}

func newBootBench(t *testing.T) *counterBench {
	b := newCounterBench(t)
	b.built(bootsJS("1", ""))
	return b
}

func TestEveryRunBootsOnceOnWhatWasSaved(t *testing.T) {
	b := newBootBench(t)
	id := b.open(b.v, "")
	b.expectBoots(id, "a new baba:", `[null]`)
	b.act(b.v, id, "inc", 0)
	v1 := b.v.liveBaba(id).facts().version()
	if v1 == "" {
		t.Fatal("the running code has no hash")
	}
	b.expectSaved(id, "boots/1", v1, map[string]any{"n": 101})

	b.close(b.v, id)
	b.expectBoots(id, "after a sleep", fmt.Sprintf(`["boots/1 %s 101"]`, v1))

	// New code finds what the old code wrote. The envelope names the new code once that wrote the body itself.
	b.built(bootsJS("2", ""))
	b.expectBoots(id, "with new code", fmt.Sprintf(`["boots/1 %s 101"]`, v1))
	b.expectSaved(id, "boots/1", v1, map[string]any{"n": 101})
	b.act(b.v, id, "inc", 1)
	v2 := b.v.liveBaba(id).facts().version()
	if v2 == v1 {
		t.Fatal("the new code has the hash of the old one")
	}
	b.expectSaved(id, "boots/2", v2, map[string]any{"n": 102})
}

func TestRenamingASleepingBabaKeepsWhoWroteItsBody(t *testing.T) {
	b := newBootBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	wrote := b.saved(id).Version
	b.close(b.v, id)
	b.build(bootsJS("2", ""))
	if _, err := b.v.renameBaba(context.Background(), id, "", "Other"); err != nil {
		t.Fatal(err)
	}
	b.expectSaved(id, "boots/1", wrote, map[string]any{"n": 101})
}

func TestStateWithoutAFormStillOpens(t *testing.T) {
	b := newBootBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.close(b.v, id)

	file := filepath.Join(b.folder(id), "state.json")
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	var old map[string]any
	if err := json.Unmarshal(raw, &old); err != nil {
		t.Fatal(err)
	}
	delete(old, "form")
	delete(old, "version")
	raw, _ = json.Marshal(old)
	writeFile(t, file, raw)

	b.expectBoots(id, "on an old state", `["  101"]`)
	b.act(b.v, id, "inc", 1)
	b.expectSaved(id, "boots/1", b.v.liveBaba(id).facts().version(), map[string]any{"n": 102})
}

func TestRefusalAtBootLeavesTheStateAndIsReported(t *testing.T) {
	b := newBootBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.close(b.v, id)
	wrote := b.saved(id).Version

	// New code that refuses is not taken.
	refuses := bootsJS("2", `if (found) throw new Error("no form " + found.form)`)
	b.build(refuses)
	b.expectBoots(id, "with its old code", fmt.Sprintf(`["boots/1 %s 101"]`, wrote))
	if row := b.row(b.v, id); !strings.Contains(row.UpdateFailed, "did not accept the baba's state: no form boots/1") {
		t.Fatalf("updateFailed = %q", row.UpdateFailed)
	}
	b.close(b.v, id)
	b.expectSaved(id, "boots/1", wrote, map[string]any{"n": 101})

	// The baba's own code that refuses does not run.
	file := filepath.Join(b.folder(id), "state.json")
	before, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	writeFile(t, filepath.Join(b.folder(id), "code", "blueprint.js"), []byte(refuses))
	_, err = b.v.viewForAgent(context.Background(), contracts.ApiViewRequest{BabaID: id})
	if err == nil || !strings.Contains(err.Error(), "cannot read its saved state: no form boots/1") {
		t.Fatalf("view of a baba whose code refuses its state: %v", err)
	}
	if after, _ := os.ReadFile(file); string(after) != string(before) {
		t.Fatalf("a refused boot changed the state:\n%s\n%s", before, after)
	}
}

func TestNewBabaWhoseCodeRefusesToStartOneSaysSo(t *testing.T) {
	b := newCounterBench(t)
	b.built(bootsJS("1", `if (!found) throw new Error("not today")`))
	_, err := b.v.openBaba(context.Background(), contracts.ApiOpenBabaRequest{Skill: "counter", HomeDir: b.home})
	if err == nil || !strings.Contains(err.Error(), "cannot make its first state: not today") {
		t.Fatalf("open = %v", err)
	}
}

func TestResetBootsWithNothingAndUndoWithWhatItCleared(t *testing.T) {
	b := newBootBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	wrote := b.saved(id).Version

	if _, err := b.v.resetBaba(context.Background(), id, ""); err != nil {
		t.Fatal(err)
	}
	b.expectBoots(id, "after a reset", `[null]`)
	b.expectSaved(id, "", "", nil)
	if _, err := b.v.undoReset(context.Background(), id, ""); err != nil {
		t.Fatal(err)
	}
	b.expectBoots(id, "after its undo", fmt.Sprintf(`["boots/1 %s 101"]`, wrote))
	b.expectSaved(id, "boots/1", wrote, map[string]any{"n": 101})

	// A baba reset in its sleep boots with nothing when it wakes.
	b.close(b.v, id)
	if _, err := b.v.resetBaba(context.Background(), id, ""); err != nil {
		t.Fatal(err)
	}
	b.expectBoots(id, "after a reset in its sleep", `[null]`)
}
