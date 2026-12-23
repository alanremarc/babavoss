// Tests for the copy of the code a baba runs.
package stores

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestOwnCodeIsACopyThatIsSwappedWhole(t *testing.T) {
	ctx, home, dist := context.Background(), t.TempDir(), t.TempDir()
	store := NewFileBabaStore(func() []string { return []string{home} })
	putFile(t, filepath.Join(dist, "blueprint.js"), "v1")
	putFile(t, filepath.Join(dist, "assets", "x.svg"), "<svg/>")
	skill := contracts.DiscoveredSkill{
		Name: "notes", File: filepath.Join(dist, "blueprint.js"), Code: "v1", Folder: dist, Version: "hash-1", About: contracts.About{Name: "notes"},
	}

	take := func() {
		t.Helper()
		if _, err := store.StageCode(home, "notes-1", skill); err != nil {
			t.Fatal(err)
		}
		if err := store.AdoptCode(home, "notes-1"); err != nil {
			t.Fatal(err)
		}
	}
	if code, _ := store.Code(home, "notes-1"); code != nil {
		t.Fatalf("code before any was taken: %+v", code)
	}
	take()
	// Build tools rewrite files in place.
	putFile(t, filepath.Join(dist, "blueprint.js"), "v2")
	code, dir := store.Code(home, "notes-1")
	if code == nil || code.Version != "hash-1" || code.About.Name != "notes" || code.Path != skill.File || readFile(t, filepath.Join(dir, "blueprint.js")) != "v1" {
		t.Fatalf("the baba's code changed with its skill's: %+v", code)
	}
	if readFile(t, filepath.Join(dir, "assets", "x.svg")) != "<svg/>" {
		t.Fatal("a file in a folder was not copied")
	}

	skill.Code, skill.Version = "v2", "hash-2"
	take()
	if code, dir := store.Code(home, "notes-1"); code.Version != "hash-2" || readFile(t, filepath.Join(dir, "blueprint.js")) != "v2" {
		t.Fatalf("new code was not taken: %+v", code)
	}

	// A swap cut short after its first step still leaves the baba with code.
	if err := os.Rename(dir, filepath.Join(filepath.Dir(dir), oldCodeDir)); err != nil {
		t.Fatal(err)
	}
	if code, _ := store.Code(home, "notes-1"); code == nil || code.Version != "hash-2" {
		t.Fatalf("code after a cut swap: %+v", code)
	}
	if store.Find(ctx, "notes-1") != home {
		t.Fatal("a baba with code only is not found")
	}
}

func TestOwnCodeOfOneFileThatMovesWithItsHome(t *testing.T) {
	parent := t.TempDir()
	home := filepath.Join(parent, "shop")
	file := filepath.Join(home, "firmware", "notes.js")
	putFile(t, file, "v1")
	putFile(t, filepath.Join(home, "firmware", "other.txt"), "not of it")
	store := NewFileBabaStore(func() []string { return nil })
	if _, err := store.StageCode(home, "notes-1", contracts.DiscoveredSkill{Name: "notes", File: file, Code: "v1", Version: "hash-1"}); err != nil {
		t.Fatal(err)
	}
	if err := store.AdoptCode(home, "notes-1"); err != nil {
		t.Fatal(err)
	}
	moved := filepath.Join(parent, "market")
	if err := os.Rename(home, moved); err != nil {
		t.Fatal(err)
	}
	code, dir := store.Code(moved, "notes-1")
	if code == nil || code.Path != filepath.Join(moved, "firmware", "notes.js") || readFile(t, filepath.Join(dir, "blueprint.js")) != "v1" {
		t.Fatalf("code after its home moved: %+v in %s", code, dir)
	}
	if _, err := os.Stat(filepath.Join(dir, "other.txt")); !os.IsNotExist(err) {
		t.Fatalf("a file that only lay in the same folder was copied: %v", err)
	}
}
