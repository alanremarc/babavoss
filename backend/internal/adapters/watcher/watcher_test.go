package watcher

import (
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func waitForSignal(t *testing.T, ch <-chan string, timeout time.Duration, label string) string {
	t.Helper()
	select {
	case got := <-ch:
		return got
	case <-time.After(timeout):
		t.Fatalf("timed out waiting for %s", label)
		return ""
	}
}

func assertNoSignal(t *testing.T, ch <-chan string, window time.Duration, label string) {
	t.Helper()
	select {
	case got := <-ch:
		t.Fatalf("unexpected %s signal for skill %q", label, got)
	case <-time.After(window):
	}
}

func TestSkillWatcherDistDebounceAndPromptware(t *testing.T) {
	root := t.TempDir()
	skillDir := filepath.Join(root, "notes")
	distDir := filepath.Join(skillDir, "dist")
	refsDir := filepath.Join(skillDir, "references")
	for _, dir := range []string{skillDir, distDir, refsDir} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	distCh := make(chan string, 16)
	promptCh := make(chan string, 16)

	w, err := NewSkillWatcher(
		func(skillName string) { distCh <- skillName },
		func(skillName string) { promptCh <- skillName },
	)
	if err != nil {
		t.Fatalf("NewSkillWatcher failed: %v", err)
	}
	defer func() {
		if closeErr := w.Close(); closeErr != nil {
			t.Errorf("Close failed: %v", closeErr)
		}
	}()

	if err := w.WatchSkill("notes", skillDir, distDir); err != nil {
		t.Fatalf("WatchSkill failed: %v", err)
	}

	// 1. Rapid writes across dist/ artifacts should debounce (~150ms) into a single onDistChange call.
	for _, name := range []string{"blueprint.js", "ui.js", "styles.css", "index.html"} {
		if err := os.WriteFile(filepath.Join(distDir, name), []byte("v1-"+name), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	gotDist := waitForSignal(t, distCh, 2*time.Second, "dist change")
	if gotDist != "notes" {
		t.Fatalf("expected skill notes, got %q", gotDist)
	}
	assertNoSignal(t, distCh, 250*time.Millisecond, "extra debounced dist")
	assertNoSignal(t, promptCh, 50*time.Millisecond, "unexpected promptware on dist edit")

	// 2. Editing SKILL.md triggers onPromptwareChange (not onDistChange).
	if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte("# Notes\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := waitForSignal(t, promptCh, 2*time.Second, "SKILL.md promptware"); got != "notes" {
		t.Fatalf("expected notes, got %q", got)
	}
	assertNoSignal(t, distCh, 200*time.Millisecond, "unexpected dist on SKILL.md edit")

	// 3. Editing blueprint.json triggers onPromptwareChange.
	if err := os.WriteFile(filepath.Join(skillDir, "blueprint.json"), []byte(`{"name":"notes"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := waitForSignal(t, promptCh, 2*time.Second, "blueprint.json promptware"); got != "notes" {
		t.Fatalf("expected notes, got %q", got)
	}

	// 4. Editing references/*.md triggers onPromptwareChange; non-.md in references/ is ignored.
	if err := os.WriteFile(filepath.Join(refsDir, "ignored.txt"), []byte("nope"), 0o600); err != nil {
		t.Fatal(err)
	}
	assertNoSignal(t, promptCh, 120*time.Millisecond, "non-md in references")

	if err := os.WriteFile(filepath.Join(refsDir, "guide.md"), []byte("# Guide\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := waitForSignal(t, promptCh, 2*time.Second, "references/*.md promptware"); got != "notes" {
		t.Fatalf("expected notes, got %q", got)
	}

	// 5. Unconventional files inside skillDir (e.g. blueprint.ts, temp files) are ignored.
	if err := os.WriteFile(filepath.Join(skillDir, "blueprint.ts"), []byte("export {}"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(distDir, "blueprint.js.tmp.123"), []byte("tmp"), 0o600); err != nil {
		t.Fatal(err)
	}
	assertNoSignal(t, distCh, 250*time.Millisecond, "ignored files dist")
	assertNoSignal(t, promptCh, 100*time.Millisecond, "ignored files promptware")
}

func TestSkillWatcherDynamicDistAndReferencesCreation(t *testing.T) {
	root := t.TempDir()
	skillDir := filepath.Join(root, "fresh")
	distDir := filepath.Join(skillDir, "dist")
	refsDir := filepath.Join(skillDir, "references")
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatal(err)
	}

	distCh := make(chan string, 16)
	promptCh := make(chan string, 16)

	w, err := NewSkillWatcherWithDebounce(
		func(skillName string) { distCh <- skillName },
		func(skillName string) { promptCh <- skillName },
		60*time.Millisecond,
	)
	if err != nil {
		t.Fatal(err)
	}
	defer w.Close()

	// Watch before dist/ or references/ exist.
	if err := w.WatchSkill("fresh", skillDir, distDir); err != nil {
		t.Fatalf("WatchSkill failed: %v", err)
	}

	// Create dist/ dynamically and write blueprint.js.
	if err := os.MkdirAll(distDir, 0o755); err != nil {
		t.Fatal(err)
	}
	// Small pause isn't needed if we write a file after creation; Wait until watcher attaches or write triggers either initial scan or event.
	if err := os.WriteFile(filepath.Join(distDir, "blueprint.js"), []byte("console.log(1)"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := waitForSignal(t, distCh, 2*time.Second, "dynamic dist create"); got != "fresh" {
		t.Fatalf("expected fresh, got %q", got)
	}

	// Remove dist/ completely and recreate it (simulating rm -rf dist && build).
	if err := os.RemoveAll(distDir); err != nil {
		t.Fatal(err)
	}
	// Wait briefly for remove event to drain, then recreate.
	assertNoSignal(t, distCh, 120*time.Millisecond, "drain after remove dist")

	if err := os.MkdirAll(distDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(distDir, "blueprint.js"), []byte("console.log(2)"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := waitForSignal(t, distCh, 2*time.Second, "recreated dist build"); got != "fresh" {
		t.Fatalf("expected fresh after dist rebuild, got %q", got)
	}

	// Create references/ dynamically and write a markdown file.
	if err := os.MkdirAll(refsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(refsDir, "api.md"), []byte("# API"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := waitForSignal(t, promptCh, 2*time.Second, "dynamic references create"); got != "fresh" {
		t.Fatalf("expected fresh, got %q", got)
	}
}

func TestSkillWatcherUnwatchSyncAndConcurrentClose(t *testing.T) {
	root := t.TempDir()
	skillA := filepath.Join(root, "alpha")
	skillB := filepath.Join(root, "beta")
	for _, d := range []string{filepath.Join(skillA, "dist"), filepath.Join(skillB, "dist")} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}

	var mu sync.Mutex
	var events []string
	distCh := make(chan string, 16)

	w, err := NewSkillWatcherWithDebounce(
		func(name string) {
			mu.Lock()
			events = append(events, name)
			mu.Unlock()
			select {
			case distCh <- name:
			default:
			}
		},
		nil,
		80*time.Millisecond,
	)
	if err != nil {
		t.Fatal(err)
	}

	// SyncSkills adds alpha and beta.
	err = w.SyncSkills([]contracts.DiscoveredSkill{
		{Name: "alpha", Dir: skillA, DistDir: filepath.Join(skillA, "dist")},
		{Name: "beta", Dir: skillB, DistDir: filepath.Join(skillB, "dist")},
	})
	if err != nil {
		t.Fatalf("SyncSkills failed: %v", err)
	}
	if got := w.WatchedSkills(); !slices.Equal(got, []string{"alpha", "beta"}) {
		t.Fatalf("unexpected WatchedSkills: %v", got)
	}

	// SyncSkills removes alpha, keeps beta.
	err = w.SyncSkills([]contracts.DiscoveredSkill{
		{Name: "beta", Dir: skillB, DistDir: filepath.Join(skillB, "dist")},
	})
	if err != nil {
		t.Fatalf("SyncSkills shrink failed: %v", err)
	}
	if got := w.WatchedSkills(); !slices.Equal(got, []string{"beta"}) {
		t.Fatalf("unexpected WatchedSkills after shrink: %v", got)
	}

	// Writing to unwatched alpha must not trigger; beta must trigger.
	if err := os.WriteFile(filepath.Join(skillA, "dist", "blueprint.js"), []byte("a"), 0o600); err != nil {
		t.Fatal(err)
	}
	assertNoSignal(t, distCh, 160*time.Millisecond, "unwatched alpha")

	if err := os.WriteFile(filepath.Join(skillB, "dist", "blueprint.js"), []byte("b"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := waitForSignal(t, distCh, 2*time.Second, "beta dist"); got != "beta" {
		t.Fatalf("expected beta, got %q", got)
	}

	// Trigger a pending debounce timer, then call Close() concurrently from multiple goroutines under -race.
	if err := os.WriteFile(filepath.Join(skillB, "dist", "ui.js"), []byte("b2"), 0o600); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for range 4 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_ = w.Close()
		}()
	}
	wg.Wait()

	// Calling WatchSkill after Close returns ErrWatcherClosed.
	if err := w.WatchSkill("beta", skillB, filepath.Join(skillB, "dist")); err != ErrWatcherClosed {
		t.Fatalf("expected ErrWatcherClosed after Close, got %v", err)
	}
}
