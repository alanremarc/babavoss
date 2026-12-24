// Pure rules for settings: which values are valid, how a change is laid over what the person set, and what counts then.
package core

import (
	"cmp"
	"encoding/json"
	"math"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func clampFloat(value, minVal, maxVal float64) float64 {
	return min(max(value, minVal), maxVal)
}

func isFinite(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0)
}

func floatPtr(v float64) *float64 {
	return &v
}

// SanitizeSettingsPatch validates and normalizes a raw StudioSettingsPatch.
func SanitizeSettingsPatch(raw *contracts.StudioSettingsPatch) contracts.StudioSettingsPatch {
	if raw == nil {
		return contracts.StudioSettingsPatch{}
	}

	var out contracts.StudioSettingsPatch

	if raw.Mode != nil {
		switch *raw.Mode {
		case contracts.AppearanceSystem, contracts.AppearanceLight, contracts.AppearanceDark:
			v := *raw.Mode
			out.Mode = &v
		}
	}

	if raw.Theme != nil {
		switch *raw.Theme {
		case contracts.ThemeNeutral, contracts.ThemeAbsolutely, contracts.ThemeOcean, contracts.ThemeDynamic:
			v := *raw.Theme
			out.Theme = &v
		}
	}

	if raw.Hue != nil && isFinite(*raw.Hue) {
		h := math.Mod(math.Mod(*raw.Hue, 360)+360, 360)
		if h == 0 {
			h = 0 // normalize -0
		}
		out.Hue = &h
	}

	if raw.Tint != nil && isFinite(*raw.Tint) {
		v := clampFloat(*raw.Tint, 0, 100)
		out.Tint = &v
	}

	if raw.Vivid != nil && isFinite(*raw.Vivid) {
		v := clampFloat(*raw.Vivid, 0, 100)
		out.Vivid = &v
	}

	if raw.Side != nil {
		switch *raw.Side {
		case contracts.RailLeft, contracts.RailRight:
			v := *raw.Side
			out.Side = &v
		}
	}

	if raw.Motion != nil {
		switch *raw.Motion {
		case contracts.MotionFull, contracts.MotionReduced:
			v := *raw.Motion
			out.Motion = &v
		}
	}

	if raw.Scale != nil && isFinite(*raw.Scale) {
		v := clampFloat(*raw.Scale, 0.85, 1.25)
		out.Scale = &v
	}

	if raw.Bar != nil {
		v := *raw.Bar
		out.Bar = &v
	}

	out.Calls = sanitizeCallControls(raw.Calls)

	return out
}

// PatchSettings lays the values set in patch over the ones the person set.
func PatchSettings(held, patch contracts.StudioSettingsPatch) contracts.StudioSettingsPatch {
	out, set := SanitizeSettingsPatch(&held), SanitizeSettingsPatch(&patch)
	out.Mode = cmp.Or(set.Mode, out.Mode)
	out.Theme = cmp.Or(set.Theme, out.Theme)
	out.Hue = cmp.Or(set.Hue, out.Hue)
	out.Tint = cmp.Or(set.Tint, out.Tint)
	out.Vivid = cmp.Or(set.Vivid, out.Vivid)
	out.Side = cmp.Or(set.Side, out.Side)
	out.Motion = cmp.Or(set.Motion, out.Motion)
	out.Scale = cmp.Or(set.Scale, out.Scale)
	out.Bar = cmp.Or(set.Bar, out.Bar)
	if set.Calls != nil {
		calls := OverlayCallControls(OverlayCallControls(contracts.CallControls{}, out.Calls), set.Calls)
		out.Calls = &calls
	}
	return out
}

// ResetSettings drops the values of keys from what the person set, or every value when no key is given.
func ResetSettings(held contracts.StudioSettingsPatch, keys []contracts.StudioSettingKey) contracts.StudioSettingsPatch {
	if len(keys) == 0 {
		return contracts.StudioSettingsPatch{}
	}
	for _, key := range keys {
		switch key {
		case contracts.SettingKeyMode:
			held.Mode = nil
		case contracts.SettingKeyTheme:
			held.Theme = nil
		case contracts.SettingKeyHue:
			held.Hue = nil
		case contracts.SettingKeyTint:
			held.Tint = nil
		case contracts.SettingKeyVivid:
			held.Vivid = nil
		case contracts.SettingKeySide:
			held.Side = nil
		case contracts.SettingKeyMotion:
			held.Motion = nil
		case contracts.SettingKeyScale:
			held.Scale = nil
		case contracts.SettingKeyBar:
			held.Bar = nil
		case contracts.SettingKeyCalls:
			held.Calls = nil
		}
	}
	return SanitizeSettingsPatch(&held)
}

// OverlaySettings is settings with the values set in patch instead of their own.
func OverlaySettings(settings contracts.StudioSettings, patch contracts.StudioSettingsPatch) contracts.StudioSettings {
	patch = SanitizeSettingsPatch(&patch)
	overlay(&settings.Mode, patch.Mode)
	overlay(&settings.Theme, patch.Theme)
	overlay(&settings.Hue, patch.Hue)
	overlay(&settings.Tint, patch.Tint)
	overlay(&settings.Vivid, patch.Vivid)
	overlay(&settings.Side, patch.Side)
	overlay(&settings.Motion, patch.Motion)
	overlay(&settings.Scale, patch.Scale)
	overlay(&settings.Bar, patch.Bar)
	settings.Calls = OverlayCallControls(settings.Calls, patch.Calls)
	return settings
}

// overlay puts a value in place when one is set.
func overlay[T any](value, set *T) {
	if set != nil {
		*value = *set
	}
}

