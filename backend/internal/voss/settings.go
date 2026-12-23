// Settings of Studio and of skills: the layers read as one, changed, and shown at once on every open page.
package voss

import (
	"cmp"
	"context"
	"fmt"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// layeredSettings merges the person's, the home's, and the local settings of Studio, and says where each comes from.
func (v *Voss) layeredSettings(ctx context.Context, homeDir string) (contracts.LayeredSettingsSnapshot, error) {
	person, err := v.settings.LoadLayer(ctx, contracts.LayerPerson, "")
	if err != nil {
		return contracts.LayeredSettingsSnapshot{}, err
	}
	layers := contracts.SettingsLayers{Person: person}
	if homeDir != "" {
		if home, err := v.settings.LoadLayer(ctx, contracts.LayerHome, homeDir); err == nil {
			layers.Home = &home
		}
		if local, err := v.settings.LoadLayer(ctx, contracts.LayerLocal, homeDir); err == nil {
			layers.Local = &local
		}
	}
	return core.MergeSettingsLayers(layers, v.settings.LayerFiles(homeDir)), nil
}

// studioSettings are the settings that count in a home, or the person's own without one.
func (v *Voss) studioSettings(ctx context.Context, homeDir string) (contracts.StudioSettings, error) {
	layered, err := v.layeredSettings(ctx, homeDir)
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}
	return layered.Effective, nil
}

// settingsChange is the body of PATCH /__api/settings.
type settingsChange struct {
	contracts.StudioSettingsPatch
	Layer     contracts.ConfigLayer         `json:"layer,omitempty"`
	ResetKeys *[]contracts.StudioSettingKey `json:"resetKeys,omitempty"`
}

// changeSettings changes one layer, the person's unless another is named, and shows the result on every page.
func (v *Voss) changeSettings(ctx context.Context, homeDir string, change settingsChange) (contracts.LayeredSettingsSnapshot, error) {
	layer, only, err := layerToChange(cmp.Or(change.Layer, contracts.LayerPerson), homeDir, "settings")
	if err != nil {
		return contracts.LayeredSettingsSnapshot{}, err
	}
	if change.ResetKeys != nil {
		if _, err := v.settings.ResetLayer(ctx, layer, *change.ResetKeys, homeDir); err != nil {
			return contracts.LayeredSettingsSnapshot{}, err
		}
	}
	if change.StudioSettingsPatch != (contracts.StudioSettingsPatch{}) {
		if _, err := v.settings.PatchLayer(ctx, layer, change.StudioSettingsPatch, homeDir); err != nil {
			return contracts.LayeredSettingsSnapshot{}, err
		}
	}
	next, err := v.layeredSettings(ctx, homeDir)
	if err != nil {
		return contracts.LayeredSettingsSnapshot{}, err
	}
	for _, page := range v.shownPages(only) {
		if own, err := v.studioSettings(ctx, page.homeDir); err == nil {
			page.send(contracts.VossToScreen{Type: "appearance_push", Settings: &own})
		}
	}
	v.tell(contracts.StudioEventSettingsChanged, nil) // each open Studio reads its own effective settings
	return next, nil
}

// previewSettings shows settings on every page without saving them.
func (v *Voss) previewSettings(ctx context.Context, homeDir string, patch contracts.StudioSettingsPatch) (contracts.StudioSettings, error) {
	settings, err := v.studioSettings(ctx, homeDir)
	if err != nil {
		return settings, err
	}
	settings = core.OverlaySettings(settings, patch)
	for _, page := range v.shownPages(homeDir) {
		page.send(contracts.VossToScreen{Type: "appearance_push", Settings: &settings})
	}
	return settings, nil
}

// skillSettings merges the layers of a skill's settings, and says where each comes from.
func (v *Voss) skillSettings(ctx context.Context, skill, homeDir string) (contracts.LayeredSkillSettingsSnapshot, error) {
	if !core.IsValidSlug(skill) {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf("invalid skill name %q", skill)
	}
	person, err := v.settings.LoadSkillLayer(ctx, skill, contracts.LayerPerson, "")
	if err != nil {
		return contracts.LayeredSkillSettingsSnapshot{}, err
	}
	layers := contracts.SkillSettingsLayers{Person: person}
	if homeDir != "" {
		layers.Home, _ = v.settings.LoadSkillLayer(ctx, skill, contracts.LayerHome, homeDir)
		layers.Local, _ = v.settings.LoadSkillLayer(ctx, skill, contracts.LayerLocal, homeDir)
	}
	return core.MergeSkillSettingsLayers(skill, layers, v.settings.LayerFiles(homeDir)), nil
}

