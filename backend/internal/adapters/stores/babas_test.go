// Unit tests for FileBabaStore: one folder each, states that cannot be read, and snapshots.
package stores

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func putFile(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func readFile(t *testing.T, path string) string {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func savedIn(folder, id string, gen int) contracts.SavedBaba {
	return contracts.SavedBaba{
		SchemaVersion: 1, BabaID: id, Tool: "notes", Folder: folder, Gen: gen,
		SavedAt: "2026-12-17T20:00:00.000Z", State: map[string]any{"items": []any{"one"}},
	}
}

func TestBabaIsOneFolderOfTheDataFolder(t *testing.T) {
	ctx, folder, paths := context.Background(), t.TempDir(), ResolveDataDir(t.TempDir())
	store := NewFileBabaStore(paths)

	if saved, err := store.Load(ctx, "notes-1"); saved != nil || err != nil || store.Has("notes-1") {
		t.Fatalf("missing baba = (%v, %v)", saved, err)
	}
	want := savedIn(folder, "notes-1", 3)
	if err := store.Save(ctx, want); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(paths.Root, "babas", "notes-1", "state.json")); err != nil {
		t.Fatal(err)
	}
	if entries, err := os.ReadDir(folder); err != nil || len(entries) != 0 {
		t.Fatalf("the folder a baba points at holds %v, %v", entries, err)
	}

	// The folder is a fact of the baba, so the baba outlives it.
	if err := os.Remove(folder); err != nil {
		t.Fatal(err)
	}
	fresh := NewFileBabaStore(paths)
	if got, err := fresh.Load(ctx, "notes-1"); err != nil || !reflect.DeepEqual(*got, want) || !fresh.Has("notes-1") {
		t.Fatalf("loaded (%+v, %v)", got, err)
	}
	if removed, err := fresh.RemoveUnchanged(ctx, "notes-1"); removed || err != nil {
		t.Fatalf("a changed baba was removed (%v)", err)
	}
	if err := fresh.Remove(ctx, "notes-1"); err != nil {
		t.Fatal(err)
	}
	if entries, err := os.ReadDir(paths.BabasDir); err != nil || len(entries) != 0 {
		t.Fatalf("a removed baba left %v, %v", entries, err)
	}
}

func TestUnreadableStateIsAnErrorAndHidesNothingElse(t *testing.T) {
	ctx, folder := context.Background(), t.TempDir()
	store := NewFileBabaStore(ResolveDataDir(t.TempDir()))
	if err := store.Save(ctx, savedIn(folder, "good", 1)); err != nil {
		t.Fatal(err)
	}
	putFile(t, filepath.Join(store.babaDir("bad"), "state.json"), "{not-json")
	putFile(t, filepath.Join(store.babaDir("newer"), "state.json"), `{"schemaVersion":2,"gen":1}`)
	for _, id := range []string{"bad", "newer"} {
		if saved, err := store.Load(ctx, id); err == nil {
			t.Fatalf("%s loaded as %+v", id, saved)
		}
	}
	listed, err := store.List(ctx)
	if err != nil || len(listed) != 3 || listed[0].BabaID != "good" {
		t.Fatalf("listed (%+v, %v)", listed, err)
	}
}

func TestSnapshotsAreOneFileEachAndOnlyTheNewestStay(t *testing.T) {
	ctx, folder := context.Background(), t.TempDir()
	store := NewFileBabaStore(ResolveDataDir(t.TempDir()))
	if kept, err := store.Snapshots(ctx, "notes-1"); kept != nil || err != nil {
		t.Fatalf("snapshots of no baba = (%v, %v)", kept, err)
	}
	for gen := 1; gen <= contracts.KeptSnapshots+2; gen++ { // past 9, where names no longer sort like numbers
		one := contracts.Snapshot{Reason: contracts.SnapshotBeforeReset, TakenAt: "2026-12-17T20:00:00.000Z", SavedBaba: savedIn(folder, "notes-1", gen)}
		if err := store.SaveSnapshot(ctx, one); err != nil {
			t.Fatal(err)
		}
	}
	kept, err := store.Snapshots(ctx, "notes-1")
	if err != nil || len(kept) != contracts.KeptSnapshots {
		t.Fatalf("kept %d, %v", len(kept), err)
	}
	for i, one := range kept {
		if one.Gen != contracts.KeptSnapshots+2-i || one.Reason != contracts.SnapshotBeforeReset || !reflect.DeepEqual(one.State, savedIn(folder, "notes-1", 1).State) {
			t.Fatalf("snapshot %d is %+v", i, one)
		}
	}
	if removed, err := store.RemoveUnchanged(ctx, "notes-1"); removed || err != nil {
		t.Fatalf("a baba with snapshots was removed (%v)", err)
	}
	if list, err := store.List(ctx); err != nil || len(list) != 1 || !list[0].CanUndo {
		t.Fatalf("listed %+v, %v", list, err)
	}
}
