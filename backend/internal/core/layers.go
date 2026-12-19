// Pure 3-layer merge engine for User -> Project (git-tracked) -> Local (override) settings, permissions, and audit config.
package core

import (
	"encoding/json"
	"math"
	"sort"
	"strings"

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

	if raw.Guardrails != nil {
		switch *raw.Guardrails {
		case contracts.GuardrailsAudit, contracts.GuardrailsExecNet, contracts.GuardrailsStrict:
			v := *raw.Guardrails
			out.Guardrails = &v
		}
	}

	if raw.WorkspaceIcon != nil {
		v := strings.TrimSpace(*raw.WorkspaceIcon)
		if len(v) <= 64 {
			out.WorkspaceIcon = &v
		}
	}

	if raw.WorkspaceColor != nil {
		v := strings.TrimSpace(*raw.WorkspaceColor)
		if len(v) <= 32 {
			out.WorkspaceColor = &v
		}
	}

	if raw.WorkspaceIconColor != nil {
		v := strings.TrimSpace(*raw.WorkspaceIconColor)
		if len(v) <= 32 {
			out.WorkspaceIconColor = &v
		}
	}

	return out
}

// SettingsLayerInputs carries optional sparse patches for user, project, and local layers.
type SettingsLayerInputs struct {
	User    *contracts.StudioSettingsPatch
	Project *contracts.StudioSettingsPatch
	Local   *contracts.StudioSettingsPatch
}

// MergeSettingsLayers merges settings in default -> user -> project -> local order with per-key provenance.
func MergeSettingsLayers(layers SettingsLayerInputs, files contracts.LayerFiles) contracts.LayeredSettingsSnapshot {
	user := SanitizeSettingsPatch(layers.User)
	var project *contracts.StudioSettingsPatch
	if layers.Project != nil {
		p := SanitizeSettingsPatch(layers.Project)
		project = &p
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
		contracts.SettingKeyMotion:     contracts.OriginDefault,
		contracts.SettingKeyScale:          contracts.OriginDefault,
		contracts.SettingKeyGuardrails:     contracts.OriginDefault,
		contracts.SettingKeyWorkspaceIcon:      contracts.OriginDefault,
		contracts.SettingKeyWorkspaceColor:     contracts.OriginDefault,
		contracts.SettingKeyWorkspaceIconColor: contracts.OriginDefault,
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
		if patch.Guardrails != nil {
			effective.Guardrails = *patch.Guardrails
			origins[contracts.SettingKeyGuardrails] = origin
		}
		if patch.WorkspaceIcon != nil {
			effective.WorkspaceIcon = *patch.WorkspaceIcon
			origins[contracts.SettingKeyWorkspaceIcon] = origin
		}
		if patch.WorkspaceColor != nil {
			effective.WorkspaceColor = *patch.WorkspaceColor
			origins[contracts.SettingKeyWorkspaceColor] = origin
		}
		if patch.WorkspaceIconColor != nil {
			effective.WorkspaceIconColor = *patch.WorkspaceIconColor
			origins[contracts.SettingKeyWorkspaceIconColor] = origin
		}
	}

	apply(contracts.OriginUser, &user)
	apply(contracts.OriginProject, project)
	apply(contracts.OriginLocal, local)

	return contracts.LayeredSettingsSnapshot{
		Effective: effective,
		Origins:   origins,
		Layers: contracts.SettingsLayers{
			User:    user,
			Project: project,
			Local:   local,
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
		t.SlowSyscallMs = sanitizePositive(raw.Thresholds.SlowSyscallMs)
		t.CapabilityDenyCount = sanitizePositive(raw.Thresholds.CapabilityDenyCount)
		if hasAny {
			out.Thresholds = &t
		}
	}

	return out
}

// AuditSettingsLayerInputs carries optional sparse audit settings patches across layers.
type AuditSettingsLayerInputs struct {
	User    *contracts.AuditSettingsPatch
	Project *contracts.AuditSettingsPatch
	Local   *contracts.AuditSettingsPatch
}

// MergeAuditSettingsLayers merges audit settings & thresholds across user -> project -> local with provenance.
func MergeAuditSettingsLayers(layers AuditSettingsLayerInputs, files contracts.LayerFiles) contracts.LayeredAuditSettings {
	user := SanitizeAuditSettingsPatch(layers.User)
	var project *contracts.AuditSettingsPatch
	if layers.Project != nil {
		p := SanitizeAuditSettingsPatch(layers.Project)
		project = &p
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
		"slowSyscallMs":       contracts.OriginDefault,
		"capabilityDenyCount": contracts.OriginDefault,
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
			if t.SlowSyscallMs != nil {
				thresholds.SlowSyscallMs = int(*t.SlowSyscallMs)
				thresholdOrigins["slowSyscallMs"] = origin
			}
			if t.CapabilityDenyCount != nil {
				thresholds.CapabilityDenyCount = int(*t.CapabilityDenyCount)
				thresholdOrigins["capabilityDenyCount"] = origin
			}
		}
	}

	apply(contracts.OriginUser, &user)
	apply(contracts.OriginProject, project)
	apply(contracts.OriginLocal, local)

	return contracts.LayeredAuditSettings{
		Effective: contracts.AuditSettings{
			SchemaVersion: 1,
			Enabled:       enabled,
			Thresholds:    thresholds,
		},
		Layers: contracts.AuditSettingsLayers{
			User:    user,
			Project: project,
			Local:   local,
		},
		Files: files,
		Origins: contracts.AuditSettingsOrigins{
			Enabled:    enabledOrigin,
			Thresholds: thresholdOrigins,
		},
	}
}

