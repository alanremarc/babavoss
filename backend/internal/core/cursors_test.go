// Tests for route cursors and the check of an expected gen.
package core

import (
	"testing"
)

func TestCheckGen(t *testing.T) {
	if got := CheckGen(3, 3); !got.OK {
		t.Fatalf("expected OK for matching gen, got %+v", got)
	}
	got := CheckGen(2, 3)
	if got.OK || got.ExpectedGen != 2 || got.CurrentGen != 3 {
		t.Fatalf("unexpected CheckGen mismatch result: %+v", got)
	}
}
