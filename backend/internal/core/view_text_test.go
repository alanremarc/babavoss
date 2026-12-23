// Tests for how views read in the CLI.
package core

import (
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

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
	diffText := FormatViewDiff("demo (T)", 1, 2, computeViewDiff(prev, next))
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
