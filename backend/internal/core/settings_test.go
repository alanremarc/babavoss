// Tests for the rules of settings.
package core

import (
	"math"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestOverlaySettingsKeepsWhatIsNotSet(t *testing.T) {
	dark, scale := contracts.AppearanceDark, 1.15
	got := OverlaySettings(contracts.DefaultStudioSettings, contracts.StudioSettingsPatch{Mode: &dark, Scale: &scale})
	if got.Mode != dark || got.Scale != scale || got.Side != contracts.RailLeft || got.Theme != contracts.ThemeNeutral {
		t.Fatalf("settings = %+v", got)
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

func TestEffectiveAuditSettings(t *testing.T) {
	disabled, bytes, wrong := false, 6000.4, -1.0
	got := EffectiveAuditSettings(contracts.AuditSettingsPatch{
		Enabled:    &disabled,
		Thresholds: &contracts.DiagnosticThresholdsPatch{MaxViewBytes: &bytes, SlowViewMs: &wrong},
	})
	want := defaultDiagnosticThresholds
	want.MaxViewBytes = 6000
	if got.Enabled || got.Thresholds != want {
		t.Fatalf("audit settings = %+v, want off with %+v", got, want)
	}
	if !EffectiveAuditSettings(contracts.AuditSettingsPatch{}).Enabled {
		t.Fatal("recording must be on by default")
	}
}

func TestPatchSkillSettings(t *testing.T) {
	tags := []string{"a"}
	got := PatchSkillSettings(map[string]any{"base": "main", "tags": tags, "old": 1}, map[string]any{"base": "develop", "old": nil})
	if _, kept := got["old"]; kept || got["base"] != "develop" {
		t.Fatalf("patched = %v", got)
	}
	tags[0] = "changed" // what was held must not change with its source
	if first := got["tags"].([]any)[0]; first != "a" {
		t.Fatalf("tags = %v", first)
	}
}

func TestTheBarShowsUntilThePersonHidesIt(t *testing.T) {
	hidden := false
	held := PatchSettings(contracts.StudioSettingsPatch{}, contracts.StudioSettingsPatch{Bar: &hidden})
	if held.Bar == nil || *held.Bar {
		t.Fatalf("held %+v", held)
	}
	if OverlaySettings(contracts.DefaultStudioSettings, held).Bar {
		t.Fatal("the bar shows though it is hidden")
	}
	reset := ResetSettings(held, []contracts.StudioSettingKey{contracts.SettingKeyBar})
	if !OverlaySettings(contracts.DefaultStudioSettings, reset).Bar {
		t.Fatal("the bar stays hidden after a reset")
	}
}
