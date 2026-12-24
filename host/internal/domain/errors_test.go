// Tests for error codes: matching, messages, and HTTP statuses.
package domain

import (
	"errors"
	"fmt"
	"testing"
)

func TestErrorMatchesBySentinelCode(t *testing.T) {
	err := fmt.Errorf("reading: %w", NewError(E_NOT_DECLARED, "path %q", "x"))
	if !errors.Is(err, ErrNotDeclared) || errors.Is(err, ErrOutside) {
		t.Fatalf("the sentinel of the same code must match, and no other: %v", err)
	}
	if errors.Is(NewError(E_INVALID, "a"), NewError(E_INVALID, "b")) {
		t.Fatal("two messages are two errors")
	}
	if got := NewError(E_INVALID, "bad %d", 1).Error(); got != "E_INVALID: bad 1" {
		t.Fatalf("got %q", got)
	}
	if got := ErrOff.Error(); got != "E_OFF" {
		t.Fatalf("got %q", got)
	}
}

func TestErrorHTTPStatus(t *testing.T) {
	for code, want := range map[ErrorCode]int{
		E_NOT_FOUND: 404, E_AMBIGUOUS: 400, E_SKILL_NAME: 400, E_CONFLICT: 409, E_REFUSED: 422, E_SCHEMA: 500, E_PROGRAM: 500,
		E_NOT_DECLARED: 403, E_OUTSIDE: 403, E_OFF: 403, E_TIMEOUT: 504, E_UNAUTHORIZED: 401, E_INVALID: 400, "E_NEW": 500,
	} {
		if got := NewError(code, "").HTTPStatus(); got != want {
			t.Errorf("%s: got %d, want %d", code, got, want)
		}
	}
}