// changeSkillSettings changes one layer of a skill's settings, as a page asked, and shows the result on every page of the skill.
func (v *Voss) changeSkillSettings(ctx context.Context, skill, homeDir string, req contracts.ScreenToVoss) (contracts.LayeredSkillSettingsSnapshot, error) {
	if !core.IsValidSlug(skill) {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf("invalid skill name %q", skill)
	}
	layer, only, err := layerToChange(req.Layer, homeDir, "settings")
	if err != nil {
		return contracts.LayeredSkillSettingsSnapshot{}, err
	}
	if req.Reset {
		_, err = v.settings.ResetSkillLayer(ctx, skill, layer, req.Keys, homeDir)
	} else if len(req.Values) > 0 {
		_, err = v.settings.PatchSkillLayer(ctx, skill, layer, req.Values, homeDir)
	}
	if err != nil {
		return contracts.LayeredSkillSettingsSnapshot{}, err
	}
	next, err := v.skillSettings(ctx, skill, homeDir)
	if err != nil {
		return contracts.LayeredSkillSettingsSnapshot{}, err
	}
	for _, page := range v.shownPages(only) {
		if page.skill != skill {
			continue
		}
		if own, err := v.skillSettings(ctx, skill, page.homeDir); err == nil {
			page.send(contracts.VossToScreen{Type: "skill_settings_push", SkillSettings: &own})
		}
	}
	v.tell(contracts.StudioEventSettingsChanged, map[string]any{"skill": skill})
	return next, nil
}

// layerToChange is the layer that is meant: the closest one, unless one is named. only is the one home it counts in, or
// "" for every home.
func layerToChange(asked contracts.ConfigLayer, homeDir, what string) (layer contracts.ConfigLayer, only string, err error) {
	layer = asked
	if layer == "" && homeDir != "" {
		layer = contracts.LayerLocal
	}
	if layer = cmp.Or(layer, contracts.LayerPerson); layer == contracts.LayerPerson {
		return layer, "", nil
	}
	if homeDir == "" {
		return "", "", fmt.Errorf(`Home is required to update "%s" %s`, layer, what)
	}
	return layer, homeDir, nil
}

// shownPage is an open page, and the skill and home whose settings it shows.
type shownPage struct {
	*screen
	skill   string
	homeDir string
}

// shownPages lists the open pages of one home, or of all when onlyHome is empty.
func (v *Voss) shownPages(onlyHome string) []shownPage {
	var pages []shownPage
	add := func(s *screen, homeDir string) {
		if onlyHome == "" || homeDir == onlyHome {
			pages = append(pages, shownPage{s, s.page.skill, homeDir})
		}
	}
	for _, baba := range v.liveBabas() {
		homeDir := v.abs(baba.facts().homeDir)
		for _, s := range baba.openScreens() {
			add(s, homeDir)
		}
	}
	v.settingsPagesMu.Lock()
	defer v.settingsPagesMu.Unlock()
	for s := range v.settingsPages {
		add(s, v.abs(s.page.homeDir))
	}
	return pages
}

// serveSettingsPage answers a page that shows the settings of a skill until its connection ends.
func (v *Voss) serveSettingsPage(s *screen) {
	v.settingsPagesMu.Lock()
	v.settingsPages[s] = true
	v.settingsPagesMu.Unlock()
	s.receive(func(msg contracts.ScreenToVoss) { v.answerSkillSettings(s, msg) })
	v.settingsPagesMu.Lock()
	delete(v.settingsPages, s)
	v.settingsPagesMu.Unlock()
	s.cancel()
}

func (v *Voss) reloadSettingsPages(skill string) {
	for _, page := range v.shownPages("") {
		if page.page.settings && page.skill == skill {
			page.send(contracts.VossToScreen{Type: "reload"})
		}
	}
}

// answerSkillSettings answers a page that reads or changes the settings of its skill.
func (v *Voss) answerSkillSettings(s *screen, msg contracts.ScreenToVoss) {
	ctx, skill, homeDir := context.Background(), s.page.skill, v.abs(s.page.homeDir)
	var settings contracts.LayeredSkillSettingsSnapshot
	var err error
	switch msg.Type {
	case "skill_settings_get":
		settings, err = v.skillSettings(ctx, skill, homeDir)
	case "skill_settings_patch":
		settings, err = v.changeSkillSettings(ctx, skill, homeDir, msg)
	default:
		return
	}
	frame := contracts.VossToScreen{Type: "skill_settings_result", ID: msg.ID, OK: err == nil, SkillSettings: &settings}
	if err != nil {
		frame.Error = &contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()}
	}
	s.send(frame)
}
