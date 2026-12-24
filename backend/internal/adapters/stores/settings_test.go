// Tests for what the person set for Studio, for skills, and for the audit.
package stores

import (
	"context"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func ptr[T any](v T) *T { return &v }

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

// effective returns the settings that count.
func effective(t *testing.T, settings *FileSettingsStore) contracts.StudioSettings {
	t.Helper()
	set, err := settings.Load(context.Background())
	must(t, err)
	return core.OverlaySettings(contracts.DefaultStudioSettings, set)
}

func isGone(path string) bool {
	_, err := os.Stat(path)
	return os.IsNotExist(err)
}

func TestSettingsStoreClampingAndPersistence(t *testing.T) {
	settings := NewFileSettingsStore(ResolveDataDir(t.TempDir()))
	if initial := effective(t, settings); !reflect.DeepEqual(initial, contracts.DefaultStudioSettings) {
		t.Fatalf("unexpected default settings: %+v", initial)
	}
	must(t, settings.Patch(context.Background(), contracts.StudioSettingsPatch{
		Mode:  ptr(contracts.AppearanceDark),
		Theme: ptr(contracts.ThemeOcean),
		Hue:   ptr(595.0),
		Tint:  ptr(140.0),
		Vivid: ptr(-20.0),
		Side:  ptr(contracts.RailRight),
		Scale: ptr(2.0),
	}))
	want := contracts.DefaultStudioSettings
	want.Mode, want.Theme, want.Side = contracts.AppearanceDark, contracts.ThemeOcean, contracts.RailRight
	want.Hue, want.Tint, want.Vivid, want.Scale = 235, 100, 0, 1.25
	if updated := effective(t, settings); !reflect.DeepEqual(updated, want) {
		t.Fatalf("settings = %+v, want %+v", updated, want)
	}
}

func TestResetDropsKeysAndRemovesAnEmptyFile(t *testing.T) {
	ctx, paths := context.Background(), ResolveDataDir(t.TempDir())
	settings := NewFileSettingsStore(paths)
	must(t, settings.Patch(ctx, contracts.StudioSettingsPatch{Mode: ptr(contracts.AppearanceDark), Theme: ptr(contracts.ThemeOcean)}))

	must(t, settings.Reset(ctx, []contracts.StudioSettingKey{contracts.SettingKeyMode}))
	if set, err := settings.Load(ctx); err != nil || set.Mode != nil || set.Theme == nil || *set.Theme != contracts.ThemeOcean {
		t.Fatalf("after one key was reset: %+v, %v", set, err)
	}
	must(t, settings.Reset(ctx, nil))
	if !isGone(paths.SettingsFile) {
		t.Fatal("settings.json stays with nothing in it")
	}
}

func TestSkillSettingsLieBesideStudios(t *testing.T) {
	ctx, paths := context.Background(), ResolveDataDir(t.TempDir())
	settings := NewFileSettingsStore(paths)
	must(t, settings.Patch(ctx, contracts.StudioSettingsPatch{Theme: ptr(contracts.ThemeOcean)}))
	must(t, settings.PatchSkill(ctx, "explorer", map[string]any{"defaultBase": "main", "expandTrace": false}))

	must(t, settings.Reset(ctx, nil))
	want := map[string]any{"defaultBase": "main", "expandTrace": false}
	if set, err := settings.LoadSkill(ctx, "explorer"); err != nil || !reflect.DeepEqual(set, want) {
		t.Fatalf("a reset of Studio's settings changed the skill's: %v, %v", set, err)
	}

	must(t, settings.PatchSkill(ctx, "explorer", map[string]any{"expandTrace": nil}))
	if set, _ := settings.LoadSkill(ctx, "explorer"); !reflect.DeepEqual(set, map[string]any{"defaultBase": "main"}) {
		t.Fatalf("a nil value must drop its key: %v", set)
	}
	must(t, settings.ResetSkill(ctx, "explorer", nil))
	if !isGone(paths.SettingsFile) {
		t.Fatal("settings.json stays with nothing in it")
	}
	if err := settings.PatchSkill(ctx, "../x", want); err == nil {
		t.Fatal("a name that is no slug was accepted")
	}
}

func TestAuditSettingsArePatchedAndReset(t *testing.T) {
	ctx, dataDir := context.Background(), t.TempDir()
	audit := NewFileAuditSettingsStore(ResolveDataDir(dataDir))
	if want := filepath.Join(dataDir, "config", "audit.json"); audit.File() != want {
		t.Fatalf("file = %q, want %q", audit.File(), want)
	}
	must(t, audit.Patch(ctx, contracts.AuditSettingsPatch{
		Enabled:    ptr(false),
		Thresholds: &contracts.DiagnosticThresholdsPatch{SlowViewMs: ptr(120.0)},
	}))
	must(t, audit.Patch(ctx, contracts.AuditSettingsPatch{Thresholds: &contracts.DiagnosticThresholdsPatch{SlowActMs: ptr(250.0)}}))

	set, err := audit.Load(ctx)
	must(t, err)
	if got := core.EffectiveAuditSettings(set); got.Enabled || got.Thresholds.SlowViewMs != 120 || got.Thresholds.SlowActMs != 250 {
		t.Fatalf("a change must leave the values it does not name: %+v", got)
	}
	must(t, audit.Reset(ctx))
	if set, err := audit.Load(ctx); err != nil || set != (contracts.AuditSettingsPatch{}) {
		t.Fatalf("reset left %+v, %v", set, err)
	}
}

func TestCallControlsPersistAndUnknownKeysAreIgnored(t *testing.T) {
	ctx, paths := context.Background(), ResolveDataDir(t.TempDir())
	settings := NewFileSettingsStore(paths)
	putFile(t, paths.SettingsFile, `{"schemaVersion":1,"unknown":"strict","mode":"dark"}`)
	if loaded, err := settings.Load(ctx); err != nil || loaded.Mode == nil || *loaded.Mode != contracts.AppearanceDark {
		t.Fatalf("settings with an unknown key must still load: %+v, %v", loaded, err)
	}

	for label, control := range map[string]contracts.CallControl{"Post": contracts.CallControlOff, "Build": contracts.CallAsk} {
		must(t, settings.Patch(ctx, contracts.StudioSettingsPatch{
			Calls: &contracts.CallControls{Labels: map[string]contracts.CallRule{label: {Agent: control}}},
		}))
	}
	set, _ := settings.Load(ctx)
	if set.Calls == nil || set.Calls.Labels["Post"].Agent != contracts.CallControlOff || set.Calls.Labels["Build"].Agent != contracts.CallAsk {
		t.Fatalf("one rule must not replace another: %+v", set.Calls)
	}
	must(t, settings.Reset(ctx, []contracts.StudioSettingKey{contracts.SettingKeyCalls}))
	if set, _ = settings.Load(ctx); set.Calls != nil {
		t.Fatalf("reset left %+v", set.Calls)
	}
}
