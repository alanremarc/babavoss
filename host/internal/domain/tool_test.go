// A declared result shape accepts exactly the values it names.
package domain

import (
	"encoding/json"
	"testing"
)

func TestShapeOfFixedWords(t *testing.T) {
	var s Shape
	if err := json.Unmarshal([]byte(`{"fields":{"state":{"one":["open","draft"]}}}`), &s); err != nil {
		t.Fatal(err)
	}
	for state, want := range map[string]bool{"open": true, "merged": false} {
		if s.Matches(map[string]any{"state": state}) != want {
			t.Fatal(state)
		}
	}
	if json.Unmarshal([]byte(`{"one":[]}`), &s) == nil {
		t.Fatal("accepted a choice of nothing")
	}
}
