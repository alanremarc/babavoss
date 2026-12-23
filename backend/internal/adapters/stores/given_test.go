// Tests for the firmware files a home was given.
package stores

import (
	"path/filepath"
	"slices"
	"testing"
)

func TestGivenPathsAreKeptPerHomeTheLastOneFirst(t *testing.T) {
	paths := ResolveDataDir(t.TempDir())
	store := NewFileGivenStore(paths)
	if given, err := store.Paths("/home/a"); err != nil || len(given) != 0 {
		t.Fatalf("paths before any was given = %v, %v", given, err)
	}
	for _, give := range [][2]string{{"/home/a", "/x/one.js"}, {"/home/a", "/x/two.js"}, {"/home/b", "/x/three.js"}, {"/home/a", "/x/one.js"}} {
		if err := store.Give(give[0], give[1]); err != nil {
			t.Fatal(err)
		}
	}
	reopened := NewFileGivenStore(paths)
	given, err := reopened.Paths("/home/a/")
	if err != nil || !slices.Equal(given, []string{"/x/one.js", "/x/two.js"}) {
		t.Fatalf("paths of a = %v, %v", given, err)
	}

	putFile(t, filepath.Join(paths.Root, "config", "given.json"), "{ broken")
	if err := reopened.Give("/home/a", "/x/four.js"); err == nil {
		t.Fatal("a file that cannot be read was written over")
	}
}
