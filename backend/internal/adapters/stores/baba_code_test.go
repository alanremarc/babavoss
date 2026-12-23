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
	skill := contracts.DiscoveredSkill{Name: "notes", DistDir: dist, BundleSha256: "sha-1", Manifest: contracts.BlueprintManifest{Name: "notes"}}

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
	if code == nil || code.BundleSha256 != "sha-1" || code.Manifest.Name != "notes" || readFile(t, filepath.Join(dir, "blueprint.js")) != "v1" {
		t.Fatalf("the baba's code changed with its skill's: %+v", code)
	}
	if readFile(t, filepath.Join(dir, "assets", "x.svg")) != "<svg/>" {
		t.Fatal("a file in a folder was not copied")
	}

	skill.BundleSha256 = "sha-2"
	take()
	if code, dir := store.Code(home, "notes-1"); code.BundleSha256 != "sha-2" || readFile(t, filepath.Join(dir, "blueprint.js")) != "v2" {
		t.Fatalf("new code was not taken: %+v", code)
	}

	// A swap cut short after its first step still leaves the baba with code.
	if err := os.Rename(dir, filepath.Join(filepath.Dir(dir), oldCodeDir)); err != nil {
		t.Fatal(err)
	}
	if code, _ := store.Code(home, "notes-1"); code == nil || code.BundleSha256 != "sha-2" {
		t.Fatalf("code after a cut swap: %+v", code)
	}
	if store.Find(ctx, "notes-1") != home {
		t.Fatal("a baba with code only is not found")
	}
}
