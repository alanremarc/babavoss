// Unit tests for SURFACE_HOME path resolution, daemon port parsing, and atomic file writes.
package stores

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestResolveSurfaceHomeOverrideAndEnv(t *testing.T) {
	fakeHome := t.TempDir()
	t.Setenv("HOME", fakeHome)
	t.Setenv("SURFACE_HOME", "")

	// Default home (~/.surface)
	def := ResolveSurfaceHome("")
	wantRoot := filepath.Join(fakeHome, ".surface")
	if def.Root != wantRoot {
		t.Fatalf("default Root = %q, want %q", def.Root, wantRoot)
	}
	if !def.IsDefaultHome {
		t.Fatalf("expected IsDefaultHome=true for default ~/.surface")
	}
	wantDefaultGlobals := []string{
		filepath.Join(fakeHome, ".agents", "skills"),
		filepath.Join(fakeHome, ".claude", "skills"),
	}
	if !reflect.DeepEqual(def.GlobalSkillDirs, wantDefaultGlobals) {
		t.Fatalf("default GlobalSkillDirs = %v, want %v", def.GlobalSkillDirs, wantDefaultGlobals)
	}
	if def.AuditSettingsFile != filepath.Join(wantRoot, "audit.json") {
		t.Fatalf("AuditSettingsFile = %q, want %q", def.AuditSettingsFile, filepath.Join(wantRoot, "audit.json"))
	}

	// SURFACE_HOME env override
	envRoot := filepath.Join(t.TempDir(), "custom-home")
	t.Setenv("SURFACE_HOME", envRoot)
	fromEnv := ResolveSurfaceHome("")
	if fromEnv.Root != envRoot {
		t.Fatalf("env Root = %q, want %q", fromEnv.Root, envRoot)
	}
	if fromEnv.IsDefaultHome {
		t.Fatalf("expected IsDefaultHome=false when SURFACE_HOME is overridden")
	}
	wantOverrideGlobals := []string{filepath.Join(envRoot, "skills")}
	if !reflect.DeepEqual(fromEnv.GlobalSkillDirs, wantOverrideGlobals) {
		t.Fatalf("override GlobalSkillDirs = %v, want %v", fromEnv.GlobalSkillDirs, wantOverrideGlobals)
	}

	// Explicit override takes precedence over SURFACE_HOME
	explicitRoot := filepath.Join(t.TempDir(), "explicit-home")
	fromExplicit := ResolveSurfaceHome(explicitRoot)
	if fromExplicit.Root != explicitRoot {
		t.Fatalf("explicit Root = %q, want %q", fromExplicit.Root, explicitRoot)
	}
	if fromExplicit.IsDefaultHome {
		t.Fatalf("expected IsDefaultHome=false for explicit override")
	}
	if fromExplicit.DaemonFile != filepath.Join(explicitRoot, "daemon.json") ||
		fromExplicit.PermissionsFile != filepath.Join(explicitRoot, "permissions.json") ||
		fromExplicit.SettingsFile != filepath.Join(explicitRoot, "settings.json") ||
		fromExplicit.ProjectsFile != filepath.Join(explicitRoot, "projects.json") ||
		fromExplicit.SavesDir != filepath.Join(explicitRoot, "saves") ||
		fromExplicit.AuditDir != filepath.Join(explicitRoot, "audit") ||
		fromExplicit.AuditSettingsFile != filepath.Join(explicitRoot, "audit.json") ||
		fromExplicit.GlobalSkillsDir != filepath.Join(explicitRoot, "skills") {
		t.Fatalf("unexpected resolved paths: %+v", fromExplicit)
	}
}

func TestResolveDaemonPort(t *testing.T) {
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

	override := 9999
	if got := ResolveDaemonPort(&override); got != 9999 {
		t.Fatalf("override port = %d, want 9999", got)
	}

	for _, bad := range []string{"-1", "65536", "abc", "8080.5", "  "} {
		t.Setenv("SURFACE_PORT", bad)
		if got := ResolveDaemonPort(nil); got != 7777 {
			t.Fatalf("SURFACE_PORT=%q -> %d, want fallback 7777", bad, got)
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
