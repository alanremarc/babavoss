// Tests for the firmware a home can use: which is found, in which order, what is known of it, and the digest of its folder.
package skills

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func putFile(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// writeFirmware puts a built skill at dir whose firmware says it is called name.
func writeFirmware(t *testing.T, dir, name string) string {
	t.Helper()
	file := BuiltFirmware(dir)
	putFile(t, file, name)
	return file
}

// bench is a registry whose programs say their name by their whole code, or fail when it starts with "broken".
type bench struct {
	*Registry
	t         *testing.T
	home      string
	given     givenPaths
	described []string // the code of every program that was run, in order
	warnings  []string
}

// givenPaths holds the given paths, the last one first.
type givenPaths struct{ paths []string }

func (g *givenPaths) Paths() ([]string, error) { return slices.Clone(g.paths), nil }

func (g *givenPaths) Give(file string) error {
	g.paths = append([]string{file}, g.paths...)
	return nil
}

func newBench(t *testing.T, globalDirs ...string) *bench {
	b := &bench{t: t, home: t.TempDir()}
	describe := func(_ context.Context, _, code string) (contracts.Description, error) {
		b.described = append(b.described, code)
		if strings.HasPrefix(code, "broken") {
			return contracts.Description{}, errors.New("no luck with " + code)
		}
		name, _, _ := strings.Cut(code, " ")
		return contracts.Description{Form: name + "/1", About: contracts.About{Name: name, Description: "A test"}}, nil
	}
	b.Registry = NewRegistry(describe, &b.given, func(file, problem string) { b.warnings = append(b.warnings, file+": "+problem) }, globalDirs...)
	return b
}

func (b *bench) find(name string) contracts.DiscoveredSkill {
	b.t.Helper()
	skill, err := b.Find(context.Background(), b.home, name)
	if err != nil || skill == nil {
		b.t.Fatalf("Find(%s) = (%+v, %v)", name, skill, err)
	}
	return *skill
}

func (b *bench) names() []string {
	b.t.Helper()
	found, err := b.Discover(context.Background(), b.home)
	if err != nil {
		b.t.Fatal(err)
	}
	var names []string
	for _, skill := range found {
		names = append(names, skill.Name)
	}
	return names
}

func TestFirmwareIsDescribedOncePerVersion(t *testing.T) {
	b := newBench(t)
	dir := filepath.Join(b.home, "skills", "demo-folder")
	putFile(t, filepath.Join(dir, "dist", "README.txt"), "no firmware")
	if names := b.names(); names != nil {
		t.Fatalf("a folder without a firmware is listed: %v", names)
	}

	file := writeFirmware(t, dir, "demo")
	skill := b.find("demo") // by what it says, not by its folder
	if skill.File != file || skill.Dir != dir || skill.Folder != filepath.Join(dir, "dist") || skill.Form != "demo/1" || skill.About.Description != "A test" ||
		skill.HasUI || skill.Broken != "" || skill.Version != core.BlobHash([]byte("demo")) {
		t.Fatalf("skill = %+v", skill)
	}
	b.names()
	putFile(t, filepath.Join(b.home, ".claude", "skills", "copy", "dist", "blueprint.js"), "demo") // the same bytes elsewhere
	b.Refresh()
	b.names()
	if !slices.Equal(b.described, []string{"demo"}) {
		t.Fatalf("one version was described %d times", len(b.described))
	}

	putFile(t, file, "demo 2")
	if changed := b.find("demo"); changed.Version == skill.Version || len(b.described) != 2 {
		t.Fatalf("a new version: %+v, described %v", changed, b.described)
	}
}

func TestScreenChangeKeepsTheVersion(t *testing.T) {
	b := newBench(t)
	dir := filepath.Join(b.home, "skills", "demo")
	writeFirmware(t, dir, "demo")
	before := b.find("demo")
	putFile(t, filepath.Join(dir, "dist", "ui.js"), "screen")
	after := b.find("demo")
	if after.Version != before.Version || after.Files == before.Files || !after.HasUI {
		t.Fatalf("before the screen %+v, after it %+v", before, after)
	}
}

func TestBrokenFirmwareIsListedWithItsReason(t *testing.T) {
	b := newBench(t)
	file := writeFirmware(t, filepath.Join(b.home, "skills", "My Notes"), "broken build")
	for range 2 {
		if names := b.names(); !slices.Equal(names, []string{"my-notes"}) {
			t.Fatalf("listed %v", names)
		}
	}
	if skill := b.find("my-notes"); skill.Broken != "no luck with broken build" {
		t.Fatalf("a broken firmware = %+v", skill)
	}
	if len(b.described) != 1 || len(b.warnings) != 1 || !strings.Contains(b.warnings[0], file) {
		t.Fatalf("described %v, warned %v", b.described, b.warnings)
	}
}

func TestDescriptionThatNobodyWaitedForIsAskedAgain(t *testing.T) {
	ctx, leave := context.WithCancel(context.Background())
	asked := 0
	known := descriptions{describe: func(ctx context.Context, _, _ string) (contracts.Description, error) {
		asked++
		if asked == 1 {
			leave()
			return contracts.Description{}, ctx.Err()
		}
		return contracts.Description{Form: "demo/1"}, nil
	}}
	if _, _, err := known.of(ctx, "v1", "demo", ""); err == nil {
		t.Fatal("a description that was cut short succeeded")
	}
	if said, _, err := known.of(context.Background(), "v1", "demo", ""); err != nil || said.Form != "demo/1" {
		t.Fatalf("the second try = %+v, %v", said, err)
	}
}

func TestGivenFirmwareStandsBetweenTheFolderAndThePerson(t *testing.T) {
	person := t.TempDir()
	b := newBench(t, person)
	shelf := t.TempDir()
	writeFirmware(t, filepath.Join(person, "demo"), "demo discovered")
	early, late := filepath.Join(shelf, "early.js"), filepath.Join(shelf, "late.js")
	putFile(t, early, "demo early")
	putFile(t, late, "demo late")
	putFile(t, filepath.Join(shelf, "index.html.txt"), "something else")

	for _, step := range []struct{ give, want string }{{"", "demo discovered"}, {early, "demo early"}, {late, "demo late"}} {
		if step.give != "" {
			_ = b.given.Give(step.give)
		}
		if skill := b.find("demo"); skill.Code != step.want {
			t.Fatalf("after giving %q the folder has %q", step.give, skill.Code)
		}
	}
	if skill := b.find("demo"); skill.Folder != "" || skill.Files != "" || skill.Source != contracts.SkillSourceHome {
		t.Fatalf("a file that stands alone = %+v", skill)
	}
	if names := b.names(); !slices.Equal(names, []string{"demo"}) {
		t.Fatalf("listed %v", names)
	}
	if err := os.Remove(late); err != nil {
		t.Fatal(err)
	}
	if skill := b.find("demo"); skill.Code != "demo early" {
		t.Fatalf("with the last given file gone the folder has %q", skill.Code)
	}
	writeFirmware(t, filepath.Join(b.home, "skills", "demo"), "demo own")
	if skill := b.find("demo"); skill.Code != "demo own" {
		t.Fatalf("beside a skill of its own the folder has %q", skill.Code)
	}
}

func TestSkillFoldersPrecedenceAndSymlinks(t *testing.T) {
	globalAgents, globalClaude := t.TempDir(), t.TempDir()
	b := newBench(t, globalAgents, globalClaude)
	linked := filepath.Join(t.TempDir(), "linked-skill")

	writeFirmware(t, filepath.Join(b.home, ".claude", "skills", "local-only"), "local-only")
	writeFirmware(t, filepath.Join(b.home, ".agents", "skills", "shared"), "shared home")
	writeFirmware(t, filepath.Join(globalAgents, "shared"), "shared global")
	writeFirmware(t, filepath.Join(globalAgents, "global-a"), "global-a")
	writeFirmware(t, filepath.Join(globalClaude, "global-c"), "global-c")
	writeFirmware(t, linked, "linked-skill")
	for _, root := range []string{"skills", ".agents/skills"} {
		if err := os.MkdirAll(filepath.Join(b.home, root), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(linked, filepath.Join(b.home, root, "linked-skill")); err != nil {
			t.Fatal(err)
		}
	}

	if names, want := b.names(), []string{"global-a", "global-c", "linked-skill", "local-only", "shared"}; !slices.Equal(names, want) {
		t.Fatalf("discovered %v, want %v", names, want)
	}
	for name, want := range map[string]contracts.SkillSourceKind{
		"local-only": contracts.SkillSourceHome, "shared": contracts.SkillSourceHome, "linked-skill": contracts.SkillSourceHome,
		"global-a": contracts.SkillSourceGlobal, "global-c": contracts.SkillSourceGlobal,
	} {
		if skill := b.find(name); skill.Source != want {
			t.Errorf("source of %s = %q, want %q", name, skill.Source, want)
		}
	}
	if skill := b.find("shared"); skill.Code != "shared home" {
		t.Fatalf("shared is %q", skill.Code)
	}
}

func TestHashDirectoryFormatAndExclusions(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "sub"), 0o755); err != nil {
		t.Fatalf("mkdir sub failed: %v", err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "node_modules", "pkg"), 0o755); err != nil {
		t.Fatalf("mkdir node_modules failed: %v", err)
	}
	if err := os.MkdirAll(filepath.Join(dir, ".git"), 0o755); err != nil {
		t.Fatalf("mkdir .git failed: %v", err)
	}

	if err := os.WriteFile(filepath.Join(dir, "b.txt"), []byte("hello"), 0o600); err != nil {
		t.Fatalf("write b.txt failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "sub", "a.txt"), []byte("world!"), 0o600); err != nil {
		t.Fatalf("write sub/a.txt failed: %v", err)
	}
	// Ignored directories
	if err := os.WriteFile(filepath.Join(dir, "node_modules", "pkg", "index.js"), []byte("ignored"), 0o600); err != nil {
		t.Fatalf("write node_modules file failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, ".git", "HEAD"), []byte("ref: refs/heads/main\n"), 0o600); err != nil {
		t.Fatalf("write .git/HEAD failed: %v", err)
	}

	got, err := hashDirectory(dir)
	if err != nil {
		t.Fatalf("digest failed: %v", err)
	}

	// The exact format:
	// sorted POSIX relative path + "\0" + byteLength + "\0" + bytes + "\n"
	h := sha256.New()
	h.Write([]byte("b.txt\x005\x00hello\n"))
	h.Write([]byte("sub/a.txt\x006\x00world!\n"))
	want := hex.EncodeToString(h.Sum(nil))
	if got != want {
		t.Fatalf("digest = %q, want %q", got, want)
	}

	// Mutating excluded directories must not change hash
	if err := os.WriteFile(filepath.Join(dir, "node_modules", "pkg", "index.js"), []byte("changed"), 0o600); err != nil {
		t.Fatalf("mutate node_modules failed: %v", err)
	}
	got2, err := hashDirectory(dir)
	if err != nil || got2 != want {
		t.Fatalf("digest changed after node_modules edit: %q vs %q (err=%v)", got2, want, err)
	}
}

func TestDigestIsComputedAgainWhenAFileChanged(t *testing.T) {
	dir := t.TempDir()
	screen := filepath.Join(dir, "ui.js")
	known := digests{}
	write := func(text string, at time.Time) string {
		t.Helper()
		putFile(t, screen, text)
		if err := os.Chtimes(screen, at, at); err != nil {
			t.Fatal(err)
		}
		digest, err := known.of(dir)
		if err != nil {
			t.Fatal(err)
		}
		return digest
	}
	noon := time.Date(2025, 1, 2, 12, 0, 0, 0, time.UTC)
	first := write("v = 1", noon)
	second := write("v = 2", noon.Add(time.Second))
	if second == first {
		t.Fatal("a file of the same size with a new time kept the digest")
	}
	known.forget()
	if third := write("v = 3", noon.Add(time.Second)); third == second {
		t.Fatal("the digest was not forgotten")
	}
}
