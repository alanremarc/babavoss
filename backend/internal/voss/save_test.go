// Tests that a baba's folder moves with its home.
package voss

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestBabaMovesWithItsHome(t *testing.T) {
	b := newCounterBench(t)
	root, dataDir := t.TempDir(), t.TempDir()
	before, after := filepath.Join(root, "before"), filepath.Join(root, "after")
	if err := os.CopyFS(before, os.DirFS(b.home)); err != nil {
		t.Fatal(err)
	}
	b.home = before
	v, _ := b.start(dataDir)
	id := b.open(v, "")
	b.act(v, id, "inc", 0)
	b.close(v, id)
	if err := os.Rename(before, after); err != nil {
		t.Fatal(err)
	}

	if _, err := v.addHome(context.Background(), contracts.ApiAddHomeRequest{Path: after}); err != nil {
		t.Fatal(err)
	}
	if row := b.row(v, id); row == nil || row.HomeDir != after {
		t.Fatalf("listed as %+v", row)
	}
	b.expect(v, id, "v1", 1, 1)
	b.act(v, id, "inc", 1)
	if _, err := os.Stat(before); !os.IsNotExist(err) {
		t.Fatal("the old home came back")
	}
	if row := b.row(v, id); row.HomeDir != after || row.Gen != 2 {
		t.Fatalf("after a change in the new place: %+v", row)
	}
}
