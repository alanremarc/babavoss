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

	"github.com/alanremarc/babavoss/internal/contracts"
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
	wantSrcHash, err := HashSkillSourceDir(skillDir)
	if err != nil {
		t.Fatalf("HashSkillSourceDir failed: %v", err)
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

	// Once dist/surface.js exists -> packed mode with HashDirectory(distDir)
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
	wantDistHash, err := HashDirectory(distDir)
	if err != nil {
		t.Fatalf("HashDirectory failed: %v", err)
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

	got, err := HashDirectory(dir)
	if err != nil {
		t.Fatalf("HashDirectory failed: %v", err)
	}

	// Exact byte-for-byte parity with src/daemon/registry.ts hashDirectory:
	// sorted POSIX relative path + "\0" + byteLength + "\0" + bytes + "\n"
	h := sha256.New()
	h.Write([]byte("b.txt\x005\x00hello\n"))
	h.Write([]byte("sub/a.txt\x006\x00world!\n"))
	want := hex.EncodeToString(h.Sum(nil))
	if got != want {
		t.Fatalf("HashDirectory = %q, want %q", got, want)
	}

	// Mutating excluded directories must not change hash
	if err := os.WriteFile(filepath.Join(dir, "node_modules", "pkg", "index.js"), []byte("changed"), 0o600); err != nil {
		t.Fatalf("mutate node_modules failed: %v", err)
	}
	got2, err := HashDirectory(dir)
	if err != nil || got2 != want {
		t.Fatalf("HashDirectory changed after node_modules edit: %q vs %q (err=%v)", got2, want, err)
	}

	// HashSkillSourceDir also skips dist/
	if err := os.MkdirAll(filepath.Join(dir, "dist"), 0o755); err != nil {
		t.Fatalf("mkdir dist failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(dir, "dist", "surface.js"), []byte("bundle"), 0o600); err != nil {
		t.Fatalf("write dist/surface.js failed: %v", err)
	}
	srcHash, err := HashSkillSourceDir(dir)
	if err != nil {
		t.Fatalf("HashSkillSourceDir failed: %v", err)
	}
	if srcHash != want {
		t.Fatalf("HashSkillSourceDir = %q, want %q (dist/ should be excluded)", srcHash, want)
	}
}
