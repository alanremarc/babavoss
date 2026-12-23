// Tests for stores used by many callers at once.
package stores

import (
	"context"
	"fmt"
	"sync"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestConcurrentStoreAccess(t *testing.T) {
	ctx := context.Background()
	paths := ResolveDataDir(t.TempDir())
	home := t.TempDir()
	saves := NewFileBabaStore(func() []string { return []string{home} })
	audit := NewFileAuditLog(paths)
	homes := NewFileHomeStore(paths)

	var wg sync.WaitGroup
	for i := range 10 {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			babaID := fmt.Sprintf("p-%d", n)
			if err := saves.Save(ctx, contracts.SavedBaba{
				SchemaVersion: 1,
				BabaID:        babaID,
				Skill:         "demo",
				HomeDir:       home,
				Gen:           n,
				SavedAt:       "2026-12-17T20:00:00Z",
				State:         map[string]any{"n": n},
			}); err != nil {
				t.Errorf("concurrent save %d failed: %v", n, err)
			}
			if err := audit.Append(ctx, contracts.AuditEvent{
				TS:     "2026-12-17T20:00:00Z",
				BabaID: "p-shared",
				Skill:  "demo",
				Actor:  contracts.AuditActorAgent,
				Kind:   contracts.AuditKindView,
				Route:  "/",
				Gen:    n,
			}); err != nil {
				t.Errorf("concurrent audit %d failed: %v", n, err)
			}
			if _, err := homes.Touch(ctx, fmt.Sprintf("/tmp/work-%d/app", n), ""); err != nil {
				t.Errorf("concurrent home touch %d failed: %v", n, err)
			}
		}(i)
	}
	wg.Wait()

	savedList, err := saves.List(ctx)
	if err != nil || len(savedList) != 10 {
		t.Fatalf("expected 10 saves, got (%d, %v)", len(savedList), err)
	}
	events, err := audit.Read(ctx, "p-shared")
	if err != nil || len(events) != 10 {
		t.Fatalf("expected 10 audit events, got (%d, %v)", len(events), err)
	}
	homeList, err := homes.List(ctx)
	if err != nil || len(homeList) != 10 {
		t.Fatalf("expected 10 homes, got (%d, %v)", len(homeList), err)
	}
}
