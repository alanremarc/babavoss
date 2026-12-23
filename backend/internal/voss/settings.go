// Layered Studio and per-skill settings, and their live push to open pages.
package voss

import (
	"context"
	"fmt"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// SettingsUpdateRequest extends StudioSettingsPatch with layer, home, and reset controls.
type SettingsUpdateRequest struct {
	contracts.StudioSettingsPatch
	Layer     contracts.ConfigLayer         `json:"layer,omitempty"`
	Home      string                        `json:"home,omitempty"`
	HomeDir   string                        `json:"homeDir,omitempty"`
	ResetKeys *[]contracts.StudioSettingKey `json:"resetKeys,omitempty"`
}

// GetLayeredSettings merges the person's, the home's, and the local Studio settings layers with provenance.
func (d *Voss) GetLayeredSettings(ctx context.Context, homeDir string) (contracts.LayeredSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	files := d.settings.LayerFiles(homeDir)
	person, err := d.settings.LoadLayer(ctx, contracts.LayerPerson, "")
	if err != nil {
		return contracts.LayeredSettingsSnapshot{}, err
	}
	inputs := core.SettingsLayerInputs{Person: &person}
	if homeDir != "" {
		if home, hErr := d.settings.LoadLayer(ctx, contracts.LayerHome, homeDir); hErr == nil {
			inputs.Home = &home
		}
		if loc, lErr := d.settings.LoadLayer(ctx, contracts.LayerLocal, homeDir); lErr == nil {
			inputs.Local = &loc
		}
	}
	return core.MergeSettingsLayers(inputs, files), nil
}

// GetSettings returns the effective StudioSettings (optionally merged for homeDir).
func (d *Voss) GetSettings(ctx context.Context, homeDir string) (contracts.StudioSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if homeDir == "" {
		return d.settings.Load(ctx)
	}
	layered, err := d.GetLayeredSettings(ctx, homeDir)
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}
	return layered.Effective, nil
}

func (d *Voss) pushAppearance(settings contracts.StudioSettings, onlyHomeDir string) {
	target := ""
	if onlyHomeDir != "" {
		target = absCleanPath(onlyHomeDir)
	}

	d.slotsMu.RLock()
	slots := make([]*babaRuntimeSlot, 0, len(d.slots))
	for _, s := range d.slots {
		slots = append(slots, s)
	}
	d.slotsMu.RUnlock()

	for _, slot := range slots {
		if target != "" && absCleanPath(slot.getHomeDir()) != target {
			continue
		}

		for _, tab := range slot.openScreens() {
			tab.send(contracts.VossToScreen{Type: "appearance_push", Settings: &settings})
		}
	}

	d.settingsPagesMu.Lock()
	pages := make([]*settingsPage, 0, len(d.settingsPages))
	for _, page := range d.settingsPages {
		if target != "" && absCleanPath(page.homeDir) != target {
			continue
		}
		pages = append(pages, page)
	}
	d.settingsPagesMu.Unlock()

	for _, page := range pages {
		page.send(contracts.VossToScreen{Type: "appearance_push", Settings: &settings})
	}
}

func (d *Voss) reloadSettingsPages(skill string) {
	d.settingsPagesMu.Lock()
	targets := make([]*settingsPage, 0)
	for _, page := range d.settingsPages {
		if page.skill == skill {
			targets = append(targets, page)
		}
	}
	d.settingsPagesMu.Unlock()

	for _, page := range targets {
		page.send(contracts.VossToScreen{Type: "reload"})
	}
}

// GetLayeredSkillSettings merges per-skill settings in person -> home -> local order with provenance.
func (d *Voss) GetLayeredSkillSettings(ctx context.Context, skill, homeDir string) (contracts.LayeredSkillSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if !core.IsValidSlug(skill) {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf("invalid skill name %q", skill)
	}
	files := d.settings.LayerFiles(homeDir)
	person, err := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerPerson, "")
	if err != nil {
		return contracts.LayeredSkillSettingsSnapshot{}, err
	}
	inputs := core.SkillSettingsLayerInputs{Person: person}
	if homeDir != "" {
		if home, hErr := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerHome, homeDir); hErr == nil && home != nil {
			inputs.Home = home
		}
		if loc, lErr := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerLocal, homeDir); lErr == nil && loc != nil {
			inputs.Local = loc
		}
	}
	return core.MergeSkillSettingsLayers(skill, inputs, files), nil
}

