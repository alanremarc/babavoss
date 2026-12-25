// Tests for the settings and run info files.
package fsconfig

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

var ctx = context.Background()

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func write(t *testing.T, path, content string) {
	t.Helper()
	must(t, os.MkdirAll(filepath.Dir(path), 0o700))
	must(t, os.WriteFile(path, []byte(content), 0o644))
}

// wantOnly checks that a directory holds one file, with no temporary ones left.
func wantOnly(t *testing.T, path string) {
	t.Helper()
	entries, err := os.ReadDir(filepath.Dir(path))
	must(t, err)
	if len(entries) != 1 || entries[0].Name() != filepath.Base(path) {
		t.Errorf("got %v", entries)
	}
}

func TestSettings(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config", "settings.json")
	store := New(dir)
	if got, err := store.LoadSettings(ctx); err != nil || got != domain.DefaultSettings() {
		t.Fatalf("without a file: %+v, %v", got, err)
	}
	if _, err := os.Stat(filepath.Dir(path)); !errors.Is(err, os.ErrNotExist) {
		t.Error("a load must write nothing")
	}

	dark, off, bad := domain.AppearanceDark, false, domain.AppearanceMode("sepia")
	if got, err := store.PatchSettings(ctx, domain.SettingsPatch{Appearance: &dark}); err != nil || got != (domain.Settings{Appearance: dark, ShowStrip: true}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	want := domain.Settings{Appearance: dark}
	if got, err := store.PatchSettings(ctx, domain.SettingsPatch{ShowStrip: &off}); err != nil || got != want {
		t.Fatalf("got %+v, %v", got, err)
	}
	if got, err := store.PatchSettings(ctx, domain.SettingsPatch{Appearance: &bad}); !errors.Is(err, &domain.Error{Code: domain.E_INVALID}) || got != want {
		t.Fatalf("got %+v, %v", got, err)
	}
	if got, err := New(dir).LoadSettings(ctx); err != nil || got != want {
		t.Fatalf("after reopening: %+v, %v", got, err)
	}
	wantOnly(t, path)
}

func TestSettingsWrittenByHand(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "config", "settings.json")
	write(t, path, `{"showStrip": false}`)
	if got, err := New(dir).LoadSettings(ctx); err != nil || got != (domain.Settings{Appearance: domain.AppearanceSystem}) {
		t.Errorf("got %+v, %v", got, err)
	}
	off := false
	for _, broken := range []string{`{`, `{"appearance":"sepia"}`} {
		write(t, path, broken)
		if _, err := New(dir).LoadSettings(ctx); err == nil {
			t.Errorf("%s was read", broken)
		}
		if _, err := New(dir).PatchSettings(ctx, domain.SettingsPatch{ShowStrip: &off}); err == nil {
			t.Errorf("%s was patched", broken)
		}
		if kept, err := os.ReadFile(path); err != nil || string(kept) != broken {
			t.Errorf("the file became %s, %v", kept, err)
		}
	}
}

func TestRunInfo(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "run", "babavoss.json")
	store := New(dir)
	must(t, store.ClearRunInfo(ctx))
	if got, err := store.LoadRunInfo(ctx); got != nil || err != nil {
		t.Fatalf("got %+v, %v", got, err)
	}

	write(t, path, `{}`) // readable by all, until it is replaced
	want := ports.RunInfo{PID: 12, Port: 4567, Token: "secret", Version: "1.0.0", StartedAt: time.Date(2026, 1, 2, 3, 4, 5, 6, time.UTC)}
	must(t, store.SaveRunInfo(ctx, want))
	if got, err := store.LoadRunInfo(ctx); err != nil || *got != want {
		t.Fatalf("got %+v, %v", got, err)
	}
	info, err := os.Stat(path)
	must(t, err)
	if info.Mode().Perm() != 0o600 {
		t.Errorf("the file has mode %o", info.Mode().Perm())
	}
	wantOnly(t, path)

	must(t, store.ClearRunInfo(ctx))
	must(t, store.ClearRunInfo(ctx))
	if got, err := store.LoadRunInfo(ctx); got != nil || err != nil {
		t.Fatalf("got %+v, %v", got, err)
	}
	write(t, path, `not json`)
	if got, err := store.LoadRunInfo(ctx); got != nil || err == nil {
		t.Errorf("got %+v, %v", got, err)
	}
}

// A failed write leaves no temporary file.
func TestFailedWrite(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "run", "babavoss.json")
	must(t, os.MkdirAll(filepath.Join(path, "in-the-way"), 0o700))
	if err := New(dir).SaveRunInfo(ctx, ports.RunInfo{}); err == nil {
		t.Error("a directory was replaced")
	}
	wantOnly(t, path)
}

// Patches of different fields must not undo each other, and a reader never sees half a file.
func TestConcurrentPatches(t *testing.T) {
	dir := t.TempDir()
	store := New(dir)
	dark, off := domain.AppearanceDark, false
	var group sync.WaitGroup
	for range 10 {
		for _, patch := range []domain.SettingsPatch{{Appearance: &dark}, {ShowStrip: &off}} {
			group.Go(func() {
				if _, err := store.PatchSettings(ctx, patch); err != nil {
					t.Error(err)
				}
				data, err := os.ReadFile(store.settingsPath)
				if err != nil || !json.Valid(data) {
					t.Errorf("read %q, %v", data, err)
				}
			})
		}
	}
	group.Wait()
	if got, err := store.LoadSettings(ctx); err != nil || got != (domain.Settings{Appearance: dark}) {
		t.Errorf("got %+v, %v", got, err)
	}
}
