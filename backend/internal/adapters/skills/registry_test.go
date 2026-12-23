// Tests for the skills with a blueprint: which are found, in which order, and the digest of their builds.
package skills

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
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

func writeStubSkill(t *testing.T, dir, name string, ui string) {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatalf("mkdir %q failed: %v", dir, err)
	}
	manifest := map[string]any{
		"schemaVersion": 1,
		"name":          name,
		"version":       "0.1.0",
		"description":   name + " skill",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}
	if ui != "" {
		manifest["ui"] = ui
	}
	raw, err := json.Marshal(manifest)
	if err != nil {
		t.Fatalf("marshal manifest failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "blueprint.json"), raw, 0o600); err != nil {
		t.Fatalf("write blueprint.json failed: %v", err)
	}
	if err := os.WriteFile(
		filepath.Join(dir, "blueprint.ts"),
		[]byte("window.__baba = { form: \"test/1\", view: () => ({}), act: () => ({ ok: true }), dump: () => ({}), boot: () => {} }\n"),
		0o600,
	); err != nil {
		t.Fatalf("write blueprint.ts failed: %v", err)
	}
}

func TestSkillIsBuiltOnceItsProgramIsThere(t *testing.T) {
	ctx := context.Background()
	homeDir := t.TempDir()
	skillDir := filepath.Join(homeDir, "skills", "demo")
	writeStubSkill(t, skillDir, "demo", "./ui/App.tsx")
	registry := NewRegistry()

	find := func() contracts.DiscoveredSkill {
		t.Helper()
		skill, err := registry.Find(ctx, homeDir, "demo")
		if err != nil || skill == nil {
			t.Fatalf("Find(demo) = (%+v, %v)", skill, err)
		}
		return *skill
	}
	unbuilt := find()
	if unbuilt.Built() || unbuilt.UIPath != filepath.Join(skillDir, "ui", "App.tsx") {
		t.Fatalf("a skill without dist/ = %+v", unbuilt)
	}

	// Another file in dist/ is not a program.
	distDir := filepath.Join(skillDir, "dist")
	putFile(t, filepath.Join(distDir, "README.txt"), "scratch")
	if skill := find(); skill.Built() {
		t.Fatalf("a dist/ without blueprint.js counts as built: %+v", skill)
	}

	putFile(t, filepath.Join(distDir, "blueprint.js"), "export {}\n")
	putFile(t, filepath.Join(distDir, "index.html"), "<!doctype html>\n")
	want, err := hashDirectory(distDir)
	if err != nil {
		t.Fatalf("digest failed: %v", err)
	}
	if skill := find(); !skill.Built() || skill.BundleSha256 != want {
		t.Fatalf("a built skill = %+v, want digest %q", skill, want)
	}
}