func (d *Voss) pushSkillSettings(ctx context.Context, skill, onlyHomeDir string) {
	target := ""
	if onlyHomeDir != "" {
		target = absCleanPath(onlyHomeDir)
	}

	d.slotsMu.RLock()
	slots := make([]*babaRuntimeSlot, 0, len(d.slots))
	for _, s := range d.slots {
		if s.skill == skill {
			slots = append(slots, s)
		}
	}
	d.slotsMu.RUnlock()

	cache := make(map[string]contracts.LayeredSkillSettingsSnapshot)
	resolveFor := func(dir string) (contracts.LayeredSkillSettingsSnapshot, bool) {
		key := ""
		if dir != "" {
			key = absCleanPath(dir)
		}
		if merged, ok := cache[key]; ok {
			return merged, true
		}
		merged, err := d.GetLayeredSkillSettings(ctx, skill, key)
		if err != nil {
			return contracts.LayeredSkillSettingsSnapshot{}, false
		}
		cache[key] = merged
		return merged, true
	}

	for _, slot := range slots {
		slotDir := slot.getHomeDir()
		normDir := ""
		if slotDir != "" {
			normDir = absCleanPath(slotDir)
		}
		if target != "" && normDir != target {
			continue
		}
		merged, ok := resolveFor(normDir)
		if !ok {
			continue
		}
		for _, tab := range slot.openScreens() {
			tab.send(contracts.VossToScreen{Type: "skill_settings_push", SkillSettings: &merged})
		}
	}

	d.settingsPagesMu.Lock()
	pages := make([]*settingsPage, 0, len(d.settingsPages))
	for _, page := range d.settingsPages {
		if page.skill == skill {
			pages = append(pages, page)
		}
	}
	d.settingsPagesMu.Unlock()

	for _, page := range pages {
		normDir := ""
		if page.homeDir != "" {
			normDir = absCleanPath(page.homeDir)
		}
		if target != "" && normDir != target {
			continue
		}
		merged, ok := resolveFor(normDir)
		if !ok {
			continue
		}
		page.send(contracts.VossToScreen{Type: "skill_settings_push", SkillSettings: &merged})
	}
}

// UpdateSkillSettings changes one layer of a skill's settings, as a page asked, and tells every page that shows them.
func (d *Voss) UpdateSkillSettings(ctx context.Context, skill, homeDir string, req contracts.ScreenToVoss) (contracts.LayeredSkillSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if !core.IsValidSlug(skill) {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf("invalid skill name %q", skill)
	}
	resolvedDir := absCleanPath(homeDir)
	layer := req.Layer
	if layer == "" {
		if resolvedDir != "" {
			layer = contracts.LayerLocal
		} else {
			layer = contracts.LayerPerson
		}
	}
	if layer != contracts.LayerPerson && resolvedDir == "" {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf(`Home is required to update "%s" settings`, layer)
	}

	if req.Reset {
		if _, err := d.settings.ResetSkillLayer(ctx, skill, layer, req.Keys, resolvedDir); err != nil {
			return contracts.LayeredSkillSettingsSnapshot{}, err
		}
	} else if len(req.Values) > 0 {
		if _, err := d.settings.PatchSkillLayer(ctx, skill, layer, req.Values, resolvedDir); err != nil {
			return contracts.LayeredSkillSettingsSnapshot{}, err
		}
	}

	next, err := d.GetLayeredSkillSettings(ctx, skill, resolvedDir)
	if err != nil {
		return contracts.LayeredSkillSettingsSnapshot{}, err
	}
	if layer == contracts.LayerPerson {
		d.pushSkillSettings(ctx, skill, "")
	} else {
		d.pushSkillSettings(ctx, skill, resolvedDir)
	}
	d.emitStudioEvent(contracts.StudioEventSettingsChanged, map[string]any{"skill": skill})
	return next, nil
}

