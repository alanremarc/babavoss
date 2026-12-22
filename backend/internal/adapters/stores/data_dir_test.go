// Unit tests for BABAVOSS_DATA/BABAVOSS_DATA path resolution, daemon port parsing, and atomic file writes.
package stores

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestResolveDataDirOverrideAndEnv(t *testing.T) {
	fakeHome := t.TempDir()
	t.Setenv("HOME", fakeHome)
	for _, name := range []string{"BABAVOSS_DATA", "BABAVOSS_HOME", "SURFACE_HOME"} {
		t.Setenv(name, "")
	}

	// Default dataDir (~/.babavoss)
	def := ResolveDataDir("")
	wantRoot := filepath.Join(fakeHome, ".babavoss")
	if def.Root != wantRoot {
		t.Fatalf("default Root = %q, want %q", def.Root, wantRoot)
	}
	if !def.IsDefaultDataDir {
		t.Fatalf("expected IsDefaultDataDir=true for default ~/.babavoss")
	}
	wantDefaultGlobals := []string{
		filepath.Join(fakeHome, ".agents", "skills"),
		filepath.Join(fakeHome, ".claude", "skills"),
	}
	if !reflect.DeepEqual(def.GlobalSkillDirs, wantDefaultGlobals) {
		t.Fatalf("default GlobalSkillDirs = %v, want %v", def.GlobalSkillDirs, wantDefaultGlobals)
	}
	if def.AuditSettingsFile != filepath.Join(wantRoot, "config", "audit.json") {
		t.Fatalf("AuditSettingsFile = %q, want %q", def.AuditSettingsFile, filepath.Join(wantRoot, "config", "audit.json"))
	}

	// Older variable names still work.
	surfaceEnvRoot := filepath.Join(t.TempDir(), "surface-home")
	t.Setenv("SURFACE_HOME", surfaceEnvRoot)
	fromLegacyEnv := ResolveDataDir("")
	if fromLegacyEnv.Root != surfaceEnvRoot {
		t.Fatalf("SURFACE_HOME Root = %q, want %q", fromLegacyEnv.Root, surfaceEnvRoot)
	}
	if fromLegacyEnv.IsDefaultDataDir {
		t.Fatalf("expected IsDefaultDataDir=false when SURFACE_HOME is overridden")
	}

	// BABAVOSS_DATA takes precedence over SURFACE_HOME
	envRoot := filepath.Join(t.TempDir(), "custom-home")
	t.Setenv("BABAVOSS_DATA", envRoot)
	fromEnv := ResolveDataDir("")
	if fromEnv.Root != envRoot {
		t.Fatalf("BABAVOSS_DATA Root = %q, want %q", fromEnv.Root, envRoot)
	}
	if fromEnv.IsDefaultDataDir {
		t.Fatalf("expected IsDefaultDataDir=false when BABAVOSS_DATA is overridden")
	}
	wantOverrideGlobals := []string{filepath.Join(envRoot, "skills")}
	if !reflect.DeepEqual(fromEnv.GlobalSkillDirs, wantOverrideGlobals) {
		t.Fatalf("override GlobalSkillDirs = %v, want %v", fromEnv.GlobalSkillDirs, wantOverrideGlobals)
	}

	// Explicit override takes precedence over BABAVOSS_DATA
	explicitRoot := filepath.Join(t.TempDir(), "explicit-home")
	fromExplicit := ResolveDataDir(explicitRoot)
	if fromExplicit.Root != explicitRoot {
		t.Fatalf("explicit Root = %q, want %q", fromExplicit.Root, explicitRoot)
	}
	if fromExplicit.IsDefaultDataDir {
		t.Fatalf("expected IsDefaultDataDir=false for explicit override")
	}
	if fromExplicit.DaemonFile != filepath.Join(explicitRoot, "runtime", "daemon.json") ||
		fromExplicit.DaemonLogFile != filepath.Join(explicitRoot, "runtime", "logs", "daemon.log") ||
		fromExplicit.SettingsFile != filepath.Join(explicitRoot, "config", "settings.json") ||
		fromExplicit.HomesFile != filepath.Join(explicitRoot, "config", "homes.json") ||
		fromExplicit.AuditSettingsFile != filepath.Join(explicitRoot, "config", "audit.json") ||
		fromExplicit.OpenBabasFile != filepath.Join(explicitRoot, "state", "babas", "open.json") ||
		fromExplicit.SavesDir != filepath.Join(explicitRoot, "state", "babas", "saves") ||
		fromExplicit.ResetsDir != filepath.Join(explicitRoot, "state", "babas", "resets") ||
		fromExplicit.AuditDir != filepath.Join(explicitRoot, "state", "audit") ||
		fromExplicit.JournalFile != filepath.Join(explicitRoot, "state", "journal.json") ||
		fromExplicit.LiveCacheDir != filepath.Join(explicitRoot, "cache", "live") ||
		fromExplicit.GlobalSkillsDir != filepath.Join(explicitRoot, "skills") {
		t.Fatalf("unexpected resolved paths: %+v", fromExplicit)
	}
}

