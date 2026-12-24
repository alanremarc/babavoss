// Unit tests for data folder path resolution, voss port parsing, and atomic file writes.
package stores

import (
	"path/filepath"
	"reflect"
	"testing"
)

func TestResolveDataDirOverrideAndEnv(t *testing.T) {
	fakeHome := t.TempDir()
	t.Setenv("HOME", fakeHome)
	t.Setenv("BABAVOSS_DATA", "")

	// Default dataDir (~/.babavoss)
	def := ResolveDataDir("")
	wantRoot := filepath.Join(fakeHome, ".babavoss")
	if def.Root != wantRoot {
		t.Fatalf("default Root = %q, want %q", def.Root, wantRoot)
	}
	wantGlobals := []string{
		filepath.Join(fakeHome, ".agents", "skills"),
		filepath.Join(fakeHome, ".claude", "skills"),
	}
	if !reflect.DeepEqual(def.GlobalSkillDirs, wantGlobals) {
		t.Fatalf("default GlobalSkillDirs = %v, want %v", def.GlobalSkillDirs, wantGlobals)
	}
	if def.AuditSettingsFile != filepath.Join(wantRoot, "config", "audit.json") {
		t.Fatalf("AuditSettingsFile = %q, want %q", def.AuditSettingsFile, filepath.Join(wantRoot, "config", "audit.json"))
	}

	// BABAVOSS_DATA names another folder
	envRoot := filepath.Join(t.TempDir(), "custom-data")
	t.Setenv("BABAVOSS_DATA", envRoot)
	fromEnv := ResolveDataDir("")
	if fromEnv.Root != envRoot {
		t.Fatalf("BABAVOSS_DATA Root = %q, want %q", fromEnv.Root, envRoot)
	}
	if !reflect.DeepEqual(fromEnv.GlobalSkillDirs, wantGlobals) { // a person has their skills wherever the data folder is
		t.Fatalf("with another data folder GlobalSkillDirs = %v, want %v", fromEnv.GlobalSkillDirs, wantGlobals)
	}

	// Explicit override takes precedence over BABAVOSS_DATA
	explicitRoot := filepath.Join(t.TempDir(), "explicit-data")
	fromExplicit := ResolveDataDir(explicitRoot)
	if fromExplicit.Root != explicitRoot {
		t.Fatalf("explicit Root = %q, want %q", fromExplicit.Root, explicitRoot)
	}
	if fromExplicit.VossFile != filepath.Join(explicitRoot, "runtime", "voss.json") ||
		fromExplicit.VossLogFile != filepath.Join(explicitRoot, "runtime", "voss.log") ||
		fromExplicit.SettingsFile != filepath.Join(explicitRoot, "config", "settings.json") ||
		fromExplicit.AuditSettingsFile != filepath.Join(explicitRoot, "config", "audit.json") ||
		fromExplicit.OpenBabasFile != filepath.Join(explicitRoot, "state", "open.json") ||
		fromExplicit.BabasDir != filepath.Join(explicitRoot, "babas") ||
		fromExplicit.JournalFile != filepath.Join(explicitRoot, "state", "journal.json") {
		t.Fatalf("unexpected resolved paths: %+v", fromExplicit)
	}
}

func TestResolveVossPort(t *testing.T) {
	t.Setenv("BABAVOSS_PORT", "")
	if got := ResolveVossPort(nil); got != 7777 {
		t.Fatalf("default port = %d, want 7777", got)
	}

	t.Setenv("BABAVOSS_PORT", "0")
	if got := ResolveVossPort(nil); got != 0 {
		t.Fatalf("BABAVOSS_PORT=0 -> %d, want 0", got)
	}

	t.Setenv("BABAVOSS_PORT", "8222")
	if got := ResolveVossPort(nil); got != 8222 {
		t.Fatalf("BABAVOSS_PORT=8222 -> %d, want 8222", got)
	}

	override := 9999
	if got := ResolveVossPort(&override); got != 9999 {
		t.Fatalf("override port = %d, want 9999", got)
	}

	for _, bad := range []string{"-1", "65536", "abc", "8080.5", "  "} {
		t.Setenv("BABAVOSS_PORT", bad)
		if got := ResolveVossPort(nil); got != 7777 {
			t.Fatalf("BABAVOSS_PORT=%q -> %d, want fallback 7777", bad, got)
		}
	}
}
