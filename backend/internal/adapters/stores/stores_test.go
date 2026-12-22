// Unit tests for FileSaveStore, FileSettingsStore, FileAuditSettingsStore, FileHomeStore, FileAuditLog, and DaemonInfo.
package stores

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"sync"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func f64Ptr(v float64) *float64 { return &v }
func boolPtr(v bool) *bool      { return &v }

func TestSaveAndAuditStores(t *testing.T) {
	ctx := context.Background()
	paths := ResolveDataDir(t.TempDir())
	saves := NewFileSaveStore(paths)
	audit := NewFileAuditLog(paths)

	// Missing save returns nil without error
	missing, err := saves.Load(ctx, "does-not-exist")
	if err != nil || missing != nil {
		t.Fatalf("Load missing = (%v, %v), want (nil, nil)", missing, err)
	}

	// Save & Load checkpoint
	err = saves.Save(ctx, contracts.SaveEnvelope{
		SchemaVersion: 1,
		BabaID:        "p-alpha",
		Skill:         "notes",
		HomeDir:       "/work",
		Gen:           3,
		SavedAt:       "2026-12-17T20:00:00Z",
		State:         map[string]any{"items": []any{"one"}},
	})
	if err != nil {
		t.Fatalf("saves.Save failed: %v", err)
	}

	loaded, err := saves.Load(ctx, "p-alpha")
	if err != nil || loaded == nil {
		t.Fatalf("saves.Load failed: (%v, %v)", loaded, err)
	}
	if loaded.Gen != 3 || loaded.BabaID != "p-alpha" || loaded.Skill != "notes" {
		t.Fatalf("unexpected loaded save: %+v", loaded)
	}
	if !reflect.DeepEqual(loaded.State, map[string]any{"items": []any{"one"}}) {
		t.Fatalf("unexpected state: %#v", loaded.State)
	}

	// Gen=0 checkpoint is valid and listed in descending savedAt order
	if err := saves.Save(ctx, contracts.SaveEnvelope{
		SchemaVersion: 1,
		BabaID:        "p-beta",
		Skill:         "notes",
		HomeDir:       "/work",
		Gen:           0,
		SavedAt:       "2026-12-17T21:00:00Z",
		State:         map[string]any{},
	}); err != nil {
		t.Fatalf("saves.Save p-beta failed: %v", err)
	}

	// Write a corrupt file and wrong-schema file; List should ignore them gracefully
	if err := os.WriteFile(filepath.Join(paths.SavesDir, "p-bad.save.json"), []byte("{not-json"), 0o600); err != nil {
		t.Fatalf("write corrupt save failed: %v", err)
	}
	if err := os.WriteFile(filepath.Join(paths.SavesDir, "p-v2.save.json"), []byte(`{"schemaVersion":2,"babaId":"p-v2","gen":1}`), 0o600); err != nil {
		t.Fatalf("write v2 save failed: %v", err)
	}

	listed, err := saves.List(ctx)
	if err != nil {
		t.Fatalf("saves.List failed: %v", err)
	}
	if len(listed) != 2 || listed[0].BabaID != "p-beta" || listed[1].BabaID != "p-alpha" {
		t.Fatalf("unexpected saves.List order: %+v", listed)
	}

	if err := saves.Remove(ctx, "p-beta"); err != nil {
		t.Fatalf("saves.Remove failed: %v", err)
	}
	if err := saves.Remove(ctx, "p-nonexistent"); err != nil {
		t.Fatalf("saves.Remove nonexistent should not error: %v", err)
	}
	listedAfter, err := saves.List(ctx)
	if err != nil || len(listedAfter) != 1 || listedAfter[0].BabaID != "p-alpha" {
		t.Fatalf("unexpected saves.List after remove: (%+v, %v)", listedAfter, err)
	}

	// AuditLog append & read (single baba + all babas + crash-tolerant partial line)
	if err := audit.Append(ctx, contracts.AuditEvent{
		TS:        "2026-12-17T20:00:00Z",
		BabaID:    "p-alpha",
		Skill:     "notes",
		Actor:     contracts.AuditActorAgent,
		Kind:      contracts.AuditKindView,
		Route:     "/",
		Gen:       3,
		ViewBytes: 120,
		DiffBytes: 120,
		LatencyMs: 4,
	}); err != nil {
		t.Fatalf("audit.Append p-alpha failed: %v", err)
	}
	if err := audit.Append(ctx, contracts.AuditEvent{
		TS:        "2026-12-17T19:59:00Z",
		BabaID:    "p-other",
		Skill:     "notes",
		Actor:     contracts.AuditActorPerson,
		Kind:      contracts.AuditKindAct,
		Action:    "add",
		GenBefore: 0,
		GenAfter:  1,
		Status:    200,
		LatencyMs: 2,
	}); err != nil {
		t.Fatalf("audit.Append p-other failed: %v", err)
	}

	// Append a trailing truncated line to verify crash tolerance
	f, err := os.OpenFile(audit.AuditPath("p-alpha"), os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		t.Fatalf("open audit file failed: %v", err)
	}
	_, _ = f.WriteString(`{"ts":"2026-12-17T20:01:00Z","babaId":"p-alpha"`)
	_ = f.Close()

	alphaEvents, err := audit.Read(ctx, "p-alpha")
	if err != nil || len(alphaEvents) != 1 || alphaEvents[0].Kind != contracts.AuditKindView {
		t.Fatalf("audit.Read(p-alpha) = (%+v, %v), want 1 view event", alphaEvents, err)
	}

	allEvents, err := audit.Read(ctx, "")
	if err != nil || len(allEvents) != 2 {
		t.Fatalf("audit.Read(\"\") = (%+v, %v), want 2 events", allEvents, err)
	}
	if allEvents[0].BabaID != "p-other" || allEvents[1].BabaID != "p-alpha" {
		t.Fatalf("audit.Read(\"\") not sorted by ts ascending: %+v", allEvents)
	}
}

