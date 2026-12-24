// Tests how babas get their name and avatar.
package voss

import (
	"context"
	"strings"
	"testing"
	"time"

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
	if b.avatar(row.Avatar) != core.DefaultAvatar(id) || b.avatar(row.FirmwareAvatar) != core.DefaultMark("counter") {
		t.Fatal("not the default images")
	}
	if res := b.close(b.v, id); res.Saved || b.hasFolder(id) {
		t.Fatal("a name from birth is not a change")
	}

	id = b.open(b.v, "")
	row = b.row(b.v, id)
	b.act(b.v, id, "inc", 0)
	b.close(b.v, id)
	if env := b.saved(id); env.Name != row.Name || env.Avatar != core.DefaultAvatar(id) || env.Chosen {
		t.Fatalf("saved %+v", env)
	}
	if other := b.row(b.v, b.open(b.v, "")); other.Name == row.Name || other.Avatar == row.Avatar || other.FirmwareAvatar == "" {
		t.Fatalf("two alike: %+v", other)
	}
}

func TestBirthByTheFirmwaresRule(t *testing.T) {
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
			b.v.saves.Save(context.Background(), contracts.SavedBaba{BabaID: "counter-first", Tool: "counter", Folder: b.folder, Name: "First", Avatar: testSVG, Gen: 1})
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

func TestNamesAreUniqueInTheVoss(t *testing.T) {
	b := newCounterBench(t)
	b.built(withBirth(`() => ({ name: "Kuro" })`))
	other := t.TempDir()
	makeTool(t, other, "counter", withBirth(`() => ({ name: "Kuro" })`))
	first := b.open(b.v, "")
	second, err := b.v.newBaba(context.Background(), contracts.ApiNewBabaRequest{Tool: "counter", Folder: other})
	if err != nil {
		t.Fatal(err)
	}
	if name := b.row(b.v, first).Name; name != "Kuro" || second.Name == name || second.Name == "" {
		t.Fatalf("two folders gave the names %q and %q", name, second.Name)
	}
	if !strings.Contains(b.logs.String(), "is taken in this voss") {
		t.Fatalf("logs %q", b.logs.String())
	}
}
