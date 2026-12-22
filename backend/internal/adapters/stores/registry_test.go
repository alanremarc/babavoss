// Unit tests for FileSkillRegistry discovery, precedence, symlinks, and deterministic SHA-256 directory hashing.
package stores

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
		"entry":         "./surface.ts",
		"dist":          "./dist",
	}
	if ui != "" {
		manifest["ui"] = ui
	}
	raw, err := json.Marshal(manifest)
	if err != nil {
		t.Fatalf("marshal manifest failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "surface.json"), raw, 0o600); err != nil {
		t.Fatalf("write surface.json failed: %v", err)
	}
	if err := os.WriteFile(
		filepath.Join(dir, "surface.ts"),
		[]byte("window.__surface = { view: () => ({}), act: () => ({ ok: true }), dump: () => ({}), load: () => {} }\n"),
		0o600,
	); err != nil {
		t.Fatalf("write surface.ts failed: %v", err)
	}
}

func TestSkillRegistryDevAndPackedModes(t *testing.T) {
	ctx := context.Background()
	projectDir := t.TempDir()
	skillDir := filepath.Join(projectDir, "skills", "demo")
	writeStubSkill(t, skillDir, "demo", "./ui/App.tsx")

	registry := NewFileSkillRegistry()

	// Before dist/surface.js exists -> dev mode
	beforePack, err := registry.Find(ctx, projectDir, "demo")
	if err != nil || beforePack == nil {
		t.Fatalf("Find(demo) before pack = (%+v, %v)", beforePack, err)
	}
	if beforePack.Mode != contracts.SkillBundleDev {
		t.Fatalf("beforePack.Mode = %q, want dev", beforePack.Mode)
	}
	if !strings.HasPrefix(beforePack.BundleSha256, "dev:") {
		t.Fatalf("beforePack.BundleSha256 = %q, want dev: prefix", beforePack.BundleSha256)
	}
	wantSrcHash, err := hashDirectorySkipping(skillDir, sourceSkipDirs)
	if err != nil {
		t.Fatalf("source digest failed: %v", err)
	}
	if beforePack.BundleSha256 != "dev:"+wantSrcHash {
		t.Fatalf("dev hash = %q, want %q", beforePack.BundleSha256, "dev:"+wantSrcHash)
	}
	if beforePack.UIPath != filepath.Join(skillDir, "ui", "App.tsx") {
		t.Fatalf("UIPath = %q, want %q", beforePack.UIPath, filepath.Join(skillDir, "ui", "App.tsx"))
	}

	// Non-surface.js file in dist/ does not mark skill as packed or alter dev source hash
	distDir := filepath.Join(skillDir, "dist")
	if err := os.MkdirAll(distDir, 0o755); err != nil {
		t.Fatalf("mkdir dist failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(distDir, "README.txt"), []byte("scratch"), 0o600); err != nil {
		t.Fatalf("write scratch file failed: %v", err)
	}
	stillDev, err := registry.Find(ctx, projectDir, "demo")
	if err != nil || stillDev == nil {
		t.Fatalf("Find(demo) with partial dist failed: (%+v, %v)", stillDev, err)
	}
	if stillDev.Mode != contracts.SkillBundleDev || stillDev.BundleSha256 != beforePack.BundleSha256 {
		t.Fatalf("expected unchanged dev hash when dist/ lacks surface.js, got %+v", stillDev)
	}

	// Once dist/surface.js exists -> packed mode with hashDirectorySkipping(distDir, packedSkipDirs)
	if err := os.WriteFile(filepath.Join(distDir, "surface.js"), []byte("export {}\n"), 0o600); err != nil {
		t.Fatalf("write dist/surface.js failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(distDir, "index.html"), []byte("<!doctype html>\n"), 0o600); err != nil {
		t.Fatalf("write dist/index.html failed: %v", err)
	}

	afterPack, err := registry.Find(ctx, projectDir, "demo")
	if err != nil || afterPack == nil {
		t.Fatalf("Find(demo) after pack = (%+v, %v)", afterPack, err)
	}
	wantDistHash, err := hashDirectorySkipping(distDir, packedSkipDirs)
	if err != nil {
		t.Fatalf("digest failed: %v", err)
	}
	if afterPack.Mode != contracts.SkillBundlePacked {
		t.Fatalf("afterPack.Mode = %q, want packed", afterPack.Mode)
	}
	if afterPack.BundleSha256 != wantDistHash {
		t.Fatalf("packed hash = %q, want %q", afterPack.BundleSha256, wantDistHash)
	}
}

func TestSkillRegistryMultiRootPrecedenceAndSymlinks(t *testing.T) {
	ctx := context.Background()
	projectDir := t.TempDir()
	globalAgents := t.TempDir()
	globalClaude := t.TempDir()
	externalTarget := filepath.Join(t.TempDir(), "linked-skill")

	writeStubSkill(t, filepath.Join(projectDir, ".claude", "skills", "local-only"), "local-only", "")
	writeStubSkill(t, filepath.Join(projectDir, ".agents", "skills", "shared"), "shared", "")
	writeStubSkill(t, filepath.Join(globalAgents, "shared"), "shared", "")
	writeStubSkill(t, filepath.Join(globalAgents, "global-a"), "global-a", "")
	writeStubSkill(t, filepath.Join(globalClaude, "global-c"), "global-c", "")
	writeStubSkill(t, externalTarget, "linked-skill", "")

	// Invalid manifest directory should be skipped silently
	invalidDir := filepath.Join(projectDir, "skills", "broken")
	if err := os.MkdirAll(invalidDir, 0o755); err != nil {
		t.Fatalf("mkdir broken failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(invalidDir, "surface.json"), []byte(`{"schemaVersion":2}`), 0o600); err != nil {
		t.Fatalf("write broken manifest failed: %v", err)
	}

	// Symlinked skill in project skills/
	if err := os.Symlink(externalTarget, filepath.Join(projectDir, "skills", "linked-skill")); err != nil {
		t.Fatalf("symlink failed: %v", err)
	}

	registry := NewFileSkillRegistry(globalAgents, globalClaude)
	found, err := registry.Discover(ctx, projectDir)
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
	if byName["local-only"].Source != contracts.SkillSourceProject {
		t.Fatalf("local-only source = %q, want project", byName["local-only"].Source)
	}
	if byName["shared"].Source != contracts.SkillSourceProject {
		t.Fatalf("shared source = %q, want project (project precedence)", byName["shared"].Source)
	}
	if byName["linked-skill"].Source != contracts.SkillSourceProject {
		t.Fatalf("linked-skill source = %q, want project", byName["linked-skill"].Source)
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

	got, err := hashDirectorySkipping(dir, packedSkipDirs)
	if err != nil {
		t.Fatalf("digest failed: %v", err)
	}

	// Exact byte-for-byte parity with canonical hashDirectory format:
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
	got2, err := hashDirectorySkipping(dir, packedSkipDirs)
	if err != nil || got2 != want {
		t.Fatalf("digest changed after node_modules edit: %q vs %q (err=%v)", got2, want, err)
	}

	// source digest also skips dist/
	if err := os.MkdirAll(filepath.Join(dir, "dist"), 0o755); err != nil {
		t.Fatalf("mkdir dist failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "dist", "surface.js"), []byte("bundle"), 0o600); err != nil {
		t.Fatalf("write dist/surface.js failed: %v", err)
	}
	srcHash, err := hashDirectorySkipping(dir, sourceSkipDirs)
	if err != nil {
		t.Fatalf("source digest failed: %v", err)
	}
	if srcHash != want {
		t.Fatalf("source digest = %q, want %q (dist/ should be excluded)", srcHash, want)
	}
}

func TestSkillRegistrySymlinkDedupHashCacheAndManifestWarning(t *testing.T) {
	ctx := context.Background()
	projectDir := t.TempDir()

	// Canonical skill under skills/alpha plus symlink in .agents/skills/alpha
	alphaDir := filepath.Join(projectDir, "skills", "alpha")
	writeStubSkill(t, alphaDir, "alpha", "")
	alphaDist := filepath.Join(alphaDir, "dist")
	if err := os.MkdirAll(alphaDist, 0o755); err != nil {
		t.Fatalf("mkdir dist: %v", err)
	}
	surfaceJS := filepath.Join(alphaDist, "surface.js")
	if err := os.WriteFile(surfaceJS, []byte("export const v = 1;\n"), 0o600); err != nil {
		t.Fatalf("write dist/surface.js: %v", err)
	}
	agentsDir := filepath.Join(projectDir, ".agents", "skills")
	if err := os.MkdirAll(agentsDir, 0o755); err != nil {
		t.Fatalf("mkdir .agents/skills: %v", err)
	}
	if err := os.Symlink(alphaDir, filepath.Join(agentsDir, "alpha")); err != nil {
		t.Fatalf("symlink alpha: %v", err)
	}

	// Second skill beta to ensure targeted Find works alongside Discover
	writeStubSkill(t, filepath.Join(projectDir, "skills", "beta"), "beta", "")

	// Broken manifest triggers OnManifestWarning
	brokenDir := filepath.Join(projectDir, "skills", "broken")
	if err := os.MkdirAll(brokenDir, 0o755); err != nil {
		t.Fatalf("mkdir broken: %v", err)
	}
	if err := os.WriteFile(filepath.Join(brokenDir, "surface.json"), []byte(`{"schemaVersion":2}`), 0o600); err != nil {
		t.Fatalf("write broken manifest: %v", err)
	}

	registry := NewFileSkillRegistry()
	var warnings []string
	registry.OnManifestWarning = func(manifestPath string, errs []string) {
		warnings = append(warnings, manifestPath+":"+strings.Join(errs, ";"))
	}

	found, err := registry.Discover(ctx, projectDir)
	if err != nil {
		t.Fatalf("Discover failed: %v", err)
	}
	if len(found) != 2 {
		t.Fatalf("expected 2 deduplicated skills, got %d (%+v)", len(found), found)
	}
	if len(warnings) != 1 || !strings.Contains(warnings[0], filepath.Join(brokenDir, "surface.json")) {
		t.Fatalf("expected 1 manifest warning for broken skill, got %v", warnings)
	}

	first, err := registry.Find(ctx, projectDir, "alpha")
	if err != nil || first == nil {
		t.Fatalf("Find(alpha) #1 failed: %+v %v", first, err)
	}

	// Replace dist/surface.js with SAME length content + bump mtime -> cache invalidates automatically.
	if err := os.WriteFile(surfaceJS, []byte("export const v = 2;\n"), 0o600); err != nil {
		t.Fatalf("rewrite surface.js: %v", err)
	}
	future := time.Now().Add(2 * time.Second)
	if err := os.Chtimes(surfaceJS, future, future); err != nil {
		t.Fatalf("chtimes surface.js: %v", err)
	}

	second, err := registry.Find(ctx, projectDir, "alpha")
	if err != nil || second == nil {
		t.Fatalf("Find(alpha) #2 failed: %+v %v", second, err)
	}
	if second.BundleSha256 == first.BundleSha256 {
		t.Fatalf("expected updated BundleSha256 after mtime-bumped dist edit, still got %q", second.BundleSha256)
	}

	// Same-mtime overwrite caught by explicit InvalidateDir / InvalidateAll.
	origTime := time.Date(2025, 1, 2, 3, 4, 5, 0, time.UTC)
	if err := os.WriteFile(surfaceJS, []byte("export const v = 3;\n"), 0o600); err != nil {
		t.Fatalf("rewrite surface.js v3: %v", err)
	}
	if err := os.Chtimes(surfaceJS, origTime, origTime); err != nil {
		t.Fatalf("set fixed chtimes v3: %v", err)
	}
	third, err := registry.Find(ctx, projectDir, "alpha")
	if err != nil || third == nil {
		t.Fatalf("Find(alpha) #3 failed: %+v %v", third, err)
	}
	if err := os.WriteFile(surfaceJS, []byte("export const v = 4;\n"), 0o600); err != nil {
		t.Fatalf("rewrite surface.js v4: %v", err)
	}
	if err := os.Chtimes(surfaceJS, origTime, origTime); err != nil {
		t.Fatalf("set fixed chtimes v4: %v", err)
	}
	registry.InvalidateDir(alphaDist)
	fourth, err := registry.Find(ctx, projectDir, "alpha")
	if err != nil || fourth == nil {
		t.Fatalf("Find(alpha) #4 failed: %+v %v", fourth, err)
	}
	if fourth.BundleSha256 == third.BundleSha256 {
		t.Fatalf("expected updated BundleSha256 after InvalidateDir, still got %q", fourth.BundleSha256)
	}
}
