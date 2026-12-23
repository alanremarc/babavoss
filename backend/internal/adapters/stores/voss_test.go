// Tests for the file by which a running voss is found.
package stores

import (
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestVossInfoLifecycle(t *testing.T) {
	paths := ResolveDataDir(t.TempDir())

	absent, err := NewFileVossStore(paths).Running()
	if err != nil || absent != nil {
		t.Fatalf("ReadVossInfo absent = (%+v, %v), want (nil, nil)", absent, err)
	}

	info := contracts.VossInfo{
		PID:       4242,
		Port:      7777,
		Version:   "0.5.0",
		Token:     "secret-token",
		StartedAt: "2026-12-17T20:00:00Z",
		DataDir:   paths.Root,
	}
	if err := NewFileVossStore(paths).SetRunning(info); err != nil {
		t.Fatalf("WriteVossInfo failed: %v", err)
	}

	got, err := NewFileVossStore(paths).Running()
	if err != nil || got == nil || *got != info {
		t.Fatalf("ReadVossInfo = (%+v, %v), want %+v", got, err, info)
	}

	if err := NewFileVossStore(paths).ClearRunning(); err != nil {
		t.Fatalf("RemoveVossInfo failed: %v", err)
	}
	if err := NewFileVossStore(paths).ClearRunning(); err != nil {
		t.Fatalf("RemoveVossInfo idempotent failed: %v", err)
	}
	after, err := NewFileVossStore(paths).Running()
	if err != nil || after != nil {
		t.Fatalf("ReadVossInfo after remove = (%+v, %v), want (nil, nil)", after, err)
	}
}
