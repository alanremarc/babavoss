// Tests for the difference between two views.
package core

import (
	"reflect"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var (
	testViewA = contracts.BabaView{
		Route: "/",
		Title: "Notes",
		Facts: map[string]any{"count": 1, "items": []string{"first"}},
		Actions: []contracts.ActionDescriptor{
			{Name: "add", Description: "Add a note"},
		},
		Links: []string{"/archive"},
	}

	testViewB = contracts.BabaView{
		Route: "/",
		Title: "Notes (2)",
		Facts: map[string]any{"count": 2, "items": []string{"first", "second"}, "dirty": true},
		Actions: []contracts.ActionDescriptor{
			{Name: "add", Description: "Add a note"},
			{Name: "clear", Description: "Clear all notes"},
		},
		Links: []string{"/archive", "/export"},
	}
)

func TestComputeViewDiff(t *testing.T) {
	diff := computeViewDiff(testViewA, testViewB)
	if diff.Empty {
		t.Fatalf("expected non-empty diff")
	}
	if diff.TitleChanged == nil || diff.TitleChanged.Before != "Notes" || diff.TitleChanged.After != "Notes (2)" {
		t.Fatalf("unexpected TitleChanged: %+v", diff.TitleChanged)
	}
	wantFacts := []contracts.FactChange{
		{Key: "count", Kind: contracts.FactChanged, Before: 1, After: 2},
		{Key: "dirty", Kind: contracts.FactAdded, After: true},
		{Key: "items", Kind: contracts.FactChanged, Before: []string{"first"}, After: []string{"first", "second"}},
	}
	if !reflect.DeepEqual(diff.Facts, wantFacts) {
		t.Fatalf("diff.Facts = %#v, want %#v", diff.Facts, wantFacts)
	}
	if len(diff.Actions.Added) != 1 || diff.Actions.Added[0].Name != "clear" {
		t.Fatalf("unexpected actions.added: %+v", diff.Actions.Added)
	}
	if len(diff.Actions.Removed) != 0 || diff.Actions.Removed == nil {
		t.Fatalf("expected non-nil empty actions.removed, got %#v", diff.Actions.Removed)
	}
	if !reflect.DeepEqual(diff.Links.Added, []string{"/export"}) {
		t.Fatalf("unexpected links.added: %+v", diff.Links.Added)
	}

	same := computeViewDiff(testViewA, testViewA)
	if !same.Empty {
		t.Fatalf("expected empty diff for identical views, got %+v", same)
	}
}

func TestRouteCursorStoreAndFormatting(t *testing.T) {
	cursors := NewRouteCursorStore()

	first := cursors.Read("p-1", testViewA, 0, false)
	if first.Kind != contracts.ViewReadKindFull {
		t.Fatalf("expected full on first read, got %q", first.Kind)
	}

	second := cursors.Read("p-1", testViewA, 0, false)
	if second.Kind != contracts.ViewReadKindUnchanged {
		t.Fatalf("expected unchanged on identical read, got %q", second.Kind)
	}
	if got := FormatViewRead("notes (p-1)", second, nil); got != "notes (p-1) / unchanged (gen 0)" {
		t.Fatalf("unexpected unchanged format: %q", got)
	}

	third := cursors.Read("p-1", testViewB, 1, false)
	if third.Kind != contracts.ViewReadKindDiff {
		t.Fatalf("expected diff on mutation, got %q", third.Kind)
	}
	if third.FromGen == nil || *third.FromGen != 0 {
		t.Fatalf("expected fromGen=0, got %v", third.FromGen)
	}

	formatted := FormatViewRead("notes (p-1)", third, []contracts.BabaNotice{
		{Kind: contracts.BabaNoticeOpenedByPerson, Skill: "board", BabaID: "p-2", At: "2026-12-17T20:00:00Z"},
	})
	for _, substr := range []string{
		"notice: opened by person: board (p-2)",
		"diff gen 0 -> 1",
		"~ count: 1 -> 2",
		"+ clear",
	} {
		if !strings.Contains(formatted, substr) {
			t.Fatalf("expected formatted output to contain %q:\n%s", substr, formatted)
		}
	}

	forced := cursors.Read("p-1", testViewB, 1, true)
	if forced.Kind != contracts.ViewReadKindFull {
		t.Fatalf("expected full on forced full read, got %q", forced.Kind)
	}

	if d, ok := cursors.DiffAgainstCursor("p-1", testViewA); !ok || d == nil || d.Empty {
		t.Fatalf("expected non-empty DiffAgainstCursor, got ok=%v diff=%+v", ok, d)
	}

	cursors.ClearBaba("p-1")
	if _, ok := cursors.Get("p-1", "/"); ok {
		t.Fatalf("expected cursor cleared for p-1")
	}
}

func TestDeepEqualNumericParity(t *testing.T) {
	if !deepEqual(1, float64(1)) {
		t.Fatalf("expected int 1 and float64 1 to be deepEqual")
	}
	if !deepEqual([]string{"a", "b"}, []any{"a", "b"}) {
		t.Fatalf("expected []string and []any with same elements to be deepEqual")
	}
	if deepEqual(map[string]any{"a": 1}, map[string]any{"a": 2}) {
		t.Fatalf("expected differing maps not to be deepEqual")
	}
}

var (
	toldViewA = contracts.BabaView{
		Route: "/",
		Title: "Canvas",
		Facts: map[string]any{"cards": 1},
		Actions: []contracts.ActionDescriptor{
			{Name: "add", Description: "Add a card", Params: map[string]contracts.ActionParam{"title": {Type: "string", Required: true}}},
			{Name: "remove", Description: "Remove a card", Params: map[string]contracts.ActionParam{"id": {Type: "string", Required: true}}},
		},
		Links: []string{"/card/c1"},
		Text: []contracts.TextPart{
			{Key: "how", Text: "A canvas holds cards.\n", Actions: []string{"add", "clear"}},
			{Key: "card c1", Text: "c1 First"},
		},
	}

	toldViewB = contracts.BabaView{
		Route:   "/",
		Title:   "Canvas",
		Facts:   map[string]any{"cards": 1},
		Actions: toldViewA.Actions,
		Links:   []string{"/card/c2"},
		Text: []contracts.TextPart{
			{Key: "how", Text: "A canvas holds cards.", Actions: []string{"add"}},
			{Key: "card c2", Text: "c2 Second"},
		},
	}
)

func TestToldViewIsReadAsItsText(t *testing.T) {
	full := FormatView("canvas", 3, toldViewA)
	wantFull := strings.Join([]string{
		"canvas / (gen 3) — Canvas",
		"",
		"A canvas holds cards.",
		"  - add(title:string) — Add a card",
		"",
		"c1 First",
		"",
		"You can also:",
		"  - remove(id:string) — Remove a card",
		"",
		"links: /card/c1",
	}, "\n")
	if full != wantFull {
		t.Fatalf("FormatView =\n%s\nwant\n%s", full, wantFull)
	}

	diff := computeViewDiff(toldViewA, toldViewB)
	if !diff.Told || diff.Empty || len(diff.Facts) != 0 {
		t.Fatalf("unexpected diff: %+v", diff)
	}
	wantText := []contracts.TextChange{
		{Key: "card c2", Kind: contracts.FactAdded, Said: "c2 Second"},
		{Key: "card c1", Kind: contracts.FactRemoved},
	}
	if !reflect.DeepEqual(diff.Text, wantText) {
		t.Fatalf("diff.Text = %#v, want %#v", diff.Text, wantText)
	}
	got := FormatViewDiff("canvas", 3, 4, diff)
	want := strings.Join([]string{
		"canvas / (diff gen 3 -> 4)",
		"",
		"c2 Second",
		"",
		"no longer said: card c1",
		"",
		"links: +/card/c2, -/card/c1",
	}, "\n")
	if got != want {
		t.Fatalf("FormatViewDiff =\n%s\nwant\n%s", got, want)
	}

	if same := computeViewDiff(toldViewA, toldViewA); !same.Empty {
		t.Fatalf("expected an empty diff for the same text, got %+v", same)
	}
}
