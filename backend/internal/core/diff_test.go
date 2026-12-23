// Tests for view diffs, the gen check, and their text form.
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
	diff := ComputeViewDiff(testViewA, testViewB)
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

	same := ComputeViewDiff(testViewA, testViewA)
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

func TestCheckGen(t *testing.T) {
	if got := CheckGen(3, 3); !got.OK {
		t.Fatalf("expected OK for matching gen, got %+v", got)
	}
	got := CheckGen(2, 3)
	if got.OK || got.ExpectedGen != 2 || got.CurrentGen != 3 {
		t.Fatalf("unexpected CheckGen mismatch result: %+v", got)
	}
}

func TestDeepEqualNumericParity(t *testing.T) {
	if !DeepEqual(1, float64(1)) {
		t.Fatalf("expected int 1 and float64 1 to be DeepEqual")
	}
	if !DeepEqual([]string{"a", "b"}, []any{"a", "b"}) {
		t.Fatalf("expected []string and []any with same elements to be DeepEqual")
	}
	if DeepEqual(map[string]any{"a": 1}, map[string]any{"a": 2}) {
		t.Fatalf("expected differing maps not to be DeepEqual")
	}
}

func TestOpinionatedAgentFormatting(t *testing.T) {
	view := contracts.BabaView{
		Route: "/1",
		Title: "Baba",
		Facts: map[string]any{
			"count": 2,
			"items": []map[string]any{
				{"id": 1, "title": "First"},
				{"id": 2, "title": "Second"},
			},
			"summary": map[string]any{
				"alpha": strings.Repeat("a", 40),
				"beta":  strings.Repeat("b", 40),
			},
		},
		Actions: []contracts.ActionDescriptor{
			{
				Name:        "record",
				Description: "Record item",
				Params: map[string]contracts.ActionParam{
					"by":       {Type: "string", Required: false},
					"summary":  {Type: "string", Required: true},
					"severity": {Type: "blocker|should", Required: true},
					"note":     {Type: "string", Required: false},
				},
			},
		},
	}

	got := FormatView("demo (T)", 1, view)
	wantLines := []string{
		"  count: 2",
		"  items:",
		`    - {"id":1,"title":"First"}`,
		`    - {"id":2,"title":"Second"}`,
		"  summary:",
		`    alpha: "` + strings.Repeat("a", 40) + `"`,
		"  - record(severity:blocker|should, summary:string, by?:string, note?:string) — Record item",
	}
	for _, want := range wantLines {
		if !strings.Contains(got, want) {
			t.Fatalf("expected the text to contain %q:\n%s", want, got)
		}
	}

	// Large changed fact omits old value in diff; added action includes full signature.
	prev := contracts.BabaView{
		Route: "/1",
		Title: "Baba",
		Facts: map[string]any{"blob": strings.Repeat("x", 80)},
	}
	next := contracts.BabaView{
		Route: "/1",
		Title: "Baba",
		Facts: map[string]any{"blob": strings.Repeat("y", 80)},
		Actions: []contracts.ActionDescriptor{
			{
				Name:        "sign",
				Description: "Sign it",
				Params: map[string]contracts.ActionParam{
					"by":   {Type: "string", Required: false},
					"note": {Type: "string", Required: true},
				},
			},
		},
	}
	diffText := FormatViewDiff("demo (T)", 1, 2, ComputeViewDiff(prev, next))
	if strings.Contains(diffText, strings.Repeat("x", 80)) {
		t.Fatalf("expected large changed fact diff to omit old value:\n%s", diffText)
	}
	if !strings.Contains(diffText, `  ~ blob: "`+strings.Repeat("y", 80)+`"`) {
		t.Fatalf("expected large changed fact diff to show new value:\n%s", diffText)
	}
	if !strings.Contains(diffText, "  + sign(note:string, by?:string) — Sign it") {
		t.Fatalf("expected added action diff to include signature:\n%s", diffText)
	}
}
