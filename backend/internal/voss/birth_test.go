// Tests how babas get their name and avatar.
package voss

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func waitFor(t *testing.T, done func() bool) {
	t.Helper()
	for end := time.Now().Add(10 * time.Second); !done(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("it did not happen")
		}
	}
}

func withBirth(rule string) string {
	return counterJS("v1", takesState) + "\nwindow.__baba.birth = " + rule + ";"
}

func TestBirthByDefault(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	row := b.row(b.v, id)
	if want := core.DefaultName(id, nil); row.Name != want {
		t.Fatalf("born as %q, want %q", row.Name, want)
	}
	if b.avatar(row.Avatar) != core.DefaultAvatar(id) || b.avatar(row.BlueprintAvatar) != core.DefaultMark("counter") {
		t.Fatal("not the default images")
	}
	if res := b.close(b.v, id); res.Saved || b.hasFolder(id) {
		t.Fatal("a name from birth is not a change")
	}

	b.act(b.v, b.open(b.v, id), "inc", 0)
	b.close(b.v, id)
	if env := b.saved(id); env.Name != row.Name || env.Avatar != core.DefaultAvatar(id) || env.Chosen {
		t.Fatalf("saved %+v", env)
	}
	if other := b.row(b.v, b.open(b.v, "")); other.Name == row.Name || other.Avatar == row.Avatar || other.BlueprintAvatar == "" {
		t.Fatalf("two alike: %+v", other)
	}
}

func TestBirthByTheBlueprintsRule(t *testing.T) {
	b := newCounterBench(t)
	b.built(withBirth(`async ({ seed, taken }) => ({ name: "No " + (taken.length + 1), avatar: '` + testSVG + `'.replace("ID", seed) })`))
	one, two := b.open(b.v, ""), b.open(b.v, "")
	for id, want := range map[string]string{one: "No 1", two: "No 2"} {
		if row := b.row(b.v, id); row.Name != want || b.avatar(row.Avatar) != svgCalled(id) {
			t.Fatalf("%s is %+v", id, row)
		}
	}

	// The next rule is for the next babas.
	b.act(b.v, one, "inc", 0)
	b.built(withBirth(`() => ({ name: "Late" })`))
	b.close(b.v, one)
	b.expect(b.v, one, "v1", 1, 1)
	if row := b.row(b.v, one); row.Name != "No 1" || b.avatar(row.Avatar) != svgCalled(one) {
		t.Fatalf("born again as %+v", row)
	}
	if row := b.row(b.v, b.open(b.v, "")); row.Name != "Late" {
		t.Fatalf("the new rule gave %+v", row)
	}
}

func TestBirthSurvivesABadRule(t *testing.T) {
	for name, tc := range map[string]struct{ rule, log string }{
		"throws":            {`() => { throw new Error("no luck") }`, "no luck"},
		"makes a host call": {`async () => ({ name: (await window.__babaHost.fs.read({ path: "x" })).content })`, "host calls do not run"},
		"nonsense":          {`() => ({ name: 5, avatar: {} })`, "birth rule was not used"},
		"nothing":           {`() => null`, ""},
		"a taken name":      {`() => ({ name: "first" })`, `the name \"first\" is taken`},
		"not an image":      {`() => ({ avatar: "<b>hi</b>" })`, "must be an SVG"},
		"a name too long":   {`() => ({ name: "x".repeat(81) })`, "at most 80"},
		"does not return":   {`() => new Promise(() => {})`, "birth rule was not used"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			b := newCounterBench(t)
			b.v.saves.Save(context.Background(), contracts.SavedBaba{BabaID: "counter-first", Skill: "counter", HomeDir: b.home, Name: "First", Avatar: testSVG, Gen: 1})
			b.built(withBirth(tc.rule))
			id := b.open(b.v, "")
			if row := b.row(b.v, id); row.Name != core.DefaultName(id, []string{"First"}) || b.avatar(row.Avatar) != core.DefaultAvatar(id) {
				t.Fatalf("born as %+v", row)
			}
			if logs := b.logs.String(); !strings.Contains(logs, strings.ReplaceAll(tc.log, `\"`, `"`)) || tc.log == "" && strings.Contains(logs, "birth rule") {
				t.Fatalf("logs %q", logs)
			}
			b.act(b.v, id, "inc", 0)
		})
	}
}

func TestUnbornAndCopiedBabasAreBornInPlace(t *testing.T) {
	b := newCounterBench(t)
	b.built(withBirth(`({ seed }) => ({ avatar: '` + testSVG + `'.replace("ID", seed) })`))
	write := func(home, id string, extra map[string]any) {
		env := map[string]any{"schemaVersion": 1, "babaId": id, "skill": "counter", "homeDir": home, "gen": 4, "savedAt": "2026-12-01T00:00:00.000Z", "state": map[string]any{"n": 4}}
		for k, v := range extra {
			env[k] = v
		}
		raw, _ := json.Marshal(env)
		writeFile(t, filepath.Join(stores.BabaDir(home, id), "state.json"), raw)
	}
	write(b.home, "counter-old", nil)
	write(b.home, "counter-named", map[string]any{"name": "Film check", "chosen": true, "gen": 0})

	waitFor(t, func() bool {
		old, named := b.row(b.v, "counter-old"), b.row(b.v, "counter-named")
		return b.saved("counter-old").Avatar != "" && b.saved("counter-named").Avatar != "" && old.Name != "" && named != nil
	})
	old, named := b.saved("counter-old"), b.saved("counter-named")
	if old.Name != core.DefaultName("counter-old", []string{"Film check"}) || old.Avatar != svgCalled("counter-old") || old.Chosen || old.Gen != 4 || old.SavedAt != "2026-12-01T00:00:00.000Z" {
		t.Fatalf("old: %+v", old)
	}
	if named.Name != "Film check" || named.Avatar != svgCalled("counter-named") || !named.Chosen || named.Gen != 0 {
		t.Fatalf("named: %+v", named)
	}
	b.expect(b.v, "counter-old", "v1", 4, 4)

	// A copy is a baba of its own.
	second := t.TempDir()
	if err := os.CopyFS(stores.BabaDir(second, "counter-named"), os.DirFS(stores.BabaDir(b.home, "counter-named"))); err != nil {
		t.Fatal(err)
	}
	write(second, "counter-old", map[string]any{"homeDir": b.home, "name": old.Name, "avatar": old.Avatar})
	if _, err := b.v.addHome(context.Background(), contracts.ApiAddHomeRequest{Path: second}); err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool {
		res, _ := b.v.listBabas(context.Background(), true, false)
		copies := b.v.babasIn(res.Babas, second)
		born := 0
		for _, row := range copies {
			env := b.saved(row.BabaID)
			if env == nil || env.Avatar == "" {
				continue
			}
			if row.BabaID == "counter-old" || env.Name == old.Name || env.Name == "Film check" || env.Avatar != core.DefaultAvatar(row.BabaID) {
				t.Fatalf("the copy is %+v", env)
			}
			born++
		}
		return born == 2 && len(copies) == 2
	})
	if again := b.saved("counter-old"); again.Name != old.Name || again.Avatar != old.Avatar {
		t.Fatalf("the copy changed the original: %+v", again)
	}
}
