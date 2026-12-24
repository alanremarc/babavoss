// Tests for the audit log.
package stores

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestAuditStore(t *testing.T) {
	ctx := context.Background()
	paths := ResolveDataDir(t.TempDir())
	audit := NewFileAuditLog(paths)
	for _, id := range []string{"p-alpha", "p-other"} {
		if err := os.MkdirAll(filepath.Join(paths.BabasDir, id), 0o755); err != nil {
			t.Fatal(err)
		}
	}

	// AuditLog append & read (single baba + all babas + crash-tolerant partial line)
	if err := audit.Append(ctx, contracts.AuditEvent{
		TS:        "2026-12-17T20:00:00Z",
		BabaID:    "p-alpha",
		Skill:     "notes",
		Actor:     contracts.AuditActorAgent,
		Kind:      contracts.AuditKindView,
		Route:     "/",
		Gen:       3,
		ViewBytes: 120,
		DiffBytes: 120,
		LatencyMs: 4,
	}); err != nil {
		t.Fatalf("audit.Append p-alpha failed: %v", err)
	}
	if err := audit.Append(ctx, contracts.AuditEvent{
		TS:        "2026-12-17T19:59:00Z",
		BabaID:    "p-other",
		Skill:     "notes",
		Actor:     contracts.AuditActorPerson,
		Kind:      contracts.AuditKindAct,
		Action:    "add",
		GenBefore: 0,
		GenAfter:  1,
		Status:    200,
		LatencyMs: 2,
	}); err != nil {
		t.Fatalf("audit.Append p-other failed: %v", err)
	}

	// Append a trailing truncated line to verify crash tolerance
	f, err := os.OpenFile(filepath.Join(paths.BabasDir, "p-alpha", "log.jsonl"), os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		t.Fatalf("open audit file failed: %v", err)
	}
	_, _ = f.WriteString(`{"ts":"2026-12-17T20:01:00Z","babaId":"p-alpha","skill":"demo","actor":"agent","kind":"wave"}` + "\n")
	_, _ = f.WriteString(`{"ts":"2026-12-17T20:01:00Z","babaId":"p-alpha"`)
	_ = f.Close()

	alphaEvents, err := audit.Read(ctx, "p-alpha")
	if err != nil || len(alphaEvents) != 1 || alphaEvents[0].Kind != contracts.AuditKindView {
		t.Fatalf("audit.Read(p-alpha) = (%+v, %v), want 1 view event", alphaEvents, err)
	}

	allEvents, err := audit.Read(ctx, "")
	if err != nil || len(allEvents) != 2 {
		t.Fatalf("audit.Read(\"\") = (%+v, %v), want 2 events", allEvents, err)
	}
	if allEvents[0].BabaID != "p-other" || allEvents[1].BabaID != "p-alpha" {
		t.Fatalf("audit.Read(\"\") not sorted by ts ascending: %+v", allEvents)
	}

	// A baba that is gone gets no folder back for what happens to it last.
	if err := audit.Append(ctx, contracts.AuditEvent{TS: "2026-12-17T20:02:00Z", BabaID: "p-gone", Kind: contracts.AuditKindBaba}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(paths.BabasDir, "p-gone")); !os.IsNotExist(err) {
		t.Fatalf("the log of a deleted baba came back: %v", err)
	}
}
