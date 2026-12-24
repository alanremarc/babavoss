// Tests for the difference between two views.
package domain

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func TestComputeViewDiffFacts(t *testing.T) {
	prev := SessionView{Route: "/", Title: "Old", Facts: map[string]any{"same": 1, "n": 1.0, "gone": true, "also": nil}}
	curr := SessionView{
		Route: "/", Title: "New", Facts: map[string]any{"same": 1.0, "n": 2.0, "new": []any{"x"}},
		Actions: []ActionSpec{{Name: "add"}},
	}
	diff := ComputeViewDiff(3, prev, 5, curr)
	title := "New"
	want := ViewDiff{
		FromGen: 3, ToGen: 5, Route: "/", TitleChanged: &title,
		AddedFacts: map[string]any{"new": []any{"x"}}, ChangedFacts: map[string]any{"n": 2.0}, RemovedFacts: []string{"also", "gone"},
		ChangedParts: []TextPart{}, RemovedParts: []string{}, Actions: curr.Actions,
	}
	if !reflect.DeepEqual(diff, want) {
		t.Fatalf("got  %+v\nwant %+v", diff, want)
	}
}

func TestComputeViewDiffOfNothingHasNoNulls(t *testing.T) {
	raw, err := json.Marshal(ComputeViewDiff(1, SessionView{}, 1, SessionView{}))
	if err != nil || strings.Contains(string(raw), "null") || strings.Contains(string(raw), "titleChanged") {
		t.Fatalf("got %s, %v", raw, err)
	}
}

func TestComputeViewDiffParts(t *testing.T) {
	move := ActionSpec{Name: "move", Description: "Move it"}
	prev := SessionView{
		Actions: []ActionSpec{move, {Name: "undo"}},
		Text: []TextPart{
			{Key: "still", Text: "Same."}, {Key: "words", Text: "One."}, {Key: "act", Text: "A box.", Actions: []string{"move"}},
			{Key: "twice", Text: "a"}, {Key: "twice", Text: "b"}, {Key: "gone", Text: "Bye."},
		},
	}
	curr := SessionView{
		// move takes a parameter now, so the part that lists it reads differently.
		Actions: []ActionSpec{{Name: "move", Description: "Move it", Params: map[string]ActionParam{"x": {Type: "number"}}}},
		Text: []TextPart{
			{Key: "still", Text: "Same.\n"}, {Key: "words", Text: "Two."}, {Key: "act", Text: "A box.", Actions: []string{"move"}},
			{Key: "twice", Text: "a"}, {Key: "twice", Text: "b"}, {Key: "new", Text: "Hi.", Actions: []string{"undo"}},
		},
	}
	diff := ComputeViewDiff(1, prev, 2, curr)
	want := []TextPart{{Key: "words", Text: "Two."}, {Key: "act", Text: "A box.", Actions: []string{"move"}}, {Key: "new", Text: "Hi."}}
	if !reflect.DeepEqual(diff.ChangedParts, want) {
		t.Errorf("changed: %+v", diff.ChangedParts)
	}
	if want := []string{"gone", OtherActionsKey}; !reflect.DeepEqual(diff.RemovedParts, want) {
		t.Errorf("removed: %q", diff.RemovedParts)
	}
}

func TestSameValue(t *testing.T) {
	for _, c := range []struct {
		a, b any
		want bool
	}{
		{nil, nil, true}, {nil, 0, false}, {1, 1.0, true}, {uint8(1), int64(1), true}, {json.Number("1"), 1.0, true}, {1, "1", false},
		{json.Number("9007199254740993"), json.Number("9007199254740992"), false}, {int64(9007199254740993), int64(9007199254740992), false},
		{[]any{1, "a"}, []string{"a"}, false}, {[]any{"a"}, []string{"a"}, true}, {[]any{}, map[string]any{}, false},
		{map[string]any{"a": []any{1}}, map[string]any{"a": []any{1.0}}, true}, {map[string]any{"a": nil}, map[string]any{"b": nil}, false},
		{map[string]any{"a": 1}, map[int]any{1: 1}, false}, {true, true, true}, {"a", "b", false},
	} {
		if got := sameValue(c.a, c.b); got != c.want {
			t.Errorf("%#v and %#v: got %v", c.a, c.b, got)
		}
		if got := sameValue(c.b, c.a); got != c.want {
			t.Errorf("%#v and %#v: got %v", c.b, c.a, got)
		}
	}
}
