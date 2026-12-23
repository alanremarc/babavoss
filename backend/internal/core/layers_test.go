// Tests for merging the settings layers.
package core

import (
	"math"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestMergeSettingsLayers(t *testing.T) {
	modeDark := contracts.AppearanceDark
	themeOcean := contracts.ThemeOcean
	themeAbs := contracts.ThemeAbsolutely
	scale105 := 1.05
	scale115 := 1.15
	hue210 := 210.0

	merged := MergeSettingsLayers(
		contracts.SettingsLayers{
			Person: contracts.StudioSettingsPatch{Mode: &modeDark, Theme: &themeOcean, Scale: &scale105},
			Home:   &contracts.StudioSettingsPatch{Theme: &themeAbs, Hue: &hue210},
			Local:  &contracts.StudioSettingsPatch{Scale: &scale115},
		},
		contracts.LayerFiles{
			Person: "/home/u/.program/settings.json",
			Home:   "/repo/.baba/settings.json",
			Local:  "/repo/.baba/settings.local.json",
		},
	)

	if merged.Effective.Mode != contracts.AppearanceDark {
		t.Fatalf("mode = %q, want dark", merged.Effective.Mode)
	}
	if merged.Effective.Theme != contracts.ThemeAbsolutely {
		t.Fatalf("theme = %q, want absolutely", merged.Effective.Theme)
	}
	if merged.Effective.Hue != 210 {
		t.Fatalf("hue = %v, want 210", merged.Effective.Hue)
	}
	if merged.Effective.Scale != 1.15 {
		t.Fatalf("scale = %v, want 1.15", merged.Effective.Scale)
	}
	if merged.Effective.Side != contracts.RailLeft {
		t.Fatalf("side = %q, want left", merged.Effective.Side)
	}

	if merged.Origins[contracts.SettingKeyMode] != contracts.OriginPerson ||
		merged.Origins[contracts.SettingKeyTheme] != contracts.OriginHome ||
		merged.Origins[contracts.SettingKeyHue] != contracts.OriginHome ||
		merged.Origins[contracts.SettingKeyScale] != contracts.OriginLocal ||
		merged.Origins[contracts.SettingKeySide] != contracts.OriginDefault {
		t.Fatalf("unexpected origins: %+v", merged.Origins)
	}
}

func TestSanitizeSettingsPatch(t *testing.T) {
	negHue := -30.0
	overTint := 150.0
	lowScale := 0.5
	nanVal := math.NaN()
	badMode := contracts.AppearanceMode("neon")

	sanitized := SanitizeSettingsPatch(&contracts.StudioSettingsPatch{
		Mode:  &badMode,
		Hue:   &negHue,
		Tint:  &overTint,
		Vivid: &nanVal,
		Scale: &lowScale,
	})
	if sanitized.Mode != nil {
		t.Fatalf("expected invalid mode dropped")
	}
	if sanitized.Hue == nil || *sanitized.Hue != 330 {
		t.Fatalf("expected wrapped hue 330, got %v", sanitized.Hue)
	}
	if sanitized.Tint == nil || *sanitized.Tint != 100 {
		t.Fatalf("expected clamped tint 100, got %v", sanitized.Tint)
	}
	if sanitized.Vivid != nil {
		t.Fatalf("expected NaN vivid dropped")
	}
	if sanitized.Scale == nil || *sanitized.Scale != 0.85 {
		t.Fatalf("expected clamped scale 0.85, got %v", sanitized.Scale)
	}
}

func TestMergeAuditSettingsLayers(t *testing.T) {
	maxPerson := 12000.0
	maxProj := 6000.0
	slowProj := 180.0
	disabled := false

	merged := MergeAuditSettingsLayers(
		contracts.AuditSettingsLayers{
			Person: contracts.AuditSettingsPatch{Thresholds: &contracts.DiagnosticThresholdsPatch{MaxViewBytes: &maxPerson}},
			Home:   &contracts.AuditSettingsPatch{Thresholds: &contracts.DiagnosticThresholdsPatch{MaxViewBytes: &maxProj, SlowViewMs: &slowProj}},
			Local:  &contracts.AuditSettingsPatch{Enabled: &disabled},
		},
		contracts.LayerFiles{
			Person: "/home/u/.program/audit.json",
			Home:   "/repo/.baba/audit.json",
			Local:  "/repo/.baba/audit.local.json",
		},
	)

	if merged.Effective.Enabled != false || merged.Origins.Enabled != contracts.OriginLocal {
		t.Fatalf("unexpected enabled=%v origin=%q", merged.Effective.Enabled, merged.Origins.Enabled)
	}
	if merged.Effective.Thresholds.MaxViewBytes != 6000 || merged.Origins.Thresholds["maxViewBytes"] != contracts.OriginHome {
		t.Fatalf("unexpected maxViewBytes=%d origin=%q", merged.Effective.Thresholds.MaxViewBytes, merged.Origins.Thresholds["maxViewBytes"])
	}
	if merged.Effective.Thresholds.SlowViewMs != 180 || merged.Origins.Thresholds["slowViewMs"] != contracts.OriginHome {
		t.Fatalf("unexpected slowViewMs=%d origin=%q", merged.Effective.Thresholds.SlowViewMs, merged.Origins.Thresholds["slowViewMs"])
	}
	if merged.Origins.Thresholds["refusalLoopCount"] != contracts.OriginDefault {
		t.Fatalf("expected default origin for refusalLoopCount, got %q", merged.Origins.Thresholds["refusalLoopCount"])
	}
}

func TestMergeSkillSettingsLayers(t *testing.T) {
	person := map[string]any{
		"defaultBase": "main",
		"expandTrace": false,
		"tags":        []string{"a"},
		"dropped":     nil,
	}
	home := map[string]any{
		"defaultBase":       "develop",
		"readerLineNumbers": false,
	}
	local := map[string]any{
		"expandTrace": true,
	}

	merged := MergeSkillSettingsLayers(
		"explorer",
		contracts.SkillSettingsLayers{Person: person, Home: home, Local: local},
		contracts.LayerFiles{
			Person: "/home/u/.program/settings.json",
			Home:   "/repo/.baba/settings.json",
			Local:  "/repo/.baba/settings.local.json",
		},
	)

	if merged.Skill != "explorer" {
		t.Fatalf("unexpected skill %q", merged.Skill)
	}
	if merged.Effective["defaultBase"] != "develop" || merged.Origins["defaultBase"] != contracts.OriginHome {
		t.Fatalf("unexpected defaultBase=%v origin=%q", merged.Effective["defaultBase"], merged.Origins["defaultBase"])
	}
	if merged.Effective["expandTrace"] != true || merged.Origins["expandTrace"] != contracts.OriginLocal {
		t.Fatalf("unexpected expandTrace=%v origin=%q", merged.Effective["expandTrace"], merged.Origins["expandTrace"])
	}
	if merged.Effective["readerLineNumbers"] != false || merged.Origins["readerLineNumbers"] != contracts.OriginHome {
		t.Fatalf("unexpected readerLineNumbers=%v origin=%q", merged.Effective["readerLineNumbers"], merged.Origins["readerLineNumbers"])
	}
	if _, exists := merged.Effective["dropped"]; exists {
		t.Fatalf("expected nil value to be omitted from effective map")
	}

	// Mutating inputs after merge must not affect the merged settings.
	person["tags"].([]string)[0] = "mutated"
	if got := merged.Effective["tags"].([]any)[0]; got != "a" {
		t.Fatalf("expected cloned slice value 'a', got %v", got)
	}
}

func TestTheBarShowsUntilALayerHidesIt(t *testing.T) {
	hidden := false
	held := PatchSettings(contracts.StudioSettingsPatch{}, contracts.StudioSettingsPatch{Bar: &hidden})
	if held.Bar == nil || *held.Bar {
		t.Fatalf("held %+v", held)
	}
	if merged := MergeSettingsLayers(contracts.SettingsLayers{Person: held}, contracts.LayerFiles{}); merged.Effective.Bar || merged.Origins[contracts.SettingKeyBar] != contracts.OriginPerson {
		t.Fatalf("merged %+v", merged)
	}
	reset := ResetSettings(held, []contracts.StudioSettingKey{contracts.SettingKeyBar})
	if merged := MergeSettingsLayers(contracts.SettingsLayers{Person: reset}, contracts.LayerFiles{}); !merged.Effective.Bar {
		t.Fatal("the bar stays hidden after a reset")
	}
}
