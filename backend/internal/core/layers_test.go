package core

import (
	"math"
	"reflect"
	"sort"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func sampleGrant(sha string, mode contracts.SkillBundleMode, revoked bool) contracts.PermissionGrant {
	if mode == "" {
		mode = contracts.SkillBundlePacked
	}
	return contracts.PermissionGrant{
		BundleSha256: sha,
		GrantedAt:    "2026-12-17T00:00:00.000Z",
		Mode:         mode,
		Revoked:      revoked,
		Capabilities: contracts.CapabilityDeclarations{
			FsRead: &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/**"}},
		},
	}
}

func TestMergeSettingsLayers(t *testing.T) {
	modeDark := contracts.AppearanceDark
	themeOcean := contracts.ThemeOcean
	themeAbs := contracts.ThemeAbsolutely
	scale105 := 1.05
	scale115 := 1.15
	hue210 := 210.0

	merged := MergeSettingsLayers(
		SettingsLayerInputs{
			User:    &contracts.StudioSettingsPatch{Mode: &modeDark, Theme: &themeOcean, Scale: &scale105},
			Project: &contracts.StudioSettingsPatch{Theme: &themeAbs, Hue: &hue210},
			Local:   &contracts.StudioSettingsPatch{Scale: &scale115},
		},
		contracts.LayerFiles{
			User:    "/home/u/.surface/settings.json",
			Project: "/repo/.baba/settings.json",
			Local:   "/repo/.baba/settings.local.json",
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

	if merged.Origins[contracts.SettingKeyMode] != contracts.OriginUser ||
		merged.Origins[contracts.SettingKeyTheme] != contracts.OriginProject ||
		merged.Origins[contracts.SettingKeyHue] != contracts.OriginProject ||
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

func TestResolveAndMergePermissions(t *testing.T) {
	userStore := &contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants: map[string]contracts.PermissionGrant{
			"user-tool": sampleGrant("sha-user", contracts.SkillBundlePacked, false),
		},
	}
	projectStore := &contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants: map[string]contracts.PermissionGrant{
			"imagine":     sampleGrant("sha-tracked", contracts.SkillBundlePacked, false),
			"dev-attempt": sampleGrant("sha-dev", contracts.SkillBundleDev, false),
			"user-tool":   sampleGrant("sha-evil-override", contracts.SkillBundlePacked, false),
		},
	}
	localStore := &contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants: map[string]contracts.PermissionGrant{
			"imagine":   sampleGrant("sha-tracked", contracts.SkillBundlePacked, true),
			"local-dev": sampleGrant("sha-local-dev", contracts.SkillBundleDev, false),
		},
	}

	globalRes := ResolveSkillPermission("user-tool", contracts.SkillSourceGlobal, PermissionLayerInputs{
		User: userStore, Project: projectStore, Local: localStore,
	})
	if globalRes.EffectiveLayer != contracts.LayerUser || globalRes.Grant == nil || globalRes.Grant.BundleSha256 != "sha-user" {
		t.Fatalf("unexpected globalRes: %+v", globalRes)
	}

	revokedRes := ResolveSkillPermission("imagine", contracts.SkillSourceProject, PermissionLayerInputs{
		User: userStore, Project: projectStore, Local: localStore,
	})
	if revokedRes.Grant != nil || !revokedRes.RevokedLocally {
		t.Fatalf("expected locally revoked grant, got %+v", revokedRes)
	}
	if revokedRes.ByLayer[contracts.LayerProject].BundleSha256 != "sha-tracked" || !revokedRes.ByLayer[contracts.LayerLocal].Revoked {
		t.Fatalf("unexpected byLayer on revoked skill: %+v", revokedRes.ByLayer)
	}

	devTracked := ResolveSkillPermission("dev-attempt", contracts.SkillSourceProject, PermissionLayerInputs{
		Project: projectStore,
	})
	if devTracked.Grant != nil {
		t.Fatalf("expected dev grant in project layer ignored, got %+v", devTracked)
	}

	devLocal := ResolveSkillPermission("local-dev", contracts.SkillSourceProject, PermissionLayerInputs{
		Project: projectStore, Local: localStore,
	})
	if devLocal.EffectiveLayer != contracts.LayerLocal || devLocal.Grant == nil || devLocal.Grant.Mode != contracts.SkillBundleDev {
		t.Fatalf("expected local dev grant honored, got %+v", devLocal)
	}

	mergedProject := MergePermissionStoreData(contracts.SkillSourceProject, PermissionLayerInputs{
		Project: projectStore, Local: localStore,
	})
	keys := make([]string, 0, len(mergedProject.Grants))
	for k := range mergedProject.Grants {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	if !reflect.DeepEqual(keys, []string{"local-dev", "user-tool"}) {
		t.Fatalf("merged project keys = %v, want [local-dev user-tool]", keys)
	}
}

func TestMergeAuditSettingsLayers(t *testing.T) {
	maxUser := 12000.0
	maxProj := 6000.0
	slowProj := 180.0
	disabled := false

	merged := MergeAuditSettingsLayers(
		AuditSettingsLayerInputs{
			User:    &contracts.AuditSettingsPatch{Thresholds: &contracts.DiagnosticThresholdsPatch{MaxViewBytes: &maxUser}},
			Project: &contracts.AuditSettingsPatch{Thresholds: &contracts.DiagnosticThresholdsPatch{MaxViewBytes: &maxProj, SlowViewMs: &slowProj}},
			Local:   &contracts.AuditSettingsPatch{Enabled: &disabled},
		},
		contracts.LayerFiles{
			User:    "/home/u/.surface/audit.json",
			Project: "/repo/.baba/audit.json",
			Local:   "/repo/.baba/audit.local.json",
		},
	)

	if merged.Effective.Enabled != false || merged.Origins.Enabled != contracts.OriginLocal {
		t.Fatalf("unexpected enabled=%v origin=%q", merged.Effective.Enabled, merged.Origins.Enabled)
	}
	if merged.Effective.Thresholds.MaxViewBytes != 6000 || merged.Origins.Thresholds["maxViewBytes"] != contracts.OriginProject {
		t.Fatalf("unexpected maxViewBytes=%d origin=%q", merged.Effective.Thresholds.MaxViewBytes, merged.Origins.Thresholds["maxViewBytes"])
	}
	if merged.Effective.Thresholds.SlowViewMs != 180 || merged.Origins.Thresholds["slowViewMs"] != contracts.OriginProject {
		t.Fatalf("unexpected slowViewMs=%d origin=%q", merged.Effective.Thresholds.SlowViewMs, merged.Origins.Thresholds["slowViewMs"])
	}
	if merged.Origins.Thresholds["refusalLoopCount"] != contracts.OriginDefault {
		t.Fatalf("expected default origin for refusalLoopCount, got %q", merged.Origins.Thresholds["refusalLoopCount"])
	}
}

func TestMergeSkillSettingsLayers(t *testing.T) {
	user := map[string]any{
		"defaultBase": "main",
		"expandTrace": false,
		"tags":        []string{"a"},
		"dropped":     nil,
	}
	project := map[string]any{
		"defaultBase":       "develop",
		"readerLineNumbers": false,
	}
	local := map[string]any{
		"expandTrace": true,
	}

	merged := MergeSkillSettingsLayers(
		"explorer",
		SkillSettingsLayerInputs{User: user, Project: project, Local: local},
		contracts.LayerFiles{
			User:    "/home/u/.surface/settings.json",
			Project: "/repo/.baba/settings.json",
			Local:   "/repo/.baba/settings.local.json",
		},
	)

	if merged.Skill != "explorer" {
		t.Fatalf("unexpected skill %q", merged.Skill)
	}
	if merged.Effective["defaultBase"] != "develop" || merged.Origins["defaultBase"] != contracts.OriginProject {
		t.Fatalf("unexpected defaultBase=%v origin=%q", merged.Effective["defaultBase"], merged.Origins["defaultBase"])
	}
	if merged.Effective["expandTrace"] != true || merged.Origins["expandTrace"] != contracts.OriginLocal {
		t.Fatalf("unexpected expandTrace=%v origin=%q", merged.Effective["expandTrace"], merged.Origins["expandTrace"])
	}
	if merged.Effective["readerLineNumbers"] != false || merged.Origins["readerLineNumbers"] != contracts.OriginProject {
		t.Fatalf("unexpected readerLineNumbers=%v origin=%q", merged.Effective["readerLineNumbers"], merged.Origins["readerLineNumbers"])
	}
	if _, exists := merged.Effective["dropped"]; exists {
		t.Fatalf("expected nil value to be omitted from effective map")
	}

	// Mutating inputs after merge must not affect the snapshot.
	user["tags"].([]string)[0] = "mutated"
	if got := merged.Effective["tags"].([]any)[0]; got != "a" {
		t.Fatalf("expected cloned slice value 'a', got %v", got)
	}
}