func applyPatchInMemory(base contracts.StudioSettings, patch contracts.StudioSettingsPatch) contracts.StudioSettings {
	clean := core.SanitizeSettingsPatch(&patch)
	out := base
	out.SchemaVersion = 1
	if clean.Mode != nil {
		out.Mode = *clean.Mode
	}
	if clean.Theme != nil {
		out.Theme = *clean.Theme
	}
	if clean.Hue != nil {
		out.Hue = *clean.Hue
	}
	if clean.Tint != nil {
		out.Tint = *clean.Tint
	}
	if clean.Vivid != nil {
		out.Vivid = *clean.Vivid
	}
	if clean.Side != nil {
		out.Side = *clean.Side
	}
	if clean.Motion != nil {
		out.Motion = *clean.Motion
	}
	if clean.Scale != nil {
		out.Scale = *clean.Scale
	}
	out.Calls = core.OverlayCallControls(out.Calls, clean.Calls)
	return out
}

func isSettingsPatchEmpty(p contracts.StudioSettingsPatch) bool {
	return p.Mode == nil &&
		p.Theme == nil &&
		p.Hue == nil &&
		p.Tint == nil &&
		p.Vivid == nil &&
		p.Side == nil &&
		p.Motion == nil &&
		p.Scale == nil &&
		p.Calls == nil
}

// PreviewSettings shows settings on every page without saving them.
func (d *Voss) PreviewSettings(ctx context.Context, patch contracts.StudioSettingsPatch, homeDir string) (contracts.StudioSettings, error) {
	current, err := d.GetSettings(ctx, homeDir)
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}
	merged := applyPatchInMemory(current, patch)
	d.pushAppearance(merged, homeDir)
	return merged, nil
}

// UpdateSettings persists settings changes in the target layer, shows them on every page, and tells Studio.
func (d *Voss) UpdateSettings(ctx context.Context, req SettingsUpdateRequest) (contracts.StudioSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	resolvedDir := d.resolveHomeDirFromParams(ctx, req.Home, req.HomeDir)
	layer := req.Layer
	if layer == "" {
		layer = contracts.LayerPerson
	}
	if layer != contracts.LayerPerson && resolvedDir == "" {
		return contracts.DefaultStudioSettings, fmt.Errorf(`Home is required to update "%s" settings`, layer)
	}

	if req.ResetKeys != nil {
		if _, err := d.settings.ResetLayer(ctx, layer, *req.ResetKeys, resolvedDir); err != nil {
			return contracts.DefaultStudioSettings, err
		}
	}
	if !isSettingsPatchEmpty(req.StudioSettingsPatch) {
		if _, err := d.settings.PatchLayer(ctx, layer, req.StudioSettingsPatch, resolvedDir); err != nil {
			return contracts.DefaultStudioSettings, err
		}
	}

	next, err := d.GetSettings(ctx, resolvedDir)
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}

	if layer == contracts.LayerPerson {
		seenDirs := make(map[string]struct{})
		d.slotsMu.RLock()
		for _, s := range d.slots {
			seenDirs[absCleanPath(s.getHomeDir())] = struct{}{}
		}
		d.slotsMu.RUnlock()
		d.settingsPagesMu.Lock()
		for _, page := range d.settingsPages {
			if page.homeDir == "" {
				seenDirs[""] = struct{}{}
			} else {
				seenDirs[absCleanPath(page.homeDir)] = struct{}{}
			}
		}
		d.settingsPagesMu.Unlock()
		for dir := range seenDirs {
			if effectiveForDir, dirErr := d.GetSettings(ctx, dir); dirErr == nil {
				d.pushAppearance(effectiveForDir, dir)
			}
		}
	} else {
		d.pushAppearance(next, resolvedDir)
	}
	// Each open Studio reads its own effective settings; these belong to one home.
	d.emitStudioEvent(contracts.StudioEventSettingsChanged, nil)
	return next, nil
}
