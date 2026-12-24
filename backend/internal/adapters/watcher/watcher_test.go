// Tests for watching firmware files and what lies beside them.
package watcher

import (
	"os"
	"path/filepath"
	"slices"
	"sync"
	"testing"
	"time"
)

// bench is a watcher, and the firmware it told of.
type bench struct {
	*SkillWatcher
	t          *testing.T
	firmware   chan string
	promptware chan string
}

func newBench(t *testing.T) *bench {
	b := &bench{t: t, firmware: make(chan string, 16), promptware: make(chan string, 16)}
	w, err := newSkillWatcher(func(file string) { b.firmware <- file }, func(file string) { b.promptware <- file }, 60*time.Millisecond)
	if err != nil {
		t.Fatal(err)
	}
	b.SkillWatcher = w
	t.Cleanup(func() { _ = w.Close() })
	return b
}

func (b *bench) watch(file string) {
	b.t.Helper()
	if err := b.WatchSkill(file); err != nil {
		b.t.Fatal(err)
	}
}

func (b *bench) hears(from chan string, want, of string) {
	b.t.Helper()
	select {
	case got := <-from:
		if got != want {
			b.t.Fatalf("%s: told of %q, want %q", of, got, want)
		}
	case <-time.After(3 * time.Second):
		b.t.Fatalf("%s: told of nothing", of)
	}
}

// hearsNothing gives a signal that must not come the time that it would need.
func (b *bench) hearsNothing(of string) {
	b.t.Helper()
	select {
	case got := <-b.firmware:
		b.t.Fatalf("%s: told of the firmware %q", of, got)
	case got := <-b.promptware:
		b.t.Fatalf("%s: told of the promptware of %q", of, got)
	case <-time.After(200 * time.Millisecond):
	}
}

func put(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

func remove(t *testing.T, path string) {
	t.Helper()
	if err := os.RemoveAll(path); err != nil {
		t.Fatal(err)
	}
}

func TestEachFileCountsAsWhatItIs(t *testing.T) {
	b := newBench(t)
	dir := filepath.Join(t.TempDir(), "notes")
	file := filepath.Join(dir, "firmware.js")
	put(t, file, "1")
	put(t, filepath.Join(dir, "screen", "fonts", "a.woff2"), "1")
	put(t, filepath.Join(dir, "references", "guide.md"), "1")
	b.watch(file)

	for _, name := range []string{"firmware.js", "avatar.svg", "screen/ui.js", "screen/fonts/a.woff2"} {
		put(t, filepath.Join(dir, name), "2")
	}
	b.hears(b.firmware, file, "one build")
	b.hearsNothing("the end of that build")

	put(t, filepath.Join(dir, "SKILL.md"), "2")
	b.hears(b.promptware, file, "SKILL.md")
	put(t, filepath.Join(dir, "references", "guide.md"), "2")
	b.hears(b.promptware, file, "a reference")

	for _, name := range []string{"firmware.ts", "other.js", "firmware.js.tmp.12", "ui/index.tsx", "references/notes.txt", "screen/.baba-tmp-1"} {
		put(t, filepath.Join(dir, name), "2")
	}
	b.hearsNothing("files that do not count")
}

func TestWhatComesAndGoes(t *testing.T) {
	b := newBench(t)
	dir := filepath.Join(t.TempDir(), "skills", "fresh")
	file, screen := filepath.Join(dir, "firmware.js"), filepath.Join(dir, "screen")
	b.watch(file) // neither the file nor its folder is there yet
	put(t, file, "1")
	b.hears(b.firmware, file, "a new skill")
	b.hears(b.promptware, file, "a new skill")

	put(t, filepath.Join(screen, "index.html"), "1")
	b.hears(b.firmware, file, "a new screen")
	put(t, filepath.Join(screen, "index.html"), "2")
	b.hears(b.firmware, file, "a change in that screen")

	// A build puts a whole new folder in the place of the old one.
	put(t, filepath.Join(dir, ".build", "index.html"), "3")
	remove(t, screen)
	if err := os.Rename(filepath.Join(dir, ".build"), screen); err != nil {
		t.Fatal(err)
	}
	b.hears(b.firmware, file, "a replaced screen")
	put(t, filepath.Join(screen, "index.html"), "4")
	b.hears(b.firmware, file, "a change in the new screen")

	put(t, filepath.Join(dir, "next.js"), "2")
	if err := os.Rename(filepath.Join(dir, "next.js"), file); err != nil {
		t.Fatal(err)
	}
	b.hears(b.firmware, file, "a replaced firmware")

	remove(t, file)
	b.hears(b.firmware, file, "a deleted firmware")
	remove(t, dir)
	b.hears(b.firmware, file, "a deleted skill")
	put(t, file, "3")
	b.hears(b.firmware, file, "a skill that is back")
}

func TestLinksLeadToTheSameFolder(t *testing.T) {
	b := newBench(t)
	root := t.TempDir()
	direct := filepath.Join(root, "skills", "notes", "firmware.js")
	linked := filepath.Join(root, ".agents", "notes", "firmware.js")
	put(t, direct, "1")
	if err := os.MkdirAll(filepath.Join(root, ".agents"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Dir(direct), filepath.Dir(linked)); err != nil {
		t.Fatal(err)
	}
	alone := filepath.Join(root, "alone.js") // a link to the file itself
	if err := os.Symlink(direct, alone); err != nil {
		t.Fatal(err)
	}
	for _, file := range []string{direct, linked, alone} {
		b.watch(file)
		b.watch(file)
	}

	put(t, direct, "2")
	var told []string
	for range 3 {
		select {
		case file := <-b.firmware:
			told = append(told, file)
		case <-time.After(3 * time.Second):
			t.Fatalf("told only of %v", told)
		}
	}
	slices.Sort(told)
	want := []string{linked, alone, direct}
	slices.Sort(want)
	if !slices.Equal(told, want) {
		t.Fatalf("told of %v, want %v", told, want)
	}
}

func TestCloseEndsEveryWatch(t *testing.T) {
	b := newBench(t)
	file := filepath.Join(t.TempDir(), "firmware.js")
	put(t, file, "1")
	b.watch(file)
	if err := b.WatchSkill("firmware.js"); err != errNotAbsolute {
		t.Fatalf("a relative path = %v", err)
	}
	put(t, file, "2") // its signal may be on the way while the watcher closes
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() { _ = b.Close() })
	}
	wg.Wait()
	if err := b.WatchSkill(file); err != errWatcherClosed {
		t.Fatalf("watching after the end = %v", err)
	}
}