func TestSkillRegistryMultiRootPrecedenceAndSymlinks(t *testing.T) {
	ctx := context.Background()
	homeDir := t.TempDir()
	globalAgents := t.TempDir()
	globalClaude := t.TempDir()
	externalTarget := filepath.Join(t.TempDir(), "linked-skill")

	writeStubSkill(t, filepath.Join(homeDir, ".claude", "skills", "local-only"), "local-only", "")
	writeStubSkill(t, filepath.Join(homeDir, ".agents", "skills", "shared"), "shared", "")
	writeStubSkill(t, filepath.Join(globalAgents, "shared"), "shared", "")
	writeStubSkill(t, filepath.Join(globalAgents, "global-a"), "global-a", "")
	writeStubSkill(t, filepath.Join(globalClaude, "global-c"), "global-c", "")
	writeStubSkill(t, externalTarget, "linked-skill", "")

	// Invalid manifest directory should be skipped silently
	invalidDir := filepath.Join(homeDir, "skills", "broken")
	if err := os.MkdirAll(invalidDir, 0o755); err != nil {
		t.Fatalf("mkdir broken failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(invalidDir, "blueprint.json"), []byte(`{"schemaVersion":2}`), 0o600); err != nil {
		t.Fatalf("write broken manifest failed: %v", err)
	}

	// Symlinked skill in home skills/
	if err := os.Symlink(externalTarget, filepath.Join(homeDir, "skills", "linked-skill")); err != nil {
		t.Fatalf("symlink failed: %v", err)
	}

	registry := NewRegistry(globalAgents, globalClaude)
	found, err := registry.Discover(ctx, homeDir)
	if err != nil {
		t.Fatalf("Discover failed: %v", err)
	}

	byName := make(map[string]contracts.DiscoveredSkill, len(found))
	names := make([]string, 0, len(found))
	for _, s := range found {
		byName[s.Name] = s
		names = append(names, s.Name)
	}

	wantOrder := []string{"global-a", "global-c", "linked-skill", "local-only", "shared"}
	if strings.Join(names, ",") != strings.Join(wantOrder, ",") {
		t.Fatalf("discovered order = %v, want %v", names, wantOrder)
	}
	if byName["local-only"].Source != contracts.SkillSourceHome {
		t.Fatalf("local-only source = %q, want home", byName["local-only"].Source)
	}
	if byName["shared"].Source != contracts.SkillSourceHome {
		t.Fatalf("shared source = %q, want home (home precedence)", byName["shared"].Source)
	}
	if byName["linked-skill"].Source != contracts.SkillSourceHome {
		t.Fatalf("linked-skill source = %q, want home", byName["linked-skill"].Source)
	}
	if byName["global-a"].Source != contracts.SkillSourceGlobal {
		t.Fatalf("global-a source = %q, want global", byName["global-a"].Source)
	}
	if byName["global-c"].Source != contracts.SkillSourceGlobal {
		t.Fatalf("global-c source = %q, want global", byName["global-c"].Source)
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

func TestSkillRegistrySymlinkDedupHashCacheAndManifestWarning(t *testing.T) {
	ctx := context.Background()
	homeDir := t.TempDir()

	// Canonical skill under skills/alpha plus symlink in .agents/skills/alpha
	alphaDir := filepath.Join(homeDir, "skills", "alpha")
	writeStubSkill(t, alphaDir, "alpha", "")
	alphaDist := filepath.Join(alphaDir, "dist")
	if err := os.MkdirAll(alphaDist, 0o755); err != nil {
		t.Fatalf("mkdir dist: %v", err)
	}
	programJS := filepath.Join(alphaDist, "blueprint.js")
	if err := os.WriteFile(programJS, []byte("export const v = 1;\n"), 0o600); err != nil {
		t.Fatalf("write dist/blueprint.js: %v", err)
	}
	agentsDir := filepath.Join(homeDir, ".agents", "skills")
	if err := os.MkdirAll(agentsDir, 0o755); err != nil {
		t.Fatalf("mkdir .agents/skills: %v", err)
	}
	if err := os.Symlink(alphaDir, filepath.Join(agentsDir, "alpha")); err != nil {
		t.Fatalf("symlink alpha: %v", err)
	}

	// Second skill beta to ensure targeted Find works alongside Discover
	writeStubSkill(t, filepath.Join(homeDir, "skills", "beta"), "beta", "")

	// Broken manifest triggers OnManifestWarning
	brokenDir := filepath.Join(homeDir, "skills", "broken")
	if err := os.MkdirAll(brokenDir, 0o755); err != nil {
		t.Fatalf("mkdir broken: %v", err)
	}
	if err := os.WriteFile(filepath.Join(brokenDir, "blueprint.json"), []byte(`{"schemaVersion":2}`), 0o600); err != nil {
		t.Fatalf("write broken manifest: %v", err)
	}

	registry := NewRegistry()
	var warnings []string
	registry.OnManifestWarning = func(manifestPath string, errs []string) {
		warnings = append(warnings, manifestPath+":"+strings.Join(errs, ";"))
	}

	found, err := registry.Discover(ctx, homeDir)
	if err != nil {
		t.Fatalf("Discover failed: %v", err)
	}
	if len(found) != 2 {
		t.Fatalf("expected 2 deduplicated skills, got %d (%+v)", len(found), found)
	}
	if len(warnings) != 1 || !strings.Contains(warnings[0], filepath.Join(brokenDir, "blueprint.json")) {
		t.Fatalf("expected 1 manifest warning for broken skill, got %v", warnings)
	}

	first, err := registry.Find(ctx, homeDir, "alpha")
	if err != nil || first == nil {
		t.Fatalf("Find(alpha) #1 failed: %+v %v", first, err)
	}

	// Replace dist/blueprint.js with SAME length content + bump mtime -> cache invalidates automatically.
	if err := os.WriteFile(programJS, []byte("export const v = 2;\n"), 0o600); err != nil {
		t.Fatalf("rewrite blueprint.js: %v", err)
	}
	future := time.Now().Add(2 * time.Second)
	if err := os.Chtimes(programJS, future, future); err != nil {
		t.Fatalf("chtimes blueprint.js: %v", err)
	}

	second, err := registry.Find(ctx, homeDir, "alpha")
	if err != nil || second == nil {
		t.Fatalf("Find(alpha) #2 failed: %+v %v", second, err)
	}
	if second.BundleSha256 == first.BundleSha256 {
		t.Fatalf("expected updated BundleSha256 after mtime-bumped dist edit, still got %q", second.BundleSha256)
	}

	// Same-mtime overwrite caught by Refresh.
	origTime := time.Date(2025, 1, 2, 3, 4, 5, 0, time.UTC)
	if err := os.WriteFile(programJS, []byte("export const v = 3;\n"), 0o600); err != nil {
		t.Fatalf("rewrite blueprint.js v3: %v", err)
	}
	if err := os.Chtimes(programJS, origTime, origTime); err != nil {
		t.Fatalf("set fixed chtimes v3: %v", err)
	}
	third, err := registry.Find(ctx, homeDir, "alpha")
	if err != nil || third == nil {
		t.Fatalf("Find(alpha) #3 failed: %+v %v", third, err)
	}
	if err := os.WriteFile(programJS, []byte("export const v = 4;\n"), 0o600); err != nil {
		t.Fatalf("rewrite blueprint.js v4: %v", err)
	}
	if err := os.Chtimes(programJS, origTime, origTime); err != nil {
		t.Fatalf("set fixed chtimes v4: %v", err)
	}
	registry.Refresh()
	fourth, err := registry.Find(ctx, homeDir, "alpha")
	if err != nil || fourth == nil {
		t.Fatalf("Find(alpha) #4 failed: %+v %v", fourth, err)
	}
	if fourth.BundleSha256 == third.BundleSha256 {
		t.Fatalf("expected updated BundleSha256 after Refresh, still got %q", fourth.BundleSha256)
	}
}
