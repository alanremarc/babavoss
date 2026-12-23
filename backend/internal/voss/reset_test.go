// Tests reset and its undo.
package voss

import (
	"context"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestMultiInstanceBabasResetAndUndo(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	makeSkill(t, home, "tally", map[string]any{
		"schemaVersion": 1,
		"name":          "tally",
		"version":       "0.1.0",
		"description":   "Multi-instance tally test",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, `let n = 0;
window.__baba = {
  form: "test/1",
  view: (route) => ({ route, title: "Tally " + n, facts: { n }, actions: [{ name: "inc", description: "Increment" }] }),
  act: (h) => {
    if (h !== "inc") return { ok: false, status: 422, reason: "bad" };
    n += 1;
    return { ok: true };
  },
  dump: () => ({ n }),
  boot: (found) => { const s = found?.body; if (s && typeof s.n === "number") n = s.n; },
};`)

	v, _ := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})

	ctx := context.Background()

	// Open twice without explicit ID -> makes two babas
	open1, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: home})
	if err != nil || !strings.HasPrefix(open1.BabaID, "tally-") || open1.Resumed {
		t.Fatalf("open1 = (%+v, %v), want fresh tally-* babaId", open1, err)
	}
	open2, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: home})
	if err != nil || !strings.HasPrefix(open2.BabaID, "tally-") || open2.BabaID == open1.BabaID || open2.Resumed {
		t.Fatalf("open2 = (%+v, %v), want second distinct tally-* babaId", open2, err)
	}

	// Explicit BabaID returns to that baba
	resumed, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", BabaID: open1.BabaID, HomeDir: home})
	if err != nil || resumed.BabaID != open1.BabaID || !resumed.Resumed {
		t.Fatalf("expected resumed open1, got (%+v, %v)", resumed, err)
	}

	// Bare skill name is refused with the babas it could mean
	if _, err := v.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: "tally", Route: "/", HomeDir: home}); err == nil || !strings.Contains(err.Error(), "skill name") || !strings.Contains(err.Error(), open1.BabaID) || !strings.Contains(err.Error(), open2.BabaID) {
		t.Fatalf("expected bare skill rejection listing both babas, got %v", err)
	}

	// Change the first baba; the second stays at n=0
	v1, err := v.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: open1.BabaID, Route: "/", HomeDir: home})
	if err != nil || v1.BabaID != open1.BabaID || v1.Result.View.Facts["n"] != float64(0) {
		t.Fatalf("first view failed: (%+v, %v)", v1, err)
	}
	batchRes := v.batch(ctx, contracts.ApiBatchRequest{
		HomeDir: home,
		Steps: []contracts.ApiBatchStep{
			{Kind: "act", BabaID: open1.BabaID, Action: "inc"},
			{Kind: "act", BabaID: open1.BabaID, Action: "inc"},
		},
	})
	if !batchRes.OK || len(batchRes.Results) != 2 || *batchRes.Results[1].Gen != 2 {
		t.Fatalf("first batch failed: %+v", batchRes)
	}

	// Take the first baba to n=3, gen=3 then reset -> keeps n=3, advances gen=4, resets n=0; the second stays untouched
	if _, err := v.actForAgent(ctx, contracts.ApiActRequest{BabaID: open1.BabaID, Action: "inc", Gen: 2, HomeDir: home}); err != nil {
		t.Fatalf("PerformAct inc to 3: %v", err)
	}
	resetRes, err := v.resetBaba(ctx, open1.BabaID, home)
	if err != nil || !resetRes.OK || resetRes.Gen != 4 || !resetRes.CanUndo {
		t.Fatalf("ResetBaba failed: (%+v, %v)", resetRes, err)
	}

	// Stale gen=3 after reset must yield 409 Conflict
	staleAfterReset, err := v.actForAgent(ctx, contracts.ApiActRequest{BabaID: open1.BabaID, Action: "inc", Gen: 3, HomeDir: home})
	if err != nil || staleAfterReset.Status != 409 || staleAfterReset.CurrentGen != 4 {
		t.Fatalf("expected 409 with currentGen=4 after reset, got (%+v, %v)", staleAfterReset, err)
	}

	vClean, err := v.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: open1.BabaID, Route: "/", Full: true, HomeDir: home})
	if err != nil || vClean.Result.View.Facts["n"] != float64(0) {
		t.Fatalf("expected n=0 after reset, got (%+v, %v)", vClean, err)
	}
	second, err := v.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: open2.BabaID, Route: "/", Full: true, HomeDir: home})
	if err != nil || second.Result.View.Facts["n"] != float64(0) || second.Result.Gen != 0 {
		t.Fatalf("expected the second baba untouched at gen=0,n=0, got (%+v, %v)", second, err)
	}

	value := func(gen int, n float64, when string) {
		t.Helper()
		v, err := v.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: open1.BabaID, Route: "/", Full: true, HomeDir: home})
		if err != nil || v.Result.View.Facts["n"] != n || v.Result.Gen != gen {
			t.Fatalf("%s: want n=%v at gen %d, got (%+v, %v)", when, n, gen, v.Result, err)
		}
	}
	reset := func() contracts.ApiResetBabaResponse {
		t.Helper()
		res, err := v.resetBaba(ctx, open1.BabaID, home)
		if err != nil {
			t.Fatalf("ResetBaba: %v", err)
		}
		return res
	}
	undo := func() contracts.ApiUndoResetResponse {
		t.Helper()
		res, err := v.undoReset(ctx, open1.BabaID, home)
		if err != nil {
			t.Fatalf("UndoReset: %v", err)
		}
		return res
	}

	// More resets with nothing done in between must not lose what the first one kept
	reset()
	if again := reset(); again.Gen != 6 || !again.CanUndo {
		t.Fatalf("third reset = %+v, want gen 6 and an undo", again)
	}
	if res := undo(); res.CanUndo {
		t.Fatalf("undo = %+v, want nothing left to undo", res)
	}
	value(8, 3, "after undo")
	if _, err := v.undoReset(ctx, open1.BabaID, home); err == nil || !strings.Contains(err.Error(), "no reset to undo") {
		t.Fatalf("expected an undo with nothing kept to be refused, got %v", err)
	}

	// Work done after a reset takes the place of what the undo brings back
	afterReset := reset()
	if _, err := v.actForAgent(ctx, contracts.ApiActRequest{BabaID: open1.BabaID, Action: "inc", Gen: afterReset.Gen, HomeDir: home}); err != nil {
		t.Fatalf("PerformAct after reset: %v", err)
	}
	back := undo()
	if !back.CanUndo {
		t.Fatalf("undo = %+v, want the newer work kept", back)
	}
	value(back.Gen, 3, "after undo over newer work")
	newer := undo()
	value(newer.Gen, 1, "after undoing the undo")

	// A reset right after an undo keeps the work it clears, and deleting the baba clears what was kept
	reset()
	last := undo()
	value(last.Gen, 1, "after reset and undo of undone work")
	reset()
	undo()

	reset()
	if _, err := v.deleteBaba(ctx, open1.BabaID); err != nil {
		t.Fatalf("DeleteBaba: %v", err)
	}
	if kept, err := v.saves.LoadReset(ctx, open1.BabaID); err != nil || kept != nil {
		t.Fatalf("expected no kept state after delete, got (%+v, %v)", kept, err)
	}
}

