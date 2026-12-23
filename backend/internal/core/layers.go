// Pure rules for settings: what a layer may hold, how a change is laid into one, and how the three merge: the person's, then the home's (tracked by git), then the checkout's own (local).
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

// PatchSettings lays the values set in patch over the ones a layer holds.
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

// ResetSettings drops the values of keys from what a layer holds, or every value when no key is given.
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
	out, _ := applySettings(settings, SanitizeSettingsPatch(&patch))
	return out
}

func applySettings(base contracts.StudioSettings, patch contracts.StudioSettingsPatch) (_ contracts.StudioSettings, set []contracts.StudioSettingKey) {
	if patch.Mode != nil {
		base.Mode = *patch.Mode
		set = append(set, contracts.SettingKeyMode)
	}
	if patch.Theme != nil {
		base.Theme = *patch.Theme
		set = append(set, contracts.SettingKeyTheme)
	}
	if patch.Hue != nil {
		base.Hue = *patch.Hue
		set = append(set, contracts.SettingKeyHue)
	}
	if patch.Tint != nil {
		base.Tint = *patch.Tint
		set = append(set, contracts.SettingKeyTint)
	}
	if patch.Vivid != nil {
		base.Vivid = *patch.Vivid
		set = append(set, contracts.SettingKeyVivid)
	}
	if patch.Side != nil {
		base.Side = *patch.Side
		set = append(set, contracts.SettingKeySide)
	}
	if patch.Motion != nil {
		base.Motion = *patch.Motion
		set = append(set, contracts.SettingKeyMotion)
	}
	if patch.Scale != nil {
		base.Scale = *patch.Scale
		set = append(set, contracts.SettingKeyScale)
	}
	if patch.Bar != nil {
		base.Bar = *patch.Bar
		set = append(set, contracts.SettingKeyBar)
	}
	if patch.Calls != nil {
		base.Calls = OverlayCallControls(base.Calls, patch.Calls)
		set = append(set, contracts.SettingKeyCalls)
	}
	return base, set
}

// MergeSettingsLayers merges settings in default -> person -> home -> local order with per-key provenance.
func MergeSettingsLayers(layers contracts.SettingsLayers, files contracts.LayerFiles) contracts.LayeredSettingsSnapshot {
	person := SanitizeSettingsPatch(&layers.Person)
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
		contracts.SettingKeyBar:    contracts.OriginDefault,
		contracts.SettingKeyCalls:  contracts.OriginDefault,
	}

	apply := func(origin contracts.SettingsLayerOrigin, patch *contracts.StudioSettingsPatch) {
		if patch == nil {
			return
		}
		var set []contracts.StudioSettingKey
		effective, set = applySettings(effective, *patch)
		for _, key := range set {
			origins[key] = origin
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

// PatchAuditSettings lays the values set in patch over the ones a layer holds.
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

// MergeAuditSettingsLayers merges audit settings & thresholds across person -> home -> local with provenance.
func MergeAuditSettingsLayers(layers contracts.AuditSettingsLayers, files contracts.LayerFiles) contracts.LayeredAuditSettings {
	person := SanitizeAuditSettingsPatch(&layers.Person)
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
	thresholds := defaultDiagnosticThresholds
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

// PatchSkillSettings lays values over the ones a layer holds for one skill. A nil value drops its key.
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

// ResetSkillSettings drops keys from what a layer holds for one skill, or everything when no key is given.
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

// MergeSkillSettingsLayers merges per-skill settings in person -> home -> local order with per-key provenance.
func MergeSkillSettingsLayers(skill string, layers contracts.SkillSettingsLayers, files contracts.LayerFiles) contracts.LayeredSkillSettingsSnapshot {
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