// PermissionLayerInputs holds optional permission store snapshots for user, project, and local layers.
type PermissionLayerInputs struct {
	User    *contracts.PermissionStoreData
	Project *contracts.PermissionStoreData
	Local   *contracts.PermissionStoreData
}

// ResolveSkillPermission resolves the effective grant for a single skill across layers.
func ResolveSkillPermission(skillName string, source contracts.SkillSourceKind, layers PermissionLayerInputs) contracts.EffectiveSkillPermission {
	if source == contracts.SkillSourceGlobal {
		byLayer := make(map[contracts.ConfigLayer]contracts.PermissionGrant)
		if layers.User != nil {
			if userGrant, ok := layers.User.Grants[skillName]; ok {
				byLayer[contracts.LayerUser] = userGrant
				if !userGrant.Revoked {
					grantCopy := userGrant
					return contracts.EffectiveSkillPermission{
						Grant:          &grantCopy,
						EffectiveLayer: contracts.LayerUser,
						ByLayer:        byLayer,
					}
				}
			}
		}
		return contracts.EffectiveSkillPermission{
			Grant:   nil,
			ByLayer: byLayer,
		}
	}

	var tracked *contracts.PermissionGrant
	if layers.Project != nil {
		if trackedRaw, ok := layers.Project.Grants[skillName]; ok {
			// Security invariant: unpinned dev-mode grants are never honored from the git-tracked project layer.
			if trackedRaw.Mode != contracts.SkillBundleDev {
				cp := trackedRaw
				tracked = &cp
			}
		}
	}

	var local *contracts.PermissionGrant
	if layers.Local != nil {
		if localRaw, ok := layers.Local.Grants[skillName]; ok {
			cp := localRaw
			local = &cp
		}
	}

	byLayer := make(map[contracts.ConfigLayer]contracts.PermissionGrant)
	if tracked != nil {
		byLayer[contracts.LayerProject] = *tracked
	}
	if local != nil {
		byLayer[contracts.LayerLocal] = *local
	}

	if local != nil {
		if local.Revoked {
			return contracts.EffectiveSkillPermission{
				Grant:          nil,
				EffectiveLayer: contracts.LayerLocal,
				RevokedLocally: true,
				ByLayer:        byLayer,
			}
		}
		grantCopy := *local
		return contracts.EffectiveSkillPermission{
			Grant:          &grantCopy,
			EffectiveLayer: contracts.LayerLocal,
			ByLayer:        byLayer,
		}
	}

	if tracked != nil && !tracked.Revoked {
		grantCopy := *tracked
		return contracts.EffectiveSkillPermission{
			Grant:          &grantCopy,
			EffectiveLayer: contracts.LayerProject,
			ByLayer:        byLayer,
		}
	}

	return contracts.EffectiveSkillPermission{
		Grant:   nil,
		ByLayer: byLayer,
	}
}

// MergePermissionStoreData merges effective grants across layers for the given skill source kind.
func MergePermissionStoreData(source contracts.SkillSourceKind, layers PermissionLayerInputs) contracts.PermissionStoreData {
	nameSet := make(map[string]struct{})
	if source == contracts.SkillSourceGlobal {
		if layers.User != nil {
			for k := range layers.User.Grants {
				nameSet[k] = struct{}{}
			}
		}
	} else {
		if layers.Project != nil {
			for k := range layers.Project.Grants {
				nameSet[k] = struct{}{}
			}
		}
		if layers.Local != nil {
			for k := range layers.Local.Grants {
				nameSet[k] = struct{}{}
			}
		}
	}

	names := make([]string, 0, len(nameSet))
	for name := range nameSet {
		names = append(names, name)
	}
	sort.Strings(names)

	grants := make(map[string]contracts.PermissionGrant)
	for _, name := range names {
		resolved := ResolveSkillPermission(name, source, layers)
		if resolved.Grant != nil {
			grants[name] = *resolved.Grant
		}
	}

	return contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants:        grants,
	}
}

// SkillSettingsLayerInputs carries optional sparse per-skill settings maps for user, project, and local layers.
type SkillSettingsLayerInputs struct {
	User    map[string]any
	Project map[string]any
	Local   map[string]any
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

// MergeSkillSettingsLayers merges per-skill settings in user -> project -> local order with per-key provenance.
func MergeSkillSettingsLayers(skill string, layers SkillSettingsLayerInputs, files contracts.LayerFiles) contracts.LayeredSkillSettingsSnapshot {
	user := CloneSkillSettingsMap(layers.User)
	var project map[string]any
	if layers.Project != nil {
		project = CloneSkillSettingsMap(layers.Project)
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
	apply(user, contracts.OriginUser)
	if project != nil {
		apply(project, contracts.OriginProject)
	}
	if local != nil {
		apply(local, contracts.OriginLocal)
	}

	return contracts.LayeredSkillSettingsSnapshot{
		Skill:     skill,
		Effective: effective,
		Origins:   origins,
		Layers: contracts.SkillSettingsLayers{
			User:    user,
			Project: project,
			Local:   local,
		},
		Files: files,
	}
}
