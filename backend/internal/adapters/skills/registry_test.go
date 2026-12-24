// Tests for the firmware a folder can use: which is found, in which order, and what is known of it.
package skills

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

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

// writeFirmware puts a skill at dir whose firmware says it is called name.
func writeFirmware(t *testing.T, dir, name string) string {
	t.Helper()
	file := FirmwareOf(dir)
	putFile(t, file, name)
	return file
}

// bench is a registry whose firmware says its name by its whole code, or fail when it starts with "broken".
type bench struct {
	*Registry
	t         *testing.T
	folder    string
	given     givenPaths
	described []string // the code of every firmware that was run, in order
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
	b := &bench{t: t, folder: t.TempDir()}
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

func (b *bench) find(name string) contracts.DiscoveredTool {
	b.t.Helper()
	tool, err := b.Find(context.Background(), b.folder, name)
	if err != nil || tool == nil {
		b.t.Fatalf("Find(%s) = (%+v, %v)", name, tool, err)
	}
	return *tool
}

func (b *bench) names() []string {
	b.t.Helper()
	found, err := b.Discover(context.Background(), b.folder)
	if err != nil {
		b.t.Fatal(err)
	}
	var names []string
	for _, tool := range found {
		names = append(names, tool.Name)
	}
	return names
}

func TestFirmwareIsDescribedOncePerVersion(t *testing.T) {
	b := newBench(t)
	dir := filepath.Join(b.folder, "skills", "demo-folder")
	putFile(t, filepath.Join(dir, "SKILL.md"), "no firmware")
	if names := b.names(); names != nil {
		t.Fatalf("a folder without a firmware is listed: %v", names)
	}

	file := writeFirmware(t, dir, "demo")
	tool := b.find("demo") // by what it says, not by its folder
	if tool.File != file || tool.Screen != "" || tool.Form != "demo/1" || tool.About.Description != "A test" ||
		tool.HasUI || tool.Broken != "" || tool.Version != core.BlobHash([]byte("demo")) {
		t.Fatalf("tool = %+v", tool)
	}
	b.names()
	putFile(t, filepath.Join(b.folder, ".claude", "skills", "copy", "firmware.js"), "demo") // the same bytes elsewhere
	b.names()
	if !slices.Equal(b.described, []string{"demo"}) {
		t.Fatalf("one version was described %d times", len(b.described))
	}

	putFile(t, file, "demo 2")
	if changed := b.find("demo"); changed.Version == tool.Version || len(b.described) != 2 {
		t.Fatalf("a new version: %+v, described %v", changed, b.described)
	}
}

func TestWhatLiesBesideAFirmwareCounts(t *testing.T) {
	b := newBench(t)
	alone := filepath.Join(t.TempDir(), "alone.js") // in no skill, and with a name of its own
	putFile(t, alone, "alone")
	_ = b.given.Give(alone)
	for name, file := range map[string]string{"demo": writeFirmware(t, filepath.Join(b.folder, "skills", "demo"), "demo"), "alone": alone} {
		dir := filepath.Dir(file)
		before := b.find(name)
		if before.File != file || before.HasUI || before.Screen != "" || before.Avatar != "" {
			t.Fatalf("%s with nothing beside it = %+v", name, before)
		}
		putFile(t, filepath.Join(dir, "screen", "index.html"), "screen")
		putFile(t, filepath.Join(dir, "avatar.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"></svg>`)
		after := b.find(name)
		if after.Version != before.Version || !after.HasUI || after.Screen != filepath.Join(dir, "screen") || after.Avatar == "" {
			t.Fatalf("%s with a screen and an avatar beside it = %+v", name, after)
		}
	}
}

func TestBrokenFirmwareIsListedWithItsReason(t *testing.T) {
	b := newBench(t)
	file := writeFirmware(t, filepath.Join(b.folder, "skills", "My Notes"), "broken build")
	for range 2 {
		if names := b.names(); !slices.Equal(names, []string{"my-notes"}) {
			t.Fatalf("listed %v", names)
		}
	}
	if tool := b.find("my-notes"); tool.Broken != "no luck with broken build" {
		t.Fatalf("a broken firmware = %+v", tool)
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
		if tool := b.find("demo"); tool.Code != step.want {
			t.Fatalf("after giving %q the folder has %q", step.give, tool.Code)
		}
	}
	if tool := b.find("demo"); tool.Screen != "" || tool.Source != contracts.ToolSourceFolder {
		t.Fatalf("a file that stands alone = %+v", tool)
	}
	if names := b.names(); !slices.Equal(names, []string{"demo"}) {
		t.Fatalf("listed %v", names)
	}
	if err := os.Remove(late); err != nil {
		t.Fatal(err)
	}
	if tool := b.find("demo"); tool.Code != "demo early" {
		t.Fatalf("with the last given file gone the folder has %q", tool.Code)
	}
	writeFirmware(t, filepath.Join(b.folder, "skills", "demo"), "demo own")
	if tool := b.find("demo"); tool.Code != "demo own" {
		t.Fatalf("beside a tool of its own the folder has %q", tool.Code)
	}
}

func TestToolFoldersPrecedenceAndSymlinks(t *testing.T) {
	globalAgents, globalClaude := t.TempDir(), t.TempDir()
	b := newBench(t, globalAgents, globalClaude)
	linked := filepath.Join(t.TempDir(), "linked-skill")

	writeFirmware(t, filepath.Join(b.folder, ".claude", "skills", "local-only"), "local-only")
	writeFirmware(t, filepath.Join(b.folder, ".agents", "skills", "shared"), "shared folder")
	writeFirmware(t, filepath.Join(globalAgents, "shared"), "shared global")
	writeFirmware(t, filepath.Join(globalAgents, "global-a"), "global-a")
	writeFirmware(t, filepath.Join(globalClaude, "global-c"), "global-c")
	writeFirmware(t, linked, "linked-skill")
	for _, root := range []string{"skills", ".agents/skills"} {
		if err := os.MkdirAll(filepath.Join(b.folder, root), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.Symlink(linked, filepath.Join(b.folder, root, "linked-skill")); err != nil {
			t.Fatal(err)
		}
	}

	if names, want := b.names(), []string{"global-a", "global-c", "linked-skill", "local-only", "shared"}; !slices.Equal(names, want) {
		t.Fatalf("discovered %v, want %v", names, want)
	}
	for name, want := range map[string]contracts.ToolSourceKind{
		"local-only": contracts.ToolSourceFolder, "shared": contracts.ToolSourceFolder, "linked-skill": contracts.ToolSourceFolder,
		"global-a": contracts.ToolSourceGlobal, "global-c": contracts.ToolSourceGlobal,
	} {
		if tool := b.find(name); tool.Source != want {
			t.Errorf("source of %s = %q, want %q", name, tool.Source, want)
		}
	}
	if tool := b.find("shared"); tool.Code != "shared folder" {
		t.Fatalf("shared is %q", tool.Code)
	}
}