// SanitizeAuditSettingsPatch validates and rounds threshold overrides in an AuditSettingsPatch.
func SanitizeAuditSettingsPatch(raw *contracts.AuditSettingsPatch) contracts.AuditSettingsPatch {
	if raw == nil {
		return contracts.AuditSettingsPatch{}
	}

	var out contracts.AuditSettingsPatch
	if raw.Enabled != nil {
		v := *raw.Enabled
		out.Enabled = &v
	}

	if raw.Thresholds != nil {
		var t contracts.DiagnosticThresholdsPatch
		hasAny := false
		sanitizePositive := func(v *float64) *float64 {
			if v == nil || !isFinite(*v) || *v <= 0 {
				return nil
			}
			hasAny = true
			return floatPtr(math.Round(*v))
		}
		t.MaxViewBytes = sanitizePositive(raw.Thresholds.MaxViewBytes)
		t.RefusalLoopCount = sanitizePositive(raw.Thresholds.RefusalLoopCount)
		t.ConflictChurnCount = sanitizePositive(raw.Thresholds.ConflictChurnCount)
		t.SlowViewMs = sanitizePositive(raw.Thresholds.SlowViewMs)
		t.SlowActMs = sanitizePositive(raw.Thresholds.SlowActMs)
		t.SlowCallMs = sanitizePositive(raw.Thresholds.SlowCallMs)
		t.UndeclaredPathCount = sanitizePositive(raw.Thresholds.UndeclaredPathCount)
		if hasAny {
			out.Thresholds = &t
		}
	}

	return out
}

// PatchAuditSettings lays the values set in patch over the ones the person set.
func PatchAuditSettings(held, patch contracts.AuditSettingsPatch) contracts.AuditSettingsPatch {
	out := contracts.AuditSettingsPatch{
		Enabled:    cmp.Or(patch.Enabled, held.Enabled),
		Thresholds: cmp.Or(held.Thresholds, patch.Thresholds),
	}
	if held.Thresholds != nil && patch.Thresholds != nil {
		was, set := held.Thresholds, patch.Thresholds
		out.Thresholds = &contracts.DiagnosticThresholdsPatch{
			MaxViewBytes:        cmp.Or(set.MaxViewBytes, was.MaxViewBytes),
			RefusalLoopCount:    cmp.Or(set.RefusalLoopCount, was.RefusalLoopCount),
			ConflictChurnCount:  cmp.Or(set.ConflictChurnCount, was.ConflictChurnCount),
			SlowViewMs:          cmp.Or(set.SlowViewMs, was.SlowViewMs),
			SlowActMs:           cmp.Or(set.SlowActMs, was.SlowActMs),
			SlowCallMs:          cmp.Or(set.SlowCallMs, was.SlowCallMs),
			UndeclaredPathCount: cmp.Or(set.UndeclaredPathCount, was.UndeclaredPathCount),
		}
	}
	return SanitizeAuditSettingsPatch(&out)
}

// EffectiveAuditSettings is the default audit settings with the values set in patch instead of their own.
func EffectiveAuditSettings(patch contracts.AuditSettingsPatch) contracts.AuditSettings {
	patch = SanitizeAuditSettingsPatch(&patch)
	out := contracts.AuditSettings{SchemaVersion: 1, Enabled: true, Thresholds: defaultDiagnosticThresholds}
	overlay(&out.Enabled, patch.Enabled)
	if set := patch.Thresholds; set != nil {
		limit := func(value *int, set *float64) {
			if set != nil {
				*value = int(*set)
			}
		}
		limit(&out.Thresholds.MaxViewBytes, set.MaxViewBytes)
		limit(&out.Thresholds.RefusalLoopCount, set.RefusalLoopCount)
		limit(&out.Thresholds.ConflictChurnCount, set.ConflictChurnCount)
		limit(&out.Thresholds.SlowViewMs, set.SlowViewMs)
		limit(&out.Thresholds.SlowActMs, set.SlowActMs)
		limit(&out.Thresholds.SlowCallMs, set.SlowCallMs)
		limit(&out.Thresholds.UndeclaredPathCount, set.UndeclaredPathCount)
	}
	return out
}

func cloneJSONValue(v any) any {
	raw, err := json.Marshal(v)
	if err != nil {
		return v
	}
	var out any
	if err := json.Unmarshal(raw, &out); err != nil {
		return v
	}
	return out
}

// CloneSkillSettingsMap deep-clones JSON-safe non-nil entries from a per-skill settings map.
func CloneSkillSettingsMap(src map[string]any) map[string]any {
	out := make(map[string]any, len(src))
	for k, v := range src {
		if k == "" || v == nil {
			continue
		}
		out[k] = cloneJSONValue(v)
	}
	return out
}

// SanitizeSkillSettings drops skills that no name rule allows and skills without a value. It returns nil when none is left.
func SanitizeSkillSettings(raw map[string]map[string]any) map[string]map[string]any {
	out := make(map[string]map[string]any)
	for skill, values := range raw {
		if kept := CloneSkillSettingsMap(values); IsValidSlug(skill) && len(kept) > 0 {
			out[skill] = kept
		}
	}
	if len(out) == 0 {
		return nil
	}
	return out
}

// PatchSkillSettings lays values over the ones the person set for one skill. A nil value drops its key.
func PatchSkillSettings(held, values map[string]any) map[string]any {
	out := CloneSkillSettingsMap(held)
	for key, value := range values {
		switch {
		case key == "":
		case value == nil:
			delete(out, key)
		default:
			out[key] = value
		}
	}
	return out
}

// ResetSkillSettings drops keys from what the person set for one skill, or everything when no key is given.
func ResetSkillSettings(held map[string]any, keys []string) map[string]any {
	if len(keys) == 0 {
		return nil
	}
	out := CloneSkillSettingsMap(held)
	for _, key := range keys {
		delete(out, key)
	}
	return out
}
