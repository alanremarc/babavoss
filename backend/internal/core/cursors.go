// What each route last showed an agent, so that the next read gives only what changed, and the check of an expected gen.
package core

import (
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// GenCheckResult is the outcome of comparing an expected generation against current baba generation.
type GenCheckResult struct {
	OK          bool
	ExpectedGen int
	CurrentGen  int
}

// CheckGen checks optimistic concurrency strictly between expectedGen and currentGen.
func CheckGen(expectedGen, currentGen int) GenCheckResult {
	if expectedGen == currentGen {
		return GenCheckResult{OK: true}
	}
	return GenCheckResult{
		OK:          false,
		ExpectedGen: expectedGen,
		CurrentGen:  currentGen,
	}
}

// RouteCursorStore tracks the last observed view per (babaId, route) pair.
type RouteCursorStore struct {
	mu      sync.Mutex
	cursors map[string]contracts.RouteCursor
}

// NewRouteCursorStore creates an empty RouteCursorStore.
func NewRouteCursorStore() *RouteCursorStore {
	return &RouteCursorStore{
		cursors: make(map[string]contracts.RouteCursor),
	}
}

func cursorKey(babaID, route string) string {
	return babaID + "\x00" + route
}

// Get retrieves the stored cursor for a (babaId, route) pair.
func (s *RouteCursorStore) Get(babaID, route string) (contracts.RouteCursor, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	c, ok := s.cursors[cursorKey(babaID, route)]
	return c, ok
}

// Read updates the cursor and returns full (first read or full=true), unchanged, or diff.
func (s *RouteCursorStore) Read(babaID string, view contracts.BabaView, gen int, full bool) contracts.ViewReadResult {
	s.mu.Lock()
	defer s.mu.Unlock()

	k := cursorKey(babaID, view.Route)
	prev, hadPrev := s.cursors[k]

	s.cursors[k] = contracts.RouteCursor{
		Route:    view.Route,
		LastGen:  gen,
		LastView: view,
	}

	if full || !hadPrev {
		viewCopy := view
		return contracts.ViewReadResult{
			Kind: contracts.ViewReadKindFull,
			Gen:  gen,
			View: &viewCopy,
		}
	}

	diff := computeViewDiff(prev.LastView, view)
	if diff.Empty {
		return contracts.ViewReadResult{
			Kind:  contracts.ViewReadKindUnchanged,
			Gen:   gen,
			Route: view.Route,
		}
	}

	fromGen := prev.LastGen
	return contracts.ViewReadResult{
		Kind:    contracts.ViewReadKindDiff,
		FromGen: &fromGen,
		Gen:     gen,
		Diff:    &diff,
	}
}

// DiffAgainstCursor computes a diff against the stored cursor without mutating it.
func (s *RouteCursorStore) DiffAgainstCursor(babaID string, view contracts.BabaView) (*contracts.ViewDiff, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	prev, ok := s.cursors[cursorKey(babaID, view.Route)]
	if !ok {
		return nil, false
	}

	diff := computeViewDiff(prev.LastView, view)
	return &diff, true
}

// ClearBaba removes all stored route cursors for babaID.
func (s *RouteCursorStore) ClearBaba(babaID string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	prefix := babaID + "\x00"
	for k := range s.cursors {
		if strings.HasPrefix(k, prefix) {
			delete(s.cursors, k)
		}
	}
}