// The gen a reset moved to must outlive the voss, or an agent could act on a state it has not seen.
func TestUndoResetAfterVossRestart(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()
	makeSkill(t, home, "tally", map[string]any{
		"schemaVersion": 1, "name": "tally", "version": "0.1.0", "description": "t", "entry": "./blueprint.ts", "dist": "./dist",
	}, `let n = 0;
window.__baba = {
  form: "test/1",
  view: (route) => ({ route, title: "Tally", facts: { n }, actions: [{ name: "inc", description: "Increment" }] }),
  act: () => { n += 1; return { ok: true }; },
  dump: () => ({ n }),
  boot: (found) => { const s = found?.body; if (s && typeof s.n === "number") n = s.n; },
};`)
	opts := Options{DataDir: dataDir, Port: intPtr(0), DefaultHomeDir: home, WatchSkills: boolPtr(false)}
	ctx := context.Background()

	first, _ := startTestVoss(t, opts)
	opened, err := first.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: home})
	if err != nil {
		t.Fatalf("OpenBaba: %v", err)
	}
	for gen := range 2 {
		if _, err := first.actForAgent(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "inc", Gen: gen, HomeDir: home}); err != nil {
			t.Fatalf("PerformAct: %v", err)
		}
	}
	if res, err := first.resetBaba(ctx, opened.BabaID, home); err != nil || res.Gen != 3 {
		t.Fatalf("ResetBaba = (%+v, %v), want gen 3", res, err)
	}
	if err := first.Stop(ctx); err != nil {
		t.Fatalf("Stop: %v", err)
	}

	second, _ := startTestVoss(t, opts)
	if again, err := second.resetBaba(ctx, opened.BabaID, home); err != nil || !again.CanUndo || again.Gen != 4 {
		t.Fatalf("reset after restart = (%+v, %v), want gen 4 and an undo", again, err)
	}
	if _, err := second.undoReset(ctx, opened.BabaID, home); err != nil {
		t.Fatalf("UndoReset after restart: %v", err)
	}
	view, err := second.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: opened.BabaID, Route: "/", Full: true, HomeDir: home})
	if err != nil || view.Result.View.Facts["n"] != float64(2) {
		t.Fatalf("expected n=2 back after the restart, got (%+v, %v)", view.Result, err)
	}
}
