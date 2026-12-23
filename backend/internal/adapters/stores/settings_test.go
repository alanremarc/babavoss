// Tests for the settings of Studio, of skills, and of the audit, in their layers.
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

func f64Ptr(v float64) *float64 { return &v }

func boolPtr(v bool) *bool { return &v }

// loadPerson returns the settings of the person, with the defaults where they set none.
func loadPerson(settings *FileSettingsStore) (contracts.StudioSettings, error) {
	person, err := settings.LoadLayer(context.Background(), contracts.LayerPerson, "")
	return core.OverlaySettings(contracts.DefaultStudioSettings, person), err
}

func TestSettingsStoreClampingAndPersistence(t *testing.T) {
	ctx := context.Background()
	paths := ResolveDataDir(t.TempDir())
	settings := NewFileSettingsStore(paths)

	initial, err := loadPerson(settings)
	if err != nil {
		t.Fatalf("settings.Load failed: %v", err)
	}
	if initial.Mode != contracts.AppearanceSystem || initial.Theme != contracts.ThemeNeutral || initial.Scale != 1 {
		t.Fatalf("unexpected default settings: %+v", initial)
	}

	mode := contracts.AppearanceDark
	theme := contracts.ThemeOcean
	side := contracts.RailRight
	if _, err := settings.PatchLayer(ctx, contracts.LayerPerson, contracts.StudioSettingsPatch{
		Mode:  &mode,
		Theme: &theme,
		Hue:   f64Ptr(595),
		Tint:  f64Ptr(140),
		Vivid: f64Ptr(-20),
		Side:  &side,
		Scale: f64Ptr(2),
	}, ""); err != nil {
		t.Fatalf("settings.PatchLayer failed: %v", err)
	}
	updated, err := loadPerson(settings)
	if err != nil {
		t.Fatalf("settings.Load failed: %v", err)
	}
	if updated.Mode != contracts.AppearanceDark ||
		updated.Theme != contracts.ThemeOcean ||
		updated.Hue != 235 ||
		updated.Tint != 100 ||
		updated.Vivid != 0 ||
		updated.Side != contracts.RailRight ||
		updated.Scale != 1.25 {
		t.Fatalf("unexpected clamped settings: %+v", updated)
	}
}

