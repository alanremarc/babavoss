// Unit tests for FileJournalStore: project vs user files, append order, the entry cap, and corrupt-file safety.
package stores

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestFileJournalStore(t *testing.T) {
	ctx := context.Background()
	paths := ResolveSurfaceHome(t.TempDir())
	project := t.TempDir()
	store := NewFileJournalStore(paths)

	wantProjectFile := store.File(project)
	if filepath.Dir(wantProjectFile) != filepath.Join(paths.Root, "state", "journals") {
		t.Fatalf("project journal must live in the runtime home, got %q", wantProjectFile)
	}
	if sibling := store.File(filepath.Join(t.TempDir(), filepath.Base(project))); sibling == wantProjectFile {
		t.Fatal("two projects with the same folder name must not share a journal")
	}
	if got := store.File(""); got != filepath.Join(paths.Root, "state", "journal.json") {
		t.Fatalf("user journal = %q", got)
	}

	if entries, err := store.Read(ctx, project); err != nil || len(entries) != 0 {
		t.Fatalf("missing journal = (%v, %v), want empty", entries, err)
	}

	first := contracts.JournalEntry{
		TS: "2026-12-19T12:00:00.000Z", Skill: "review", Text: "refused thrice", Actor: contracts.AuditActorAgent,
		TaskID: "review-1", Gen: 4, BundleSha256: "abc", Stale: true,
		After: &contracts.JournalAnchor{TS: "2026-12-19T11:59:00.000Z", Kind: contracts.AuditKindAct, Target: "sign", Outcome: "422"},
	}
	if err := store.Append(ctx, project, first); err != nil {
		t.Fatal(err)
	}
	if err := store.Append(ctx, project, contracts.JournalEntry{TS: "2026-12-19T12:01:00.000Z", Skill: "explorer", Text: "second"}); err != nil {
		t.Fatal(err)
	}
	if err := store.Append(ctx, "", contracts.JournalEntry{TS: "2026-12-19T12:02:00.000Z", Skill: "notes", Text: "user level"}); err != nil {
		t.Fatal(err)
	}

	entries, err := store.Read(ctx, project)
	if err != nil || len(entries) != 2 {
		t.Fatalf("project entries = (%v, %v)", entries, err)
	}
	if entries[0].Text != "refused thrice" || entries[1].Text != "second" {
		t.Fatalf("entries out of order: %+v", entries)
	}
	if entries[0].Stale {
		t.Fatal("Stale is derived on read and must never be stored")
	}
	if entries[0].After == nil || entries[0].After.Target != "sign" || entries[0].BundleSha256 != "abc" {
		t.Fatalf("anchor or bundle hash lost: %+v", entries[0])
	}
	userEntries, err := store.Read(ctx, "")
	if err != nil || len(userEntries) != 1 || userEntries[0].Skill != "notes" {
		t.Fatalf("user entries = (%v, %v)", userEntries, err)
	}

	raw, err := os.ReadFile(wantProjectFile)
	if err != nil {
		t.Fatal(err)
	}
	var onDisk contracts.JournalFile
	if err := json.Unmarshal(raw, &onDisk); err != nil || onDisk.SchemaVersion != 1 {
		t.Fatalf("on-disk journal = (%+v, %v)", onDisk, err)
	}
	if strings.Contains(string(raw), `"stale"`) {
		t.Fatal("stale flag leaked to disk")
	}
}

func TestFileJournalStoreCapAndCorruptFile(t *testing.T) {
	ctx := context.Background()
	store := NewFileJournalStore(ResolveSurfaceHome(t.TempDir()))
	project := t.TempDir()

	for i := 0; i < contracts.MaxJournalEntries+3; i++ {
		if err := store.Append(ctx, project, contracts.JournalEntry{Skill: "s", Text: fmt.Sprintf("n%d", i)}); err != nil {
			t.Fatal(err)
		}
	}
	entries, err := store.Read(ctx, project)
	if err != nil || len(entries) != contracts.MaxJournalEntries {
		t.Fatalf("capped entries = (%d, %v)", len(entries), err)
	}
	if entries[0].Text != "n3" || entries[len(entries)-1].Text != fmt.Sprintf("n%d", contracts.MaxJournalEntries+2) {
		t.Fatalf("cap dropped the wrong end: first=%q last=%q", entries[0].Text, entries[len(entries)-1].Text)
	}

	broken := t.TempDir()
	if err := os.MkdirAll(filepath.Dir(store.File(broken)), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(store.File(broken), []byte("{not json"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := store.Append(ctx, broken, contracts.JournalEntry{Skill: "s", Text: "x"}); err == nil {
		t.Fatal("appending to an unparseable journal must fail rather than overwrite it")
	}
	if raw, _ := os.ReadFile(store.File(broken)); string(raw) != "{not json" {
		t.Fatalf("unparseable journal was modified: %q", raw)
	}
}
