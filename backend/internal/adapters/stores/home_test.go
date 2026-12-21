// Unit tests for BABAVOSS_HOME/SURFACE_HOME path resolution, legacy migration, daemon port parsing, and atomic file writes.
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
	t.Setenv("BABAVOSS_HOME", "")
	t.Setenv("SURFACE_HOME", "")

	// Default home (~/.babavoss)
	def := ResolveSurfaceHome("")
	wantRoot := filepath.Join(fakeHome, ".babavoss")
	if def.Root != wantRoot {
		t.Fatalf("default Root = %q, want %q", def.Root, wantRoot)
	}
	if !def.IsDefaultHome {
		t.Fatalf("expected IsDefaultHome=true for default ~/.babavoss")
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

	// Legacy SURFACE_HOME env fallback
	surfaceEnvRoot := filepath.Join(t.TempDir(), "surface-home")
	t.Setenv("SURFACE_HOME", surfaceEnvRoot)
	fromLegacyEnv := ResolveSurfaceHome("")
	if fromLegacyEnv.Root != surfaceEnvRoot {
		t.Fatalf("SURFACE_HOME Root = %q, want %q", fromLegacyEnv.Root, surfaceEnvRoot)
	}
	if fromLegacyEnv.IsDefaultHome {
		t.Fatalf("expected IsDefaultHome=false when SURFACE_HOME is overridden")
	}

	// BABAVOSS_HOME takes precedence over SURFACE_HOME
	envRoot := filepath.Join(t.TempDir(), "custom-home")
	t.Setenv("BABAVOSS_HOME", envRoot)
	fromEnv := ResolveSurfaceHome("")
	if fromEnv.Root != envRoot {
		t.Fatalf("BABAVOSS_HOME Root = %q, want %q", fromEnv.Root, envRoot)
	}
	if fromEnv.IsDefaultHome {
		t.Fatalf("expected IsDefaultHome=false when BABAVOSS_HOME is overridden")
	}
	wantOverrideGlobals := []string{filepath.Join(envRoot, "skills")}
	if !reflect.DeepEqual(fromEnv.GlobalSkillDirs, wantOverrideGlobals) {
		t.Fatalf("override GlobalSkillDirs = %v, want %v", fromEnv.GlobalSkillDirs, wantOverrideGlobals)
	}

	// Explicit override takes precedence over BABAVOSS_HOME
	explicitRoot := filepath.Join(t.TempDir(), "explicit-home")
	fromExplicit := ResolveSurfaceHome(explicitRoot)
	if fromExplicit.Root != explicitRoot {
		t.Fatalf("explicit Root = %q, want %q", fromExplicit.Root, explicitRoot)
	}
	if fromExplicit.IsDefaultHome {
		t.Fatalf("expected IsDefaultHome=false for explicit override")
	}
	if fromExplicit.DaemonFile != filepath.Join(explicitRoot, "runtime", "daemon.json") ||
		fromExplicit.DaemonLogFile != filepath.Join(explicitRoot, "runtime", "logs", "daemon.log") ||
		fromExplicit.PermissionsFile != filepath.Join(explicitRoot, "config", "permissions.json") ||
		fromExplicit.SettingsFile != filepath.Join(explicitRoot, "config", "settings.json") ||
		fromExplicit.ProjectsFile != filepath.Join(explicitRoot, "config", "projects.json") ||
		fromExplicit.AuditSettingsFile != filepath.Join(explicitRoot, "config", "audit.json") ||
		fromExplicit.OpenTasksFile != filepath.Join(explicitRoot, "state", "tasks", "open.json") ||
		fromExplicit.SavesDir != filepath.Join(explicitRoot, "state", "tasks", "saves") ||
		fromExplicit.SnapshotsDir != filepath.Join(explicitRoot, "state", "tasks", "snapshots") ||
		fromExplicit.AuditDir != filepath.Join(explicitRoot, "state", "audit") ||
		fromExplicit.JournalFile != filepath.Join(explicitRoot, "state", "journal.json") ||
		fromExplicit.LiveCacheDir != filepath.Join(explicitRoot, "cache", "live") ||
		fromExplicit.GlobalSkillsDir != filepath.Join(explicitRoot, "skills") {
		t.Fatalf("unexpected resolved paths: %+v", fromExplicit)
	}
}

func TestMigrateLegacyHome(t *testing.T) {
	fakeHome := t.TempDir()
	t.Setenv("HOME", fakeHome)
	t.Setenv("BABAVOSS_HOME", "")
	t.Setenv("SURFACE_HOME", "")

	legacy := filepath.Join(fakeHome, ".surface")
	if err := os.MkdirAll(filepath.Join(legacy, "saves"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(legacy, "audit"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(legacy, "settings.json"), []byte(`{"theme":"dark"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(legacy, "projects.json"), []byte(`{"projects":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(legacy, "open-tasks.json"), []byte(`["t1"]`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(legacy, "saves", "t1.save.json"), []byte(`{"taskId":"t1"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(legacy, "daemon.json"), []byte(`{"pid":999}`), 0o600); err != nil {
		t.Fatal(err)
	}

	paths := ResolveSurfaceHome("")
	if err := MigrateLegacyHome(paths); err != nil {
		t.Fatalf("MigrateLegacyHome failed: %v", err)
	}

	gotSettings, err := os.ReadFile(paths.SettingsFile)
	if err != nil || string(gotSettings) != `{"theme":"dark"}` {
		t.Fatalf("migrated settings = (%q, %v)", string(gotSettings), err)
	}
	gotOpen, err := os.ReadFile(paths.OpenTasksFile)
	if err != nil || string(gotOpen) != `["t1"]` {
		t.Fatalf("migrated open tasks = (%q, %v)", string(gotOpen), err)
	}
	gotSave, err := os.ReadFile(filepath.Join(paths.SavesDir, "t1.save.json"))
	if err != nil || string(gotSave) != `{"taskId":"t1"}` {
		t.Fatalf("migrated save = (%q, %v)", string(gotSave), err)
	}
	if _, err := os.Stat(paths.DaemonFile); !os.IsNotExist(err) {
		t.Fatalf("ephemeral daemon.json should not be migrated")
	}

	// Idempotent: second call does not overwrite newer files in ~/.babavoss
	if err := os.WriteFile(paths.SettingsFile, []byte(`{"theme":"light"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := MigrateLegacyHome(paths); err != nil {
		t.Fatalf("second MigrateLegacyHome failed: %v", err)
	}
	gotAfter, _ := os.ReadFile(paths.SettingsFile)
	if string(gotAfter) != `{"theme":"light"}` {
		t.Fatalf("expected idempotent migration, got %q", string(gotAfter))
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
