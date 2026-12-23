// Pure merge of the three settings layers: the person's, then the home's (tracked by git), then the checkout's own (local).
package core

import (
	"encoding/json"
	"math"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func clampFloat(value, minVal, maxVal float64) float64 {
	if value < minVal {
		return minVal
	}
	if value > maxVal {
		return maxVal
	}
	return value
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

	out.Calls = SanitizeCallControls(raw.Calls)

	return out
}

// SettingsLayerInputs carries optional sparse patches for person, home, and local layers.
type SettingsLayerInputs struct {
	Person *contracts.StudioSettingsPatch
	Home   *contracts.StudioSettingsPatch
	Local  *contracts.StudioSettingsPatch
}

// MergeSettingsLayers merges settings in default -> person -> home -> local order with per-key provenance.
func MergeSettingsLayers(layers SettingsLayerInputs, files contracts.LayerFiles) contracts.LayeredSettingsSnapshot {
	person := SanitizeSettingsPatch(layers.Person)
	var home *contracts.StudioSettingsPatch
	if layers.Home != nil {
		p := SanitizeSettingsPatch(layers.Home)
		home = &p
	}
	var local *contracts.StudioSettingsPatch
	if layers.Local != nil {
		l := SanitizeSettingsPatch(layers.Local)
		local = &l
	}

	effective := contracts.DefaultStudioSettings
	origins := map[contracts.StudioSettingKey]contracts.SettingsLayerOrigin{
		contracts.SettingKeyMode:   contracts.OriginDefault,
		contracts.SettingKeyTheme:  contracts.OriginDefault,
		contracts.SettingKeyHue:    contracts.OriginDefault,
		contracts.SettingKeyTint:   contracts.OriginDefault,
		contracts.SettingKeyVivid:  contracts.OriginDefault,
		contracts.SettingKeySide:   contracts.OriginDefault,
		contracts.SettingKeyMotion: contracts.OriginDefault,
		contracts.SettingKeyScale:  contracts.OriginDefault,
		contracts.SettingKeyCalls:  contracts.OriginDefault,
	}

	apply := func(origin contracts.SettingsLayerOrigin, patch *contracts.StudioSettingsPatch) {
		if patch == nil {
			return
		}
		if patch.Mode != nil {
			effective.Mode = *patch.Mode
			origins[contracts.SettingKeyMode] = origin
		}
		if patch.Theme != nil {
			effective.Theme = *patch.Theme
			origins[contracts.SettingKeyTheme] = origin
		}
		if patch.Hue != nil {
			effective.Hue = *patch.Hue
			origins[contracts.SettingKeyHue] = origin
		}
		if patch.Tint != nil {
			effective.Tint = *patch.Tint
			origins[contracts.SettingKeyTint] = origin
		}
		if patch.Vivid != nil {
			effective.Vivid = *patch.Vivid
			origins[contracts.SettingKeyVivid] = origin
		}
		if patch.Side != nil {
			effective.Side = *patch.Side
			origins[contracts.SettingKeySide] = origin
		}
		if patch.Motion != nil {
			effective.Motion = *patch.Motion
			origins[contracts.SettingKeyMotion] = origin
		}
		if patch.Scale != nil {
			effective.Scale = *patch.Scale
			origins[contracts.SettingKeyScale] = origin
		}
		if patch.Calls != nil {
			effective.Calls = OverlayCallControls(effective.Calls, patch.Calls)
			origins[contracts.SettingKeyCalls] = origin
		}
	}

	apply(contracts.OriginPerson, &person)
	apply(contracts.OriginHome, home)
	apply(contracts.OriginLocal, local)

	return contracts.LayeredSettingsSnapshot{
		Effective: effective,
		Origins:   origins,
		Layers: contracts.SettingsLayers{
			Person: person,
			Home:   home,
			Local:  local,
		},
		Files: files,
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

// AuditSettingsLayerInputs carries optional sparse audit settings patches across layers.
type AuditSettingsLayerInputs struct {
	Person *contracts.AuditSettingsPatch
	Home   *contracts.AuditSettingsPatch
	Local  *contracts.AuditSettingsPatch
}

// MergeAuditSettingsLayers merges audit settings & thresholds across person -> home -> local with provenance.
func MergeAuditSettingsLayers(layers AuditSettingsLayerInputs, files contracts.LayerFiles) contracts.LayeredAuditSettings {
	person := SanitizeAuditSettingsPatch(layers.Person)
	var home *contracts.AuditSettingsPatch
	if layers.Home != nil {
		p := SanitizeAuditSettingsPatch(layers.Home)
		home = &p
	}
	var local *contracts.AuditSettingsPatch
	if layers.Local != nil {
		l := SanitizeAuditSettingsPatch(layers.Local)
		local = &l
	}

	enabled := true
	enabledOrigin := contracts.OriginDefault
	thresholds := DefaultDiagnosticThresholds
	thresholdOrigins := map[string]contracts.SettingsLayerOrigin{
		"maxViewBytes":        contracts.OriginDefault,
		"refusalLoopCount":    contracts.OriginDefault,
		"conflictChurnCount":  contracts.OriginDefault,
		"slowViewMs":          contracts.OriginDefault,
		"slowActMs":           contracts.OriginDefault,
		"slowCallMs":          contracts.OriginDefault,
		"undeclaredPathCount": contracts.OriginDefault,
	}

	apply := func(origin contracts.SettingsLayerOrigin, patch *contracts.AuditSettingsPatch) {
		if patch == nil {
			return
		}
		if patch.Enabled != nil {
			enabled = *patch.Enabled
			enabledOrigin = origin
		}
		if patch.Thresholds != nil {
			t := patch.Thresholds
			if t.MaxViewBytes != nil {
				thresholds.MaxViewBytes = int(*t.MaxViewBytes)
				thresholdOrigins["maxViewBytes"] = origin
			}
			if t.RefusalLoopCount != nil {
				thresholds.RefusalLoopCount = int(*t.RefusalLoopCount)
				thresholdOrigins["refusalLoopCount"] = origin
			}
			if t.ConflictChurnCount != nil {
				thresholds.ConflictChurnCount = int(*t.ConflictChurnCount)
				thresholdOrigins["conflictChurnCount"] = origin
			}
			if t.SlowViewMs != nil {
				thresholds.SlowViewMs = int(*t.SlowViewMs)
				thresholdOrigins["slowViewMs"] = origin
			}
			if t.SlowActMs != nil {
				thresholds.SlowActMs = int(*t.SlowActMs)
				thresholdOrigins["slowActMs"] = origin
			}
			if t.SlowCallMs != nil {
				thresholds.SlowCallMs = int(*t.SlowCallMs)
				thresholdOrigins["slowCallMs"] = origin
			}
			if t.UndeclaredPathCount != nil {
				thresholds.UndeclaredPathCount = int(*t.UndeclaredPathCount)
				thresholdOrigins["undeclaredPathCount"] = origin
			}
		}
	}

	apply(contracts.OriginPerson, &person)
	apply(contracts.OriginHome, home)
	apply(contracts.OriginLocal, local)

	return contracts.LayeredAuditSettings{
		Effective: contracts.AuditSettings{
			SchemaVersion: 1,
			Enabled:       enabled,
			Thresholds:    thresholds,
		},
		Layers: contracts.AuditSettingsLayers{
			Person: person,
			Home:   home,
			Local:  local,
		},
		Files: files,
		Origins: contracts.AuditSettingsOrigins{
			Enabled:    enabledOrigin,
			Thresholds: thresholdOrigins,
		},
	}
}

// SkillSettingsLayerInputs carries optional sparse per-skill settings maps for person, home, and local layers.
type SkillSettingsLayerInputs struct {
	Person map[string]any
	Home   map[string]any
	Local  map[string]any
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

// MergeSkillSettingsLayers merges per-skill settings in person -> home -> local order with per-key provenance.
func MergeSkillSettingsLayers(skill string, layers SkillSettingsLayerInputs, files contracts.LayerFiles) contracts.LayeredSkillSettingsSnapshot {
	person := CloneSkillSettingsMap(layers.Person)
	var home map[string]any
	if layers.Home != nil {
		home = CloneSkillSettingsMap(layers.Home)
	}
	var local map[string]any
	if layers.Local != nil {
		local = CloneSkillSettingsMap(layers.Local)
	}

	effective := make(map[string]any)
	origins := make(map[string]contracts.SettingsLayerOrigin)

	apply := func(src map[string]any, origin contracts.SettingsLayerOrigin) {
		for k, v := range src {
			effective[k] = cloneJSONValue(v)
			origins[k] = origin
		}
	}
	apply(person, contracts.OriginPerson)
	if home != nil {
		apply(home, contracts.OriginHome)
	}
	if local != nil {
		apply(local, contracts.OriginLocal)
	}

	return contracts.LayeredSkillSettingsSnapshot{
		Skill:     skill,
		Effective: effective,
		Origins:   origins,
		Layers: contracts.SkillSettingsLayers{
			Person: person,
			Home:   home,
			Local:  local,
		},
		Files: files,
	}
}
