// Settings of Studio and of skills: what the person set, read, changed, and shown at once on every open page.
package voss

import (
	"context"
	"maps"
	"slices"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// settingsSnapshot returns the settings of Studio, and which of them the person set.
func (v *Voss) settingsSnapshot(ctx context.Context) (contracts.SettingsSnapshot, error) {
	set, err := v.settings.Load(ctx)
	return contracts.SettingsSnapshot{
		Effective: core.OverlaySettings(contracts.DefaultStudioSettings, set),
		Set:       set,
		File:      v.settings.File(),
	}, err
}

// studioSettings are the settings that count.
func (v *Voss) studioSettings(ctx context.Context) (contracts.StudioSettings, error) {
	snapshot, err := v.settingsSnapshot(ctx)
	return snapshot.Effective, err
}

// settingsChange is the body of PATCH /__api/settings.
type settingsChange struct {
	contracts.StudioSettingsPatch
	ResetKeys *[]contracts.StudioSettingKey `json:"resetKeys,omitempty"`
}

// changeSettings changes what the person set, and shows the result on every page.
func (v *Voss) changeSettings(ctx context.Context, change settingsChange) (contracts.SettingsSnapshot, error) {
	if change.ResetKeys != nil {
		if err := v.settings.Reset(ctx, *change.ResetKeys); err != nil {
			return contracts.SettingsSnapshot{}, err
		}
	}
	if change.StudioSettingsPatch != (contracts.StudioSettingsPatch{}) {
		if err := v.settings.Patch(ctx, change.StudioSettingsPatch); err != nil {
			return contracts.SettingsSnapshot{}, err
		}
	}
	next, err := v.settingsSnapshot(ctx)
	if err != nil {
		return contracts.SettingsSnapshot{}, err
	}
	v.showSettings(next.Effective)
	v.tell(contracts.StudioEventSettingsChanged, nil) // each open Studio reads them again
	return next, nil
}

// previewSettings shows settings on every page without saving them.
func (v *Voss) previewSettings(ctx context.Context, patch contracts.StudioSettingsPatch) (contracts.StudioSettings, error) {
	settings, err := v.studioSettings(ctx)
	if err != nil {
		return settings, err
	}
	settings = core.OverlaySettings(settings, patch)
	v.showSettings(settings)
	return settings, nil
}

func (v *Voss) showSettings(settings contracts.StudioSettings) {
	for _, page := range v.shownPages() {
		page.send(contracts.VossToScreen{Type: "appearance_push", Settings: &settings})
	}
}

// skillSettings returns what the person set for a skill.
func (v *Voss) skillSettings(ctx context.Context, skill string) (contracts.SkillSettingsSnapshot, error) {
	set, err := v.settings.LoadSkill(ctx, skill)
	if err != nil {
		return contracts.SkillSettingsSnapshot{}, err
	}
	return contracts.SkillSettingsSnapshot{Skill: skill, Set: set, File: v.settings.File()}, nil
}

// changeSkillSettings changes a skill's settings, as a page asked, and shows the result on every page of the skill.
func (v *Voss) changeSkillSettings(ctx context.Context, skill string, req contracts.ScreenToVoss) (contracts.SkillSettingsSnapshot, error) {
	var err error
	if req.Reset {
		err = v.settings.ResetSkill(ctx, skill, req.Keys)
	} else if len(req.Values) > 0 {
		err = v.settings.PatchSkill(ctx, skill, req.Values)
	}
	if err != nil {
		return contracts.SkillSettingsSnapshot{}, err
	}
	next, err := v.skillSettings(ctx, skill)
	if err != nil {
		return contracts.SkillSettingsSnapshot{}, err
	}
	for _, page := range v.shownPages() {
		if page.page.skill == skill {
			page.send(contracts.VossToScreen{Type: "skill_settings_push", SkillSettings: &next})
		}
	}
	v.tell(contracts.StudioEventSettingsChanged, map[string]any{"skill": skill})
	return next, nil
}

// shownPages lists the open pages: the screens of babas, and the settings pages of skills.
func (v *Voss) shownPages() []*screen {
	var pages []*screen
	for _, baba := range v.liveBabas() {
		pages = append(pages, baba.openScreens()...)
	}
	v.settingsPagesMu.Lock()
	defer v.settingsPagesMu.Unlock()
	return slices.AppendSeq(pages, maps.Keys(v.settingsPages))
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
	for _, page := range v.shownPages() {
		if page.page.settings && page.page.skill == skill {
			page.send(contracts.VossToScreen{Type: "reload"})
		}
	}
}

// answerSkillSettings answers a page that reads or changes the settings of its skill.
func (v *Voss) answerSkillSettings(s *screen, msg contracts.ScreenToVoss) {
	ctx, skill := context.Background(), s.page.skill
	var settings contracts.SkillSettingsSnapshot
	var err error
	switch msg.Type {
	case "skill_settings_get":
		settings, err = v.skillSettings(ctx, skill)
	case "skill_settings_patch":
		settings, err = v.changeSkillSettings(ctx, skill, msg)
	default:
		return
	}
	frame := contracts.VossToScreen{Type: "skill_settings_result", ID: msg.ID, OK: err == nil, SkillSettings: &settings}
	if err != nil {
		frame.Error = &contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()}
	}
	s.send(frame)
}