func TestSettingsStoreClampingAndPersistence(t *testing.T) {
	ctx := context.Background()
	paths := ResolveDataDir(t.TempDir())
	settings := NewFileSettingsStore(paths)

	initial, err := settings.Load(ctx)
	if err != nil {
		t.Fatalf("settings.Load failed: %v", err)
	}
	if initial.Mode != contracts.AppearanceSystem || initial.Theme != contracts.ThemeNeutral || initial.Scale != 1 {
		t.Fatalf("unexpected default settings: %+v", initial)
	}

	mode := contracts.AppearanceDark
	theme := contracts.ThemeOcean
	side := contracts.RailRight
	updated, err := settings.Patch(ctx, contracts.StudioSettingsPatch{
		Mode:  &mode,
		Theme: &theme,
		Hue:   f64Ptr(595),
		Tint:  f64Ptr(140),
		Vivid: f64Ptr(-20),
		Side:  &side,
		Scale: f64Ptr(2),
	})
	if err != nil {
		t.Fatalf("settings.Patch failed: %v", err)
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

	reloaded, err := settings.Load(ctx)
	if err != nil {
		t.Fatalf("settings.Load reload failed: %v", err)
	}
	if !reflect.DeepEqual(reloaded, updated) {
		t.Fatalf("reloaded = %+v, want %+v", reloaded, updated)
	}
}

func TestLayeredSettingsAndAuditConfig(t *testing.T) {
	ctx := context.Background()
	dataDir := t.TempDir()
	home := t.TempDir()
	paths := ResolveDataDir(dataDir)

	settings := NewFileSettingsStore(paths)
	auditSettings := NewFileAuditSettingsStore(paths)

	// 1. Layered settings: user -> .baba/settings.json -> .baba/settings.local.json
	dark := contracts.AppearanceDark
	ocean := contracts.ThemeOcean
	absolutely := contracts.ThemeAbsolutely
	if _, err := settings.PatchLayer(ctx, contracts.LayerUser, contracts.StudioSettingsPatch{
		Mode:  &dark,
		Theme: &ocean,
	}, ""); err != nil {
		t.Fatalf("settings.PatchLayer user failed: %v", err)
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

	userSettingsLayer, _ := settings.LoadLayer(ctx, contracts.LayerUser, "")
	projSettingsLayer, _ := settings.LoadLayer(ctx, contracts.LayerHome, home)
	localSettingsLayer, _ := settings.LoadLayer(ctx, contracts.LayerLocal, home)

	merged := core.MergeSettingsLayers(core.SettingsLayerInputs{
		User:  &userSettingsLayer,
		Home:  &projSettingsLayer,
		Local: &localSettingsLayer,
	}, settings.LayerFiles(home))

	if merged.Effective.Mode != contracts.AppearanceDark || merged.Origins[contracts.SettingKeyMode] != contracts.OriginUser {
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
	mergedAfterReset := core.MergeSettingsLayers(core.SettingsLayerInputs{
		User:  &userSettingsLayer,
		Home:  &projSettingsLayer,
		Local: &localAfterSettingsReset,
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

	// Partial & full key reset on user layer keeps layer sparse and removes file when empty
	if _, err := settings.ResetLayer(ctx, contracts.LayerUser, []contracts.StudioSettingKey{contracts.SettingKeyMode}, ""); err != nil {
		t.Fatalf("settings.ResetLayer partial user failed: %v", err)
	}
	userLayerAfterPartial, _ := settings.LoadLayer(ctx, contracts.LayerUser, "")
	if userLayerAfterPartial.Mode != nil || userLayerAfterPartial.Theme == nil || *userLayerAfterPartial.Theme != contracts.ThemeOcean {
		t.Fatalf("unexpected sparse user layer after partial reset: %+v", userLayerAfterPartial)
	}
	userAfterPartial, _ := settings.Load(ctx)
	if userAfterPartial.Mode != contracts.AppearanceSystem || userAfterPartial.Theme != contracts.ThemeOcean {
		t.Fatalf("unexpected user settings after partial reset: %+v", userAfterPartial)
	}
	if _, err := settings.ResetLayer(ctx, contracts.LayerUser, nil, ""); err != nil {
		t.Fatalf("settings.ResetLayer full user failed: %v", err)
	}
	if _, err := os.Stat(paths.SettingsFile); !os.IsNotExist(err) {
		t.Fatalf("expected user settings.json to be removed after full reset")
	}
	userAfterFull, _ := settings.Load(ctx)
	if !reflect.DeepEqual(userAfterFull, contracts.DefaultStudioSettings) {
		t.Fatalf("expected DefaultStudioSettings after full user reset, got %+v", userAfterFull)
	}

	// 2b. Per-skill settings coexist with Studio settings and follow user -> home -> local layering
	if _, err := settings.PatchLayer(ctx, contracts.LayerUser, contracts.StudioSettingsPatch{Theme: &ocean}, ""); err != nil {
		t.Fatalf("PatchLayer user theme: %v", err)
	}
	if _, err := settings.PatchSkillLayer(ctx, "explorer", contracts.LayerUser, map[string]any{
		"defaultBase": "main",
		"expandTrace": false,
	}, ""); err != nil {
		t.Fatalf("PatchSkillLayer user: %v", err)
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

	// Resetting Studio settings on user layer must preserve skills section and keep settings.json
	if _, err := settings.ResetLayer(ctx, contracts.LayerUser, nil, ""); err != nil {
		t.Fatalf("ResetLayer user should preserve skills: %v", err)
	}
	if _, err := os.Stat(paths.SettingsFile); err != nil {
		t.Fatalf("expected settings.json to remain while skill settings exist: %v", err)
	}
	loadedSkillUser, err := settings.LoadSkillLayer(ctx, "explorer", contracts.LayerUser, "")
	if err != nil || loadedSkillUser["defaultBase"] != "main" {
		t.Fatalf("expected user skill setting preserved, got (%v, %v)", loadedSkillUser, err)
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
	if _, err := settings.ResetSkillLayer(ctx, "explorer", contracts.LayerUser, nil, ""); err != nil {
		t.Fatalf("ResetSkillLayer user: %v", err)
	}
	if _, err := os.Stat(paths.SettingsFile); !os.IsNotExist(err) {
		t.Fatalf("expected empty user settings.json to be removed")
	}

	// 2. Layered audit settings: user (config/audit.json), home (.baba/audit.json), local (.baba/audit.local.json)
	auditFiles := auditSettings.LayerFiles(home)
	if auditFiles.User != filepath.Join(dataDir, "config", "audit.json") ||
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

	userAudit, _ := auditSettings.LoadLayer(ctx, contracts.LayerUser, "")
	projAudit, _ := auditSettings.LoadLayer(ctx, contracts.LayerHome, home)
	localAudit, _ := auditSettings.LoadLayer(ctx, contracts.LayerLocal, home)

	mergedAudit := core.MergeAuditSettingsLayers(core.AuditSettingsLayerInputs{
		User:  &userAudit,
		Home:  &projAudit,
		Local: &localAudit,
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

func TestHomeStoreCollisionSafeSlugs(t *testing.T) {
	ctx := context.Background()
	paths := ResolveDataDir(t.TempDir())
	store := NewFileHomeStore(paths)

	a, err := store.Touch(ctx, "/tmp/alpha/app", "")
	if err != nil {
		t.Fatalf("Touch alpha/app failed: %v", err)
	}
	b, err := store.Touch(ctx, "/tmp/beta/app", "")
	if err != nil {
		t.Fatalf("Touch beta/app failed: %v", err)
	}
	if a.Slug != "app" || b.Slug != "app-2" {
		t.Fatalf("slugs = (%q, %q), want (app, app-2)", a.Slug, b.Slug)
	}

	// Touching existing path updates timestamp without duplicating
	aAgain, err := store.Touch(ctx, "/tmp/alpha/app", "")
	if err != nil {
		t.Fatalf("Touch alpha/app again failed: %v", err)
	}
	if aAgain.Slug != "app" {
		t.Fatalf("aAgain.Slug = %q, want app", aAgain.Slug)
	}
	list, err := store.List(ctx)
	if err != nil || len(list) != 2 {
		t.Fatalf("List = (%+v, %v), want 2 entries", list, err)
	}

	gotB, err := store.GetBySlug(ctx, "app-2")
	if err != nil || gotB == nil || gotB.Path != "/tmp/beta/app" {
		t.Fatalf("GetBySlug(app-2) = (%+v, %v), want /tmp/beta/app", gotB, err)
	}
	gotByPath, err := store.GetByPath(ctx, "/tmp/beta/app")
	if err != nil || gotByPath == nil || gotByPath.Slug != "app-2" {
		t.Fatalf("GetByPath = (%+v, %v), want app-2", gotByPath, err)
	}

	removed, err := store.Remove(ctx, "app")
	if err != nil || !removed {
		t.Fatalf("Remove(app) = (%v, %v), want (true, nil)", removed, err)
	}
	removedAgain, err := store.Remove(ctx, "app")
	if err != nil || removedAgain {
		t.Fatalf("Remove(app) again = (%v, %v), want (false, nil)", removedAgain, err)
	}
	gotMissing, err := store.GetBySlug(ctx, "app")
	if err != nil || gotMissing != nil {
		t.Fatalf("GetBySlug(app) after remove = (%+v, %v), want (nil, nil)", gotMissing, err)
	}
	listAfter, err := store.List(ctx)
	if err != nil || len(listAfter) != 1 || listAfter[0].Slug != "app-2" {
		t.Fatalf("List after remove = (%+v, %v), want [app-2]", listAfter, err)
	}
}

func TestDaemonInfoLifecycle(t *testing.T) {
	paths := ResolveDataDir(t.TempDir())

	absent, err := ReadDaemonInfo(paths)
	if err != nil || absent != nil {
		t.Fatalf("ReadDaemonInfo absent = (%+v, %v), want (nil, nil)", absent, err)
	}

	info := contracts.DaemonInfo{
		PID:       4242,
		Port:      7777,
		Version:   "0.5.0",
		Token:     "secret-token",
		StartedAt: "2026-12-17T20:00:00Z",
		DataDir:   paths.Root,
	}
	if err := WriteDaemonInfo(paths, info); err != nil {
		t.Fatalf("WriteDaemonInfo failed: %v", err)
	}

	got, err := ReadDaemonInfo(paths)
	if err != nil || got == nil || *got != info {
		t.Fatalf("ReadDaemonInfo = (%+v, %v), want %+v", got, err, info)
	}

	if err := RemoveDaemonInfo(paths); err != nil {
		t.Fatalf("RemoveDaemonInfo failed: %v", err)
	}
	if err := RemoveDaemonInfo(paths); err != nil {
		t.Fatalf("RemoveDaemonInfo idempotent failed: %v", err)
	}
	after, err := ReadDaemonInfo(paths)
	if err != nil || after != nil {
		t.Fatalf("ReadDaemonInfo after remove = (%+v, %v), want (nil, nil)", after, err)
	}
}

func TestConcurrentStoreAccess(t *testing.T) {
	ctx := context.Background()
	paths := ResolveDataDir(t.TempDir())
	saves := NewFileSaveStore(paths)
	audit := NewFileAuditLog(paths)
	homes := NewFileHomeStore(paths)

	var wg sync.WaitGroup
	for i := range 10 {
		wg.Add(1)
		go func(n int) {
			defer wg.Done()
			babaID := fmt.Sprintf("p-%d", n)
			if err := saves.Save(ctx, contracts.SaveEnvelope{
				SchemaVersion: 1,
				BabaID:        babaID,
				Skill:         "demo",
				HomeDir:       "/work",
				Gen:           n,
				SavedAt:       "2026-12-17T20:00:00Z",
				State:         map[string]any{"n": n},
			}); err != nil {
				t.Errorf("concurrent save %d failed: %v", n, err)
			}
			if err := audit.Append(ctx, contracts.AuditEvent{
				TS:     "2026-12-17T20:00:00Z",
				BabaID: "p-shared",
				Skill:  "demo",
				Actor:  contracts.AuditActorAgent,
				Kind:   contracts.AuditKindView,
				Route:  "/",
				Gen:    n,
			}); err != nil {
				t.Errorf("concurrent audit %d failed: %v", n, err)
			}
			if _, err := homes.Touch(ctx, fmt.Sprintf("/tmp/proj-%d/app", n), ""); err != nil {
				t.Errorf("concurrent home touch %d failed: %v", n, err)
			}
		}(i)
	}
	wg.Wait()

	savedList, err := saves.List(ctx)
	if err != nil || len(savedList) != 10 {
		t.Fatalf("expected 10 saves, got (%d, %v)", len(savedList), err)
	}
	events, err := audit.Read(ctx, "p-shared")
	if err != nil || len(events) != 10 {
		t.Fatalf("expected 10 audit events, got (%d, %v)", len(events), err)
	}
	projList, err := homes.List(ctx)
	if err != nil || len(projList) != 10 {
		t.Fatalf("expected 10 homes, got (%d, %v)", len(projList), err)
	}
}

func TestFileSaveStoreReadsCheckpointWrittenAsPage(t *testing.T) {
	paths := ResolveDataDir(t.TempDir())
	if err := os.MkdirAll(paths.SavesDir, 0o755); err != nil {
		t.Fatal(err)
	}
	legacy := `{"schemaVersion":1,"pageId":"review-1","skill":"review","homeDir":"/p","gen":4,"savedAt":"2026-01-01T00:00:00Z","state":{"n":1}}`
	if err := os.WriteFile(filepath.Join(paths.SavesDir, "review-1.save.json"), []byte(legacy), 0o644); err != nil {
		t.Fatal(err)
	}

	store := NewFileSaveStore(paths)
	got, err := store.Load(context.Background(), "review-1")
	if err != nil || got == nil {
		t.Fatalf("legacy checkpoint did not load: %v %v", got, err)
	}
	if got.BabaID != "review-1" || got.Gen != 4 {
		t.Fatalf("legacy checkpoint read as %+v", got)
	}
	listed, err := store.List(context.Background())
	if err != nil || len(listed) != 1 || listed[0].BabaID != "review-1" {
		t.Fatalf("legacy checkpoint not listed: %+v %v", listed, err)
	}
}

func TestCallControlsPersistAndOldGuardrailsAreIgnored(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	settings := NewFileSettingsStore(ResolveDataDir(t.TempDir()))
	file := filepath.Join(home, ".baba", "settings.json")
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(`{"schemaVersion":1,"guardrails":"strict","mode":"dark"}`), 0o644); err != nil {
		t.Fatal(err)
	}

	old, err := settings.LoadLayer(ctx, contracts.LayerHome, home)
	if err != nil || old.Mode == nil || *old.Mode != contracts.AppearanceDark {
		t.Fatalf("settings with guardrails must still load: %+v, %v", old, err)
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