func TestResolveDaemonPort(t *testing.T) {
	t.Setenv("BABAVOSS_PORT", "")
	t.Setenv("SURFACE_PORT", "")
	if got := ResolveDaemonPort(nil); got != 7777 {
		t.Fatalf("default port = %d, want 7777", got)
	}

	t.Setenv("SURFACE_PORT", "0")
	if got := ResolveDaemonPort(nil); got != 0 {
		t.Fatalf("SURFACE_PORT=0 -> %d, want 0", got)
	}

	t.Setenv("SURFACE_PORT", "8123")
	if got := ResolveDaemonPort(nil); got != 8123 {
		t.Fatalf("SURFACE_PORT=8123 -> %d, want 8123", got)
	}

	t.Setenv("BABAVOSS_PORT", "8222")
	if got := ResolveDaemonPort(nil); got != 8222 {
		t.Fatalf("BABAVOSS_PORT=8222 -> %d, want 8222", got)
	}

	override := 9999
	if got := ResolveDaemonPort(&override); got != 9999 {
		t.Fatalf("override port = %d, want 9999", got)
	}

	t.Setenv("SURFACE_PORT", "")
	for _, bad := range []string{"-1", "65536", "abc", "8080.5", "  "} {
		t.Setenv("BABAVOSS_PORT", bad)
		if got := ResolveDaemonPort(nil); got != 7777 {
			t.Fatalf("BABAVOSS_PORT=%q -> %d, want fallback 7777", bad, got)
		}
	}
}

func TestWriteFileAtomic(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "nested", "dir")
	target := filepath.Join(dir, "state.json")

	if err := WriteFileAtomic(target, []byte(`{"v":1}`+"\n")); err != nil {
		t.Fatalf("WriteFileAtomic first write failed: %v", err)
	}

	info, err := os.Stat(target)
	if err != nil {
		t.Fatalf("stat target failed: %v", err)
	}
	if perm := info.Mode().Perm(); perm != 0o600 {
		t.Fatalf("file mode = %o, want 0600", perm)
	}

	// Overwrite atomically
	if err := WriteFileAtomic(target, []byte(`{"v":2}`+"\n")); err != nil {
		t.Fatalf("WriteFileAtomic overwrite failed: %v", err)
	}
	raw, err := os.ReadFile(target)
	if err != nil {
		t.Fatalf("read target failed: %v", err)
	}
	if string(raw) != "{\"v\":2}\n" {
		t.Fatalf("content = %q, want %q", string(raw), "{\"v\":2}\n")
	}

	// Ensure no leftover .tmp.* sibling files
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("readdir failed: %v", err)
	}
	for _, e := range entries {
		if strings.Contains(e.Name(), ".tmp.") {
			t.Fatalf("unexpected leftover temp file %q", e.Name())
		}
	}
}
