// Tests for the firmware files the voss was given.
package stores

import (
	"path/filepath"
	"slices"
	"testing"
)

func TestGivenPathsAreKeptTheLastOneFirst(t *testing.T) {
	paths := ResolveDataDir(t.TempDir())
	store := NewFileGivenStore(paths)
	if given, err := store.Paths(); err != nil || len(given) != 0 {
		t.Fatalf("paths before any was given = %v, %v", given, err)
	}
	for _, file := range []string{"/x/one.js", "/x/two.js", "/x/one.js"} {
		if err := store.Give(file); err != nil {
			t.Fatal(err)
		}
	}
	reopened := NewFileGivenStore(paths)
	given, err := reopened.Paths()
	if err != nil || !slices.Equal(given, []string{"/x/one.js", "/x/two.js"}) {
		t.Fatalf("paths = %v, %v", given, err)
	}

	putFile(t, filepath.Join(paths.Root, "config", "given.json"), "{ broken")
	if err := reopened.Give("/x/four.js"); err == nil {
		t.Fatal("a file that cannot be read was written over")
	}
}
