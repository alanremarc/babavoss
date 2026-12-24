// Unit tests for FileBabaStore: folders in homes, moved homes, own code, claims, and what removal leaves behind.
package stores

import (
	"context"
	"errors"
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

func savedIn(home, id string, gen int) contracts.SavedBaba {
	return contracts.SavedBaba{
		SchemaVersion: 1, BabaID: id, Skill: "notes", HomeDir: home, Gen: gen,
		SavedAt: "2026-12-17T20:00:00.000Z", State: map[string]any{"items": []any{"one"}},
	}
}

func TestBabaIsOneFolderInItsHome(t *testing.T) {
	ctx := context.Background()
	home, other := t.TempDir(), t.TempDir()
	store := NewFileBabaStore(func() []string { return []string{other, home} })

	if saved, err := store.Load(ctx, "notes-1"); saved != nil || err != nil {
		t.Fatalf("missing baba = (%v, %v)", saved, err)
	}
	want := savedIn(home, "notes-1", 3)
	if err := store.Save(ctx, want); err != nil {
		t.Fatal(err)
	}
	if got, err := store.Load(ctx, "notes-1"); err != nil || !reflect.DeepEqual(*got, want) {
		t.Fatalf("loaded (%+v, %v)", got, err)
	}
	if readFile(t, filepath.Join(home, ".baba", "babas", ".gitignore")) != "*\n" {
		t.Fatal("babas are not kept out of the home's repository")
	}
	if _, err := os.Stat(filepath.Join(home, ".baba", "babas", "notes-1", "state.json")); err != nil {
		t.Fatal(err)
	}

	// A new store finds the baba through the homes alone.
	fresh := NewFileBabaStore(func() []string { return []string{other, home} })
	if got := fresh.Find(ctx, "notes-1"); got != home {
		t.Fatalf("found in %q, want %q", got, home)
	}
	if err := fresh.Remove(ctx, "notes-1"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(home, ".baba")); !os.IsNotExist(err) {
		t.Fatalf("the last baba left something behind: %v", err)
	}
}

func TestRemoveKeepsTheHomesOwnFiles(t *testing.T) {
	ctx, home := context.Background(), t.TempDir()
	store := NewFileBabaStore(func() []string { return []string{home} })
	putFile(t, filepath.Join(home, ".baba", "notes.txt"), "mine")
	for _, id := range []string{"a", "b"} {
		if err := store.Save(ctx, savedIn(home, id, 1)); err != nil {
			t.Fatal(err)
		}
	}
	for _, id := range []string{"a", "b"} {
		if err := store.Remove(ctx, id); err != nil {
			t.Fatal(err)
		}
	}
	if readFile(t, filepath.Join(home, ".baba", "notes.txt")) != "mine" {
		t.Fatal("a file that is not the voss's was touched")
	}
}

func TestMovedHomeTakesItsBabasAlong(t *testing.T) {
	ctx, root := context.Background(), t.TempDir()
	before, after := filepath.Join(root, "before"), filepath.Join(root, "after")
	if err := os.Mkdir(before, 0o755); err != nil {
		t.Fatal(err)
	}
	store := NewFileBabaStore(func() []string { return []string{before, after} })
	if err := store.Save(ctx, savedIn(before, "notes-1", 2)); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(before, after); err != nil {
		t.Fatal(err)
	}
	got, err := store.Load(ctx, "notes-1")
	if err != nil || got == nil || got.HomeDir != after || got.Gen != 2 {
		t.Fatalf("after the move = (%+v, %v)", got, err)
	}
	if err := store.Save(ctx, savedIn(before, "notes-1", 3)); !errors.Is(err, contracts.ErrHomeGone) {
		t.Fatalf("saving into the old place = %v, want ErrHomeGone", err)
	}
	if _, err := os.Stat(before); !os.IsNotExist(err) {
		t.Fatal("the old home was made again")
	}
}

func TestCopiedBabaGetsAnIDOfItsOwn(t *testing.T) {
	ctx, home, copyHome := context.Background(), t.TempDir(), t.TempDir()
	homes := func() []string { return []string{copyHome, home} } // the copy is found first
	store := NewFileBabaStore(homes)
	original := savedIn(home, "notes-1", 3)
	if err := store.Save(ctx, original); err != nil {
		t.Fatal(err)
	}
	if err := store.SetClaim(home, "notes-1", &contracts.RuntimeClaim{PID: 1, Port: 1}); err != nil {
		t.Fatal(err)
	}
	if err := os.CopyFS(filepath.Join(copyHome, ".baba"), os.DirFS(filepath.Join(home, ".baba"))); err != nil {
		t.Fatal(err)
	}

	for _, round := range []string{"after the copy", "after a restart"} {
		store = NewFileBabaStore(homes)
		list, err := store.List(ctx)
		if err != nil || len(list) != 2 {
			t.Fatalf("%s: %d babas, %v", round, len(list), err)
		}
		for _, baba := range list {
			switch {
			case baba.HomeDir == home && baba.BabaID == "notes-1" && baba.Claim != nil:
			case baba.HomeDir == copyHome && baba.BabaID != "notes-1" && baba.Claim == nil && reflect.DeepEqual(baba.Save.State, original.State):
				if got, err := store.Load(ctx, baba.BabaID); err != nil || got.HomeDir != copyHome {
					t.Fatalf("%s: the copy loads as (%+v, %v)", round, got, err)
				}
			default:
				t.Fatalf("%s: unexpected baba %+v", round, baba)
			}
		}
	}
	if entries, err := os.ReadDir(babasDir(copyHome)); err != nil || len(entries) != 2 { // the copy and .gitignore
		t.Fatalf("the copied home holds %v, %v", entries, err)
	}
}

func TestHomeListedUnderTwoPathsHoldsNoCopies(t *testing.T) {
	ctx, home, link := context.Background(), t.TempDir(), filepath.Join(t.TempDir(), "link")
	if err := os.Symlink(home, link); err != nil {
		t.Fatal(err)
	}
	store := NewFileBabaStore(func() []string { return []string{link, home} })
	if err := store.Save(ctx, savedIn(home, "notes-1", 3)); err != nil {
		t.Fatal(err)
	}
	if list, err := store.List(ctx); err != nil || len(list) != 1 || list[0].BabaID != "notes-1" {
		t.Fatalf("listed %+v, %v", list, err)
	}
}

func TestCleanupDoesNotFollowAMovedHome(t *testing.T) {
	ctx, root := context.Background(), t.TempDir()
	before, after := filepath.Join(root, "before"), filepath.Join(root, "after")
	if err := os.Mkdir(before, 0o755); err != nil {
		t.Fatal(err)
	}
	store := NewFileBabaStore(func() []string { return []string{before, after} })
	if err := store.Save(ctx, savedIn(before, "notes-1", 2)); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(before, after); err != nil {
		t.Fatal(err)
	}
	if _, err := store.RemoveUnchanged(ctx, before, "notes-1"); err != nil {
		t.Fatal(err)
	}
	if got, err := store.Load(ctx, "notes-1"); err != nil || got == nil {
		t.Fatalf("the moved baba = (%+v, %v)", got, err)
	}
	if removed, err := store.RemoveUnchanged(ctx, after, "notes-1"); removed || err != nil {
		t.Fatalf("a changed baba was removed (%v)", err)
	}
}

func TestUnreadableStateIsAnErrorAndHidesNothingElse(t *testing.T) {
	ctx, home := context.Background(), t.TempDir()
	store := NewFileBabaStore(func() []string { return []string{home} })
	if err := store.Save(ctx, savedIn(home, "good", 1)); err != nil {
		t.Fatal(err)
	}
	putFile(t, filepath.Join(BabaDir(home, "bad"), "state.json"), "{not-json")
	putFile(t, filepath.Join(BabaDir(home, "newer"), "state.json"), `{"schemaVersion":2,"gen":1}`)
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
	ctx, home := context.Background(), t.TempDir()
	store := NewFileBabaStore(func() []string { return []string{home} })
	if kept, err := store.Snapshots(ctx, "notes-1"); kept != nil || err != nil {
		t.Fatalf("snapshots of no baba = (%v, %v)", kept, err)
	}
	for gen := 1; gen <= contracts.KeptSnapshots+2; gen++ { // past 9, where names no longer sort like numbers
		one := contracts.Snapshot{Reason: contracts.SnapshotBeforeReset, TakenAt: "2026-12-17T20:00:00.000Z", SavedBaba: savedIn(home, "notes-1", gen)}
		if err := store.SaveSnapshot(ctx, one); err != nil {
			t.Fatal(err)
		}
	}
	kept, err := store.Snapshots(ctx, "notes-1")
	if err != nil || len(kept) != contracts.KeptSnapshots {
		t.Fatalf("kept %d, %v", len(kept), err)
	}
	for i, one := range kept {
		if one.Gen != contracts.KeptSnapshots+2-i || one.Reason != contracts.SnapshotBeforeReset || !reflect.DeepEqual(one.State, savedIn(home, "notes-1", 1).State) {
			t.Fatalf("snapshot %d is %+v", i, one)
		}
	}
	if removed, err := store.RemoveUnchanged(ctx, home, "notes-1"); removed || err != nil {
		t.Fatalf("a baba with snapshots was removed (%v)", err)
	}
	if list, err := store.List(ctx); err != nil || len(list) != 1 || !list[0].CanUndo {
		t.Fatalf("listed %+v, %v", list, err)
	}
}
