// Tests for how views and differences read, and that their text tells the truth about actions.
package domain

import (
	"reflect"
	"strings"
	"testing"
)

var (
	kizi = Session{Name: "kizi", Skill: "canvas", Gen: 5, Status: StatusActive}
	told = SessionView{
		Route: "/", Title: "Board",
		Facts: map[string]any{"hidden": 1},
		Actions: []ActionSpec{
			{Name: "move", Description: "Move a box", Params: map[string]ActionParam{
				"zoom": {Type: "number"}, "to": {Type: "string", Required: true}, "box": {Type: "string", Required: true},
			}},
			{Name: "clear", Description: "Remove <all>"},
			{Name: "save"},
		},
		Links: []string{"/boxes", "/log"},
		Text: []TextPart{
			{Key: "boxes", Text: "Two boxes.\n", Actions: []string{"move", "fly", "move"}},
			{Key: "empty", Actions: []string{"fly"}},
		},
	}
)

func lines(text ...string) string { return strings.Join(text, "\n") }

func same(t *testing.T, got, want string) {
	t.Helper()
	if got != want {
		t.Errorf("got:\n%s\n\nwant:\n%s", got, want)
	}
}

func TestSpliceViewActions(t *testing.T) {
	want := []TextPart{
		{Key: "boxes", Text: "Two boxes.", Actions: []string{"move"}},
		{Key: OtherActionsKey, Text: "You can also:", Actions: []string{"clear", "save"}},
	}
	if got := SpliceViewActions(told); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v", got)
	}
	if len(told.Text[0].Actions) != 3 {
		t.Fatal("the view must not change")
	}
	if got := SpliceViewActions(SessionView{Actions: told.Actions}); got != nil {
		t.Fatalf("a view without text has no parts, got %+v", got)
	}
}

func TestFormatFullViewText(t *testing.T) {
	same(t, FormatFullViewText(kizi, told), lines(
		"kizi (canvas) / @ gen 5 — Board",
		"",
		"Two boxes.",
		"  - move(box:string, to:string, zoom?:number) — Move a box",
		"",
		"You can also:",
		"  - clear — Remove <all>",
		"  - save",
		"",
		"links: /boxes, /log",
	))
}

func TestFormatFullViewTextWithoutText(t *testing.T) {
	long := strings.Repeat("x", 90)
	view := SessionView{
		Route: "/", Title: "Board", Actions: told.Actions[1:2], Links: []string{"/log"},
		Facts: map[string]any{
			"b": "<two>", "a": []any{1.0, 2.0}, "none": nil, "rows": []any{map[string]any{"id": 1.0}, nil},
			"wide": map[string]any{"z": long, "y": 1.0}, "blank": []any{},
		},
	}
	want := lines(
		"kizi (canvas) / @ gen 5 — Board",
		"facts:",
		"  a: [1,2]",
		`  b: "<two>"`,
		"  blank: []",
		"  none: null",
		"  rows:",
		`    - {"id":1}`,
		"    - null",
		"  wide:",
		"    y: 1",
		`    z: "`+long+`"`,
		"actions:",
		"  - clear — Remove <all>",
		"links: /log",
	)
	for range 20 { // map order must not show
		same(t, FormatFullViewText(kizi, view), want)
	}

	broken := kizi
	broken.Status, broken.Error = StatusError, "needs canvas/3"
	same(t, FormatFullViewText(broken, SessionView{Route: "/", Title: "Board"}), lines(
		"kizi (canvas) / @ gen 5 — Board", "error: needs canvas/3", "facts: (none)", "actions: (none)",
	))
}

func TestFormatDiffViewText(t *testing.T) {
	prev := told
	prev.Title = "Old"
	prev.Text = []TextPart{{Key: "boxes", Text: "One box.", Actions: []string{"move"}}, {Key: "hint", Text: "Add one."}}
	same(t, FormatDiffViewText(kizi, told, ComputeViewDiff(4, prev, 5, told)), lines(
		"kizi (canvas) / @ gen 5, changes since gen 4",
		"title: Board",
		"",
		"Two boxes.",
		"  - move(box:string, to:string, zoom?:number) — Move a box",
		"",
		"no longer said: hint",
		"",
		"links: /boxes, /log",
	))

	quiet := told
	quiet.Links = nil
	same(t, FormatDiffViewText(kizi, quiet, ComputeViewDiff(4, quiet, 5, quiet)), lines(
		"kizi (canvas) / @ gen 5, changes since gen 4", "(no changes)",
	))
}

func TestFormatDiffViewTextWithoutText(t *testing.T) {
	prev := SessionView{Route: "/", Facts: map[string]any{"n": 1, "gone": 1}, Actions: []ActionSpec{{Name: "undo"}}}
	curr := SessionView{Route: "/", Facts: map[string]any{"n": 2, "new": "x"}, Actions: []ActionSpec{{Name: "add"}}}
	same(t, FormatDiffViewText(kizi, curr, ComputeViewDiff(4, prev, 5, curr)), lines(
		"kizi (canvas) / @ gen 5, changes since gen 4",
		"facts:",
		`  + new: "x"`,
		"  ~ n: 2",
		"  - gone",
		"actions:",
		"  - add",
	))
	same(t, FormatDiffViewText(kizi, curr, ComputeViewDiff(4, curr, 5, curr)), lines(
		"kizi (canvas) / @ gen 5, changes since gen 4", "facts: (no changes)", "actions:", "  - add",
	))
}

func TestFormatDiffViewTextIsFullWhenTheTextIsGone(t *testing.T) {
	curr := told
	curr.Text = nil
	same(t, FormatDiffViewText(kizi, curr, ComputeViewDiff(4, told, 5, curr)), FormatFullViewText(kizi, curr))
}
