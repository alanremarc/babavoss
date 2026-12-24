// Tests of bundles in temporary directories, whose programs are described by real VMs.
package skilldist

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/quickjs"
	"github.com/alanremarc/babavoss/host/internal/domain"
)

func put(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

// build writes a program whose description says where it lies.
func build(t *testing.T, dist, name, says string) {
	t.Helper()
	put(t, filepath.Join(dist, "program.js"), fmt.Sprintf(`window.__babavossProgram = {
		schemas: ["x/1"], about: { name: %q, description: %q, source: "github:o/r" },
		boot() {}, view: () => ({}), act: () => ({ ok: true }), dump: () => null,
	}`, name, says))
}

type places struct{ dist, work, home string }

func newPlaces(t *testing.T) places {
	base := t.TempDir()
	return places{filepath.Join(base, "dist"), filepath.Join(base, "work"), filepath.Join(base, "home")}
}

func find(t *testing.T, r *Registry, workdir, skill string) *domain.SkillBundle {
	t.Helper()
	bundle, err := r.Find(context.Background(), workdir, skill)
	if err != nil {
		t.Fatalf("find %s: %v", skill, err)
	}
	return bundle
}

func TestTheFirstPlaceWinsAName(t *testing.T) {
	at := newPlaces(t)
	order := []string{
		filepath.Join(at.dist, "canvas"),
		filepath.Join(at.work, "skills/canvas/dist"), filepath.Join(at.work, "examples/canvas/dist"),
		filepath.Join(at.work, ".agents/skills/canvas/dist"), filepath.Join(at.work, ".claude/skills/canvas/dist"),
		filepath.Join(at.home, ".agents/skills/canvas/dist"), filepath.Join(at.home, ".claude/skills/canvas/dist"),
	}
	for i, dist := range order {
		build(t, dist, "canvas", fmt.Sprint("place ", i))
	}
	r := New(at.dist, at.home, quickjs.DescribeCode)
	for i, dist := range order {
		bundle := find(t, r, at.work, "canvas")
		if bundle.DistDir != dist || bundle.About.Description != fmt.Sprint("place ", i) || bundle.Broken != "" {
			t.Fatalf("place %d: found %+v", i, bundle)
		}
		all, err := r.Discover(context.Background(), at.work)
		if err != nil || len(all) != 1 || all[0].DistDir != dist {
			t.Fatalf("place %d: discovered %+v, %v", i, all, err)
		}
		if i == 1 { // without a workdir only the person's own skills are left
			if own := find(t, r, "", "canvas"); own.DistDir != order[5] {
				t.Fatalf("without a workdir: %+v", own)
			}
		}
		if err := os.RemoveAll(dist); err != nil {
			t.Fatal(err)
		}
	}
	build(t, filepath.Join(at.dist, "canvas"), "canvas", "x")
	for _, skill := range []string{"none", "", "../dist/canvas", "Canvas", "."} {
		if bundle, err := r.Find(context.Background(), at.work, skill); !errors.Is(err, domain.ErrNotFound) || bundle != nil {
			t.Errorf("find %q = %+v, %v", skill, bundle, err)
		}
	}
	if all, err := New(filepath.Join(at.dist, "none"), "", quickjs.DescribeCode).Discover(context.Background(), ""); all == nil || len(all) != 0 || err != nil {
		t.Errorf("discover nothing = %v, %v", all, err)
	}
}

func TestWhatABundleHolds(t *testing.T) {
	at := newPlaces(t)
	full, fallback := filepath.Join(at.dist, "full"), filepath.Join(at.work, "skills/fallback")
	build(t, full, "full", "All of it")
	put(t, filepath.Join(full, "screen/index.html"), "<html>")
	put(t, filepath.Join(full, "avatar.svg"), "<svg>full</svg>")
	put(t, filepath.Join(at.dist, "avatar.svg"), "<svg>of nobody</svg>")
	build(t, filepath.Join(fallback, "dist"), "fallback", "In its source")
	put(t, filepath.Join(fallback, "avatar.svg"), "<svg>source</svg>")
	put(t, filepath.Join(fallback, "dist/screen/app.js"), "no page")

	r := New(at.dist, at.home, quickjs.DescribeCode)
	code, _ := os.ReadFile(filepath.Join(full, "program.js"))
	got := find(t, r, at.work, "full")
	if got.Name != "full" || got.Source != "github:o/r" || !slices.Equal(got.Schemas, []string{"x/1"}) || got.Hash != domain.HashProgram(code) ||
		got.Code != string(code) || got.ProgramPath != filepath.Join(full, "program.js") || !got.HasScreen || got.ScreenDir != filepath.Join(full, "screen") ||
		got.AvatarPath != filepath.Join(full, "avatar.svg") || got.AvatarSVG != "<svg>full</svg>" {
		t.Errorf("full = %+v", got)
	}
	got = find(t, r, at.work, "fallback")
	if got.HasScreen || got.ScreenDir != "" || got.AvatarSVG != "<svg>source</svg>" || got.AvatarPath != filepath.Join(fallback, "avatar.svg") {
		t.Errorf("fallback = %+v", got)
	}
	put(t, filepath.Join(fallback, "dist/avatar.svg"), "<svg>built</svg>")
	if got = find(t, r, at.work, "fallback"); got.AvatarSVG != "<svg>built</svg>" {
		t.Errorf("a built avatar = %+v", got)
	}
}

func TestABrokenBundleIsListedWithItsReason(t *testing.T) {
	at := newPlaces(t)
	build(t, filepath.Join(at.dist, "good"), "good", "Works")
	build(t, filepath.Join(at.dist, "renamed"), "other", "Lies about its name")
	put(t, filepath.Join(at.dist, "throws/program.js"), `throw new Error("no luck")`)
	put(t, filepath.Join(at.dist, "bare/program.js"), `window.__babavossProgram = {}`)
	put(t, filepath.Join(at.dist, "loads/program.js"), `window.__babavossHost.exec({ command: "ls" })`)
	put(t, filepath.Join(at.dist, "empty/program.js"), "")
	put(t, filepath.Join(at.dist, "unbuilt/SKILL.md"), "")
	put(t, filepath.Join(at.dist, ".hidden/program.js"), "")
	// A broken bundle still wins its name.
	build(t, filepath.Join(at.work, "skills/throws/dist"), "throws", "Works")

	r := New(at.dist, "", quickjs.DescribeCode)
	asked := 0
	describe := r.describe
	r.describe = func(ctx context.Context, name, code string) (domain.ProgramDescription, error) {
		asked++
		return describe(ctx, name, code)
	}
	want := map[string]string{
		"good": "", "renamed": `about.name is "other"`, "throws": "no luck", "bare": "schemas", "loads": "failed to load", "empty": "is empty",
	}
	for range 2 {
		all, err := r.Discover(context.Background(), at.work)
		if err != nil || len(all) != len(want) {
			t.Fatalf("discover = %+v, %v", all, err)
		}
		for _, bundle := range all {
			reason, known := want[bundle.Name]
			if !known || (reason == "") != (bundle.Broken == "") || !strings.Contains(bundle.Broken, reason) || bundle.Schemas == nil {
				t.Errorf("%s: broken = %q, want %q", bundle.Name, bundle.Broken, reason)
			}
		}
	}
	if asked != len(want) {
		t.Errorf("programs were described %d times, want once each", asked)
	}
	if got := find(t, r, at.work, "throws"); !strings.Contains(got.Broken, "no luck") || got.DistDir != filepath.Join(at.dist, "throws") {
		t.Errorf("found %+v", got)
	}

	// A machine that was too busy says nothing about the program.
	busy := true
	r.describe = func(ctx context.Context, name, code string) (domain.ProgramDescription, error) {
		if busy {
			return domain.ProgramDescription{}, domain.NewError(domain.E_TIMEOUT, "too slow")
		}
		return describe(ctx, name, code)
	}
	build(t, filepath.Join(at.dist, "slow"), "slow", "Works")
	if got := find(t, r, "", "slow"); got.Broken != "too slow" {
		t.Errorf("slow = %q", got.Broken)
	}
	busy = false
	if got := find(t, r, "", "slow"); got.Broken != "" {
		t.Errorf("slow, asked again = %q", got.Broken)
	}

	ended, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := r.Discover(ended, ""); !errors.Is(err, context.Canceled) {
		t.Errorf("discover for a caller that left: %v", err)
	}
}

func TestWatch(t *testing.T) {
	at := newPlaces(t)
	canvas, notes := filepath.Join(at.dist, "canvas"), filepath.Join(at.work, "skills/notes")
	own := filepath.Join(at.home, ".claude/skills/own")
	build(t, filepath.Join(own, "dist"), "own", "1")
	build(t, filepath.Join(notes, "dist"), "notes", "1")

	r := New(at.dist, at.home, quickjs.DescribeCode)
	changes := make(chan string, 100)
	closer, err := r.Watch(func(skill string) { changes <- skill })
	if err != nil {
		t.Fatal(err)
	}
	defer closer.Close()

	// after makes a change, and waits until the watcher tells of its skill and of no other. On a slow machine the change
	// before it may be told twice.
	before := ""
	after := func(skill, what string, change func()) {
		t.Helper()
		change()
		for limit, got := time.After(10*time.Second), ""; got != skill; {
			select {
			case got = <-changes:
				if got != skill && got != before {
					t.Fatalf("%s: told of %q, want %q", what, got, skill)
				}
			case <-limit:
				t.Fatalf("%s: nothing was told", what)
			}
		}
		before = skill
	}
	remove := func(path string) func() {
		return func() {
			if err := os.RemoveAll(path); err != nil {
				t.Fatal(err)
			}
		}
	}
	after("canvas", "a first build", func() { build(t, canvas, "canvas", "1") })
	after("canvas", "a rebuild", func() { build(t, canvas, "canvas", "two") })
	after("canvas", "a screen", func() { put(t, filepath.Join(canvas, "screen/assets/app.js"), "1") })
	after("canvas", "a file deep in the screen", func() { put(t, filepath.Join(canvas, "screen/assets/app.js"), "two") })
	after("canvas", "an avatar", func() { put(t, filepath.Join(canvas, "avatar.svg"), "<svg/>") })
	after("own", "the person's own skill", func() { build(t, filepath.Join(own, "dist"), "own", "two") })
	after("canvas", "a removed dist", remove(canvas))

	// The skills of a workdir count once somebody asked about it. To find them is no change.
	find(t, r, at.work, "notes")
	put(t, filepath.Join(notes, "SKILL.md"), "not part of the dist")
	after("notes", "a workdir skill", func() { build(t, filepath.Join(notes, "dist"), "notes", "two") })
	after("notes", "an avatar in the source", func() { put(t, filepath.Join(notes, "avatar.svg"), "<svg/>") })
	after("notes", "a dist taken away", remove(filepath.Join(notes, "dist")))
	after("notes", "a dist made anew", func() { build(t, filepath.Join(notes, "dist"), "notes", "3") })
	after("fresh", "a new skill in the workdir", func() { build(t, filepath.Join(at.work, "skills/fresh/dist"), "fresh", "1") })

	if err := errors.Join(closer.Close(), closer.Close()); err != nil {
		t.Fatal(err)
	}
	if len(r.watchers) != 0 {
		t.Error("a closed watcher is still kept")
	}
}

// A change that a new workdir happens to come between is still told.
func TestANewWorkdirHidesNoChange(t *testing.T) {
	at := newPlaces(t)
	canvas := filepath.Join(at.dist, "canvas")
	build(t, canvas, "canvas", "1")
	r := New(at.dist, "", quickjs.DescribeCode)
	changes := make(chan string, 10)
	closer, err := r.Watch(func(skill string) { changes <- skill })
	if err != nil {
		t.Fatal(err)
	}
	defer closer.Close()
	build(t, canvas, "canvas", "two")
	if err := os.MkdirAll(at.work, 0o755); err != nil {
		t.Fatal(err)
	}
	r.follow(at.work)
	select {
	case skill := <-changes:
		if skill != "canvas" {
			t.Fatalf("told of %q", skill)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("nothing was told")
	}
}

func TestWorkdirsThatAreGoneAreForgotten(t *testing.T) {
	at := newPlaces(t)
	r := New(at.dist, "", quickjs.DescribeCode)
	followed := func() []string {
		r.mu.Lock()
		defer r.mu.Unlock()
		return slices.Clone(r.workdirs)
	}
	remove := func(dir string) {
		t.Helper()
		if err := os.RemoveAll(dir); err != nil {
			t.Fatal(err)
		}
	}

	r.follow(at.work)
	if got := followed(); len(got) != 0 {
		t.Fatalf("a workdir that does not exist is followed: %q", got)
	}
	// Without a watcher, the next workdir makes the registry forget.
	first, second := filepath.Join(at.work, "first"), filepath.Join(at.work, "second")
	build(t, filepath.Join(first, "skills/notes/dist"), "notes", "1")
	build(t, filepath.Join(second, "skills/board/dist"), "board", "1")
	r.follow(first)
	remove(first)
	r.follow(second)
	if got := followed(); !slices.Equal(got, []string{second}) {
		t.Fatalf("followed = %q", got)
	}

	// With one, a look does, and still tells of the skills that went.
	changes := make(chan string, 10)
	closer, err := r.Watch(func(skill string) { changes <- skill })
	if err != nil {
		t.Fatal(err)
	}
	defer closer.Close()
	remove(second)
	select {
	case skill := <-changes:
		if skill != "board" {
			t.Fatalf("told of %q", skill)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("nothing was told")
	}
	for limit := time.Now().Add(10 * time.Second); len(followed()) != 0; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(limit) {
			t.Fatalf("followed = %q", followed())
		}
	}
}