func TestLayeredSettingsAndAuditConfig(t *testing.T) {
	ctx := context.Background()
	dataDir := t.TempDir()
	home := t.TempDir()
	paths := ResolveDataDir(dataDir)

	settings := NewFileSettingsStore(paths)
	auditSettings := NewFileAuditSettingsStore(paths)

	// 1. Layered settings: person -> .baba/settings.json -> .baba/settings.local.json
	dark := contracts.AppearanceDark
	ocean := contracts.ThemeOcean
	absolutely := contracts.ThemeAbsolutely
	if _, err := settings.PatchLayer(ctx, contracts.LayerPerson, contracts.StudioSettingsPatch{
		Mode:  &dark,
		Theme: &ocean,
	}, ""); err != nil {
		t.Fatalf("settings.PatchLayer person failed: %v", err)
	}
	if _, err := settings.PatchLayer(ctx, contracts.LayerHome, contracts.StudioSettingsPatch{
		Theme: &absolutely,
	}, home); err != nil {
		t.Fatalf("settings.PatchLayer home failed: %v", err)
	}
	if _, err := settings.PatchLayer(ctx, contracts.LayerLocal, contracts.StudioSettingsPatch{
		Scale: f64Ptr(1.15),
	}, home); err != nil {
		t.Fatalf("settings.PatchLayer local failed: %v", err)
	}

	personSettingsLayer, _ := settings.LoadLayer(ctx, contracts.LayerPerson, "")
	homeSettingsLayer, _ := settings.LoadLayer(ctx, contracts.LayerHome, home)
	localSettingsLayer, _ := settings.LoadLayer(ctx, contracts.LayerLocal, home)

	merged := core.MergeSettingsLayers(contracts.SettingsLayers{
		Person: personSettingsLayer,
		Home:   &homeSettingsLayer,
		Local:  &localSettingsLayer,
	}, settings.LayerFiles(home))

	if merged.Effective.Mode != contracts.AppearanceDark || merged.Origins[contracts.SettingKeyMode] != contracts.OriginPerson {
		t.Fatalf("mode mismatch: effective=%q origin=%q", merged.Effective.Mode, merged.Origins[contracts.SettingKeyMode])
	}
	if merged.Effective.Theme != contracts.ThemeAbsolutely || merged.Origins[contracts.SettingKeyTheme] != contracts.OriginHome {
		t.Fatalf("theme mismatch: effective=%q origin=%q", merged.Effective.Theme, merged.Origins[contracts.SettingKeyTheme])
	}
	if merged.Effective.Scale != 1.15 || merged.Origins[contracts.SettingKeyScale] != contracts.OriginLocal {
		t.Fatalf("scale mismatch: effective=%v origin=%q", merged.Effective.Scale, merged.Origins[contracts.SettingKeyScale])
	}

	// Reset local layer -> removes .baba/settings.local.json, scale falls back to default (1), theme stays home
	if _, err := settings.ResetLayer(ctx, contracts.LayerLocal, nil, home); err != nil {
		t.Fatalf("settings.ResetLayer local failed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(home, ".baba", "settings.local.json")); !os.IsNotExist(err) {
		t.Fatalf("expected .baba/settings.local.json to be removed after reset")
	}
	localAfterSettingsReset, _ := settings.LoadLayer(ctx, contracts.LayerLocal, home)
	mergedAfterReset := core.MergeSettingsLayers(contracts.SettingsLayers{
		Person: personSettingsLayer,
		Home:   &homeSettingsLayer,
		Local:  &localAfterSettingsReset,
	}, settings.LayerFiles(home))
	if mergedAfterReset.Effective.Scale != 1 || mergedAfterReset.Origins[contracts.SettingKeyScale] != contracts.OriginDefault {
		t.Fatalf("scale after reset mismatch: effective=%v origin=%q", mergedAfterReset.Effective.Scale, mergedAfterReset.Origins[contracts.SettingKeyScale])
	}
	if mergedAfterReset.Effective.Theme != contracts.ThemeAbsolutely {
		t.Fatalf("theme after local reset = %q, want absolutely", mergedAfterReset.Effective.Theme)
	}

	// Partial key reset on home layer removes file once empty
	if _, err := settings.ResetLayer(ctx, contracts.LayerHome, []contracts.StudioSettingKey{contracts.SettingKeyTheme}, home); err != nil {
		t.Fatalf("settings.ResetLayer partial home failed: %v", err)
	}
	if _, err := os.Stat(filepath.Join(home, ".baba", "settings.json")); !os.IsNotExist(err) {
		t.Fatalf("expected empty .baba/settings.json to be removed")
	}

	// Partial & full key reset on person layer keeps layer sparse and removes file when empty
	if _, err := settings.ResetLayer(ctx, contracts.LayerPerson, []contracts.StudioSettingKey{contracts.SettingKeyMode}, ""); err != nil {
		t.Fatalf("settings.ResetLayer partial person failed: %v", err)
	}
	personLayerAfterPartial, _ := settings.LoadLayer(ctx, contracts.LayerPerson, "")
	if personLayerAfterPartial.Mode != nil || personLayerAfterPartial.Theme == nil || *personLayerAfterPartial.Theme != contracts.ThemeOcean {
		t.Fatalf("unexpected sparse person layer after partial reset: %+v", personLayerAfterPartial)
	}
	personAfterPartial, _ := loadPerson(settings)
	if personAfterPartial.Mode != contracts.AppearanceSystem || personAfterPartial.Theme != contracts.ThemeOcean {
		t.Fatalf("unexpected person settings after partial reset: %+v", personAfterPartial)
	}
	if _, err := settings.ResetLayer(ctx, contracts.LayerPerson, nil, ""); err != nil {
		t.Fatalf("settings.ResetLayer full person failed: %v", err)
	}
	if _, err := os.Stat(paths.SettingsFile); !os.IsNotExist(err) {
		t.Fatalf("expected person settings.json to be removed after full reset")
	}
	personAfterFull, _ := loadPerson(settings)
	if !reflect.DeepEqual(personAfterFull, contracts.DefaultStudioSettings) {
		t.Fatalf("expected DefaultStudioSettings after full person reset, got %+v", personAfterFull)
	}

	// 2b. Per-skill settings coexist with Studio settings and follow person -> home -> local layering
	if _, err := settings.PatchLayer(ctx, contracts.LayerPerson, contracts.StudioSettingsPatch{Theme: &ocean}, ""); err != nil {
		t.Fatalf("PatchLayer person theme: %v", err)
	}
	if _, err := settings.PatchSkillLayer(ctx, "explorer", contracts.LayerPerson, map[string]any{
		"defaultBase": "main",
		"expandTrace": false,
	}, ""); err != nil {
		t.Fatalf("PatchSkillLayer person: %v", err)
	}
	if _, err := settings.PatchSkillLayer(ctx, "explorer", contracts.LayerHome, map[string]any{
		"defaultBase": "develop",
	}, home); err != nil {
		t.Fatalf("PatchSkillLayer home: %v", err)
	}
	if _, err := settings.PatchSkillLayer(ctx, "explorer", contracts.LayerLocal, map[string]any{
		"expandTrace": true,
	}, home); err != nil {
		t.Fatalf("PatchSkillLayer local: %v", err)
	}

	// Resetting Studio settings on person layer must preserve skills section and keep settings.json
	if _, err := settings.ResetLayer(ctx, contracts.LayerPerson, nil, ""); err != nil {
		t.Fatalf("ResetLayer person should preserve skills: %v", err)
	}
	if _, err := os.Stat(paths.SettingsFile); err != nil {
		t.Fatalf("expected settings.json to remain while skill settings exist: %v", err)
	}
	loadedForPerson, err := settings.LoadSkillLayer(ctx, "explorer", contracts.LayerPerson, "")
	if err != nil || loadedForPerson["defaultBase"] != "main" {
		t.Fatalf("expected person skill setting preserved, got (%v, %v)", loadedForPerson, err)
	}
	// Null value removes key; full reset removes file when empty
	if _, err := settings.PatchSkillLayer(ctx, "explorer", contracts.LayerLocal, map[string]any{"expandTrace": nil}, home); err != nil {
		t.Fatalf("PatchSkillLayer nil delete: %v", err)
	}
	if _, err := os.Stat(filepath.Join(home, ".baba", "settings.local.json")); !os.IsNotExist(err) {
		t.Fatalf("expected empty .baba/settings.local.json to be removed after deleting last skill key")
	}
	if _, err := settings.ResetSkillLayer(ctx, "explorer", contracts.LayerHome, nil, home); err != nil {
		t.Fatalf("ResetSkillLayer home: %v", err)
	}
	if _, err := os.Stat(filepath.Join(home, ".baba", "settings.json")); !os.IsNotExist(err) {
		t.Fatalf("expected empty .baba/settings.json to be removed")
	}
	if _, err := settings.ResetSkillLayer(ctx, "explorer", contracts.LayerPerson, nil, ""); err != nil {
		t.Fatalf("ResetSkillLayer person: %v", err)
	}
	if _, err := os.Stat(paths.SettingsFile); !os.IsNotExist(err) {
		t.Fatalf("expected empty person settings.json to be removed")
	}

	// 2. Layered audit settings: person (config/audit.json), home (.baba/audit.json), local (.baba/audit.local.json)
	auditFiles := auditSettings.LayerFiles(home)
	if auditFiles.Person != filepath.Join(dataDir, "config", "audit.json") ||
		auditFiles.Home != filepath.Join(home, ".baba", "audit.json") ||
		auditFiles.Local != filepath.Join(home, ".baba", "audit.local.json") {
		t.Fatalf("unexpected audit LayerFiles: %+v", auditFiles)
	}

	if _, err := auditSettings.PatchLayer(ctx, contracts.LayerHome, contracts.AuditSettingsPatch{
		Thresholds: &contracts.DiagnosticThresholdsPatch{MaxViewBytes: f64Ptr(5000)},
	}, home); err != nil {
		t.Fatalf("auditSettings.PatchLayer home failed: %v", err)
	}
	if _, err := auditSettings.PatchLayer(ctx, contracts.LayerLocal, contracts.AuditSettingsPatch{
		Enabled:    boolPtr(true),
		Thresholds: &contracts.DiagnosticThresholdsPatch{SlowViewMs: f64Ptr(120)},
	}, home); err != nil {
		t.Fatalf("auditSettings.PatchLayer local failed: %v", err)
	}
	// Second patch to local preserves SlowViewMs while adding SlowActMs
	if _, err := auditSettings.PatchLayer(ctx, contracts.LayerLocal, contracts.AuditSettingsPatch{
		Thresholds: &contracts.DiagnosticThresholdsPatch{SlowActMs: f64Ptr(250)},
	}, home); err != nil {
		t.Fatalf("auditSettings.PatchLayer local second failed: %v", err)
	}

	personAudit, _ := auditSettings.LoadLayer(ctx, contracts.LayerPerson, "")
	homeAudit, _ := auditSettings.LoadLayer(ctx, contracts.LayerHome, home)
	localAudit, _ := auditSettings.LoadLayer(ctx, contracts.LayerLocal, home)

	mergedAudit := core.MergeAuditSettingsLayers(contracts.AuditSettingsLayers{
		Person: personAudit,
		Home:   &homeAudit,
		Local:  &localAudit,
	}, auditFiles)

	if mergedAudit.Effective.Thresholds.MaxViewBytes != 5000 || mergedAudit.Origins.Thresholds["maxViewBytes"] != contracts.OriginHome {
		t.Fatalf("maxViewBytes mismatch: %+v / %+v", mergedAudit.Effective.Thresholds, mergedAudit.Origins.Thresholds)
	}
	if mergedAudit.Effective.Thresholds.SlowViewMs != 120 || mergedAudit.Origins.Thresholds["slowViewMs"] != contracts.OriginLocal {
		t.Fatalf("slowViewMs mismatch: %+v / %+v", mergedAudit.Effective.Thresholds, mergedAudit.Origins.Thresholds)
	}
	if mergedAudit.Effective.Thresholds.SlowActMs != 250 || mergedAudit.Origins.Thresholds["slowActMs"] != contracts.OriginLocal {
		t.Fatalf("slowActMs mismatch: %+v / %+v", mergedAudit.Effective.Thresholds, mergedAudit.Origins.Thresholds)
	}

	if _, err := auditSettings.ResetLayer(ctx, contracts.LayerLocal, home); err != nil {
		t.Fatalf("auditSettings.ResetLayer local failed: %v", err)
	}
	localAuditAfterReset, _ := auditSettings.LoadLayer(ctx, contracts.LayerLocal, home)
	if localAuditAfterReset.Enabled != nil || localAuditAfterReset.Thresholds != nil {
		t.Fatalf("expected empty local audit patch after reset, got %+v", localAuditAfterReset)
	}
}

func TestCallControlsPersistAndUnknownKeysAreIgnored(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	settings := NewFileSettingsStore(ResolveDataDir(t.TempDir()))
	file := filepath.Join(home, ".baba", "settings.json")
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(`{"schemaVersion":1,"unknown":"strict","mode":"dark"}`), 0o644); err != nil {
		t.Fatal(err)
	}

	loaded, err := settings.LoadLayer(ctx, contracts.LayerHome, home)
	if err != nil || loaded.Mode == nil || *loaded.Mode != contracts.AppearanceDark {
		t.Fatalf("settings with an unknown key must still load: %+v, %v", loaded, err)
	}

	rule := func(label string, control contracts.CallControl) contracts.StudioSettingsPatch {
		return contracts.StudioSettingsPatch{Calls: &contracts.CallControls{Labels: map[string]contracts.CallRule{label: {Agent: control}}}}
	}
	for label, control := range map[string]contracts.CallControl{"Post": contracts.CallControlOff, "Build": contracts.CallAsk} {
		if _, err := settings.PatchLayer(ctx, contracts.LayerLocal, rule(label, control), home); err != nil {
			t.Fatal(err)
		}
	}
	local, _ := settings.LoadLayer(ctx, contracts.LayerLocal, home)
	if local.Calls == nil || local.Calls.Labels["Post"].Agent != contracts.CallControlOff || local.Calls.Labels["Build"].Agent != contracts.CallAsk {
		t.Fatalf("one rule must not replace another: %+v", local.Calls)
	}
	if _, err := settings.ResetLayer(ctx, contracts.LayerLocal, []contracts.StudioSettingKey{contracts.SettingKeyCalls}, home); err != nil {
		t.Fatal(err)
	}
	if local, _ = settings.LoadLayer(ctx, contracts.LayerLocal, home); local.Calls != nil {
		t.Fatalf("reset left %+v", local.Calls)
	}
}
