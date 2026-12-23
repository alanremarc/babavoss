// Tests that a voss remembers which babas were open.
package voss

import (
	"context"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestOpenBabasPersistAcrossVossRestart(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	makeSkill(t, home, "tally", map[string]any{
		"schemaVersion": 1,
		"name":          "tally",
		"version":       "0.1.0",
		"description":   "Restart persistence tally",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, `let n = 0;
window.__baba = {
  form: "test/1",
  view: (route) => ({ route, title: "Tally " + n, facts: { n }, actions: [{ name: "inc", description: "Increment" }] }),
  act: (h) => {
    if (h !== "inc") return { ok: false, status: 422, reason: "bad action" };
    n += 1;
    return { ok: true, summary: "n=" + n };
  },
  dump: () => ({ n }),
  boot: (found) => { const s = found?.body; if (s && typeof s.n === "number") n = s.n; },
};`)

	ctx := context.Background()
	v1 := New(Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})
	if _, err := v1.Start(ctx); err != nil {
		t.Fatalf("v1.Start: %v", err)
	}
	if _, err := v1.addHome(ctx, contracts.ApiAddHomeRequest{Path: home}); err != nil {
		t.Fatalf("AddHome: %v", err)
	}

	// Open two babas: one changed (so it is saved) and one untouched (gen 0, no save file yet).
	t1, err := v1.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: home})
	if err != nil {
		t.Fatalf("OpenBaba t1: %v", err)
	}
	if _, err := v1.actForAgent(ctx, contracts.ApiActRequest{BabaID: t1.BabaID, Action: "inc", Gen: 0, HomeDir: home}); err != nil {
		t.Fatalf("PerformAct t1: %v", err)
	}
	t2, err := v1.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: home})
	if err != nil {
		t.Fatalf("OpenBaba t2: %v", err)
	}

	if err := v1.Stop(ctx); err != nil {
		t.Fatalf("v1.Stop: %v", err)
	}

	// Restart voss on the same BABAVOSS_DATA.
	v2, _ := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})

	listed, err := v2.listBabas(ctx, true, false)
	if err != nil {
		t.Fatalf("v2.ListBabas: %v", err)
	}
	byID := map[string]contracts.ApiBabaSummary{}
	for _, item := range listed.Babas {
		byID[item.BabaID] = item
	}
	r1, ok1 := byID[t1.BabaID]
	r2, ok2 := byID[t2.BabaID]
	if !ok1 || !r1.Open || r1.Gen != 1 || !r1.Saved {
		t.Fatalf("expected restored open saved t1, got ok=%v %+v", ok1, r1)
	}
	if !ok2 || !r2.Open || r2.Gen != 0 || r2.Saved {
		t.Fatalf("expected restored open unsaved t2, got ok=%v %+v", ok2, r2)
	}

	kept, err := v2.listHomes(ctx, "")
	if err != nil {
		t.Fatalf("v2.ListHomes: %v", err)
	}
	foundProj := false
	for _, p := range kept.Homes {
		if p.Path == home {
			foundProj = true
			if p.OpenBabas != 2 {
				t.Fatalf("expected OpenBabas=2 after restart, got %d", p.OpenBabas)
			}
		}
	}
	if !foundProj {
		t.Fatalf("home %q not found in ListHomes", home)
	}

	// Explicitly closing both babas takes them off the list of open babas.
	if _, err := v2.closeBaba(ctx, t1.BabaID, ""); err != nil {
		t.Fatalf("CloseBaba t1: %v", err)
	}
	if _, err := v2.closeBaba(ctx, t2.BabaID, ""); err != nil {
		t.Fatalf("CloseBaba t2: %v", err)
	}
	afterClose, err := v2.listBabas(ctx, true, false)
	if err != nil {
		t.Fatalf("v2.ListBabas after close: %v", err)
	}
	for _, item := range afterClose.Babas {
		if item.Open {
			t.Fatalf("expected no open babas after explicit close, found %+v", item)
		}
		if item.BabaID == t2.BabaID {
			t.Fatalf("expected the unchanged baba t2 to vanish, found %+v", item)
		}
	}
}
