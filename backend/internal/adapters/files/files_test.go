// Tests for a write that a crash cannot break.
package files

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWriteAtomic(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "nested", "dir")
	target := filepath.Join(dir, "state.json")

	if err := WriteAtomic(target, []byte(`{"v":1}`+"\n")); err != nil {
		t.Fatalf("WriteAtomic first write failed: %v", err)
	}

	info, err := os.Stat(target)
	if err != nil {
		t.Fatalf("stat target failed: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("file mode = %o, want 0600", perm)
	}

	// Overwrite atomically
	if err := WriteAtomic(target, []byte(`{"v":2}`+"\n")); err != nil {
		t.Fatalf("WriteAtomic overwrite failed: %v", err)
	}
	raw, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("read target failed: %v", err)
	}
	if string(raw) != "{\"v\":2}\n" {
		t.Fatalf("content = %q, want %q", string(raw), "{\"v\":2}\n")
	}

	// Ensure no leftover .tmp.* sibling files
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("readdir failed: %v", err)
	}
	for _, e := range entries {
		if strings.Contains(e.Name(), "tmp") {
			t.Fatalf("unexpected leftover temp file %q", e.Name())
		}
	}
}
