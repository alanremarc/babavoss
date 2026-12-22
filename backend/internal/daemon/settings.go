// Layered Studio and per-skill settings, and their live push to open pages.
package daemon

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
	Layered   bool                          `json:"layered,omitempty"`
}

// GetLayeredSettings merges user, home, and local Studio settings layers with provenance.
func (d *Daemon) GetLayeredSettings(ctx context.Context, homeDir string) (contracts.LayeredSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	files := d.settings.LayerFiles(homeDir)
	user, err := d.settings.LoadLayer(ctx, contracts.LayerUser, "")
	if err != nil {
		return contracts.LayeredSettingsSnapshot{}, err
	}
	inputs := core.SettingsLayerInputs{User: &user}
	if homeDir != "" {
		if proj, pErr := d.settings.LoadLayer(ctx, contracts.LayerHome, homeDir); pErr == nil {
			inputs.Home = &proj
		}
		if loc, lErr := d.settings.LoadLayer(ctx, contracts.LayerLocal, homeDir); lErr == nil {
			inputs.Local = &loc
		}
	}
	return core.MergeSettingsLayers(inputs, files), nil
}

// GetSettings returns the effective StudioSettings (optionally merged for homeDir).
func (d *Daemon) GetSettings(ctx context.Context, homeDir string) (contracts.StudioSettings, error) {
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

func (d *Daemon) pushAppearanceToSlots(settings contracts.StudioSettings, onlyHomeDir string) {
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

	settingsCopy := settings
	for _, slot := range slots {
		if target != "" && absCleanPath(slot.getHomeDir()) != target {
			continue
		}
		slot.mu.Lock()
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			if c.role == contracts.ClientRoleBrowser {
				clients = append(clients, c)
			}
		}
		slot.mu.Unlock()

		for _, c := range clients {
			c.send(contracts.RpcDaemonToClient{
				Type:     "appearance_push",
				Settings: &settingsCopy,
			})
		}
	}

	d.settingsClientsMu.Lock()
	scList := make([]*settingsSocketClient, 0, len(d.settingsClients))
	for _, sc := range d.settingsClients {
		if target != "" && absCleanPath(sc.homeDir) != target {
			continue
		}
		scList = append(scList, sc)
	}
	d.settingsClientsMu.Unlock()

	for _, sc := range scList {
		sc.send(contracts.RpcDaemonToClient{
			Type:     "appearance_push",
			Settings: &settingsCopy,
		})
	}
}

func (d *Daemon) reloadSettingsClients(skill string) {
	d.settingsClientsMu.Lock()
	targets := make([]*settingsSocketClient, 0)
	for _, sc := range d.settingsClients {
		if sc.skill == skill {
			targets = append(targets, sc)
		}
	}
	d.settingsClientsMu.Unlock()

	for _, sc := range targets {
		sc.send(contracts.RpcDaemonToClient{Type: "reload"})
	}
}

// GetLayeredSkillSettings merges per-skill settings in user -> home -> local order with provenance.
func (d *Daemon) GetLayeredSkillSettings(ctx context.Context, skill, homeDir string) (contracts.LayeredSkillSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if !core.IsValidSlug(skill) {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf("invalid skill name %q", skill)
	}
	files := d.settings.LayerFiles(homeDir)
	user, err := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerUser, "")
	if err != nil {
		return contracts.LayeredSkillSettingsSnapshot{}, err
	}
	inputs := core.SkillSettingsLayerInputs{User: user}
	if homeDir != "" {
		if proj, pErr := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerHome, homeDir); pErr == nil && proj != nil {
			inputs.Home = proj
		}
		if loc, lErr := d.settings.LoadSkillLayer(ctx, skill, contracts.LayerLocal, homeDir); lErr == nil && loc != nil {
			inputs.Local = loc
		}
	}
	return core.MergeSkillSettingsLayers(skill, inputs, files), nil
}

func (d *Daemon) pushSkillSettings(ctx context.Context, skill, onlyHomeDir string) {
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
		if snap, ok := cache[key]; ok {
			return snap, true
		}
		snap, err := d.GetLayeredSkillSettings(ctx, skill, key)
		if err != nil {
			return contracts.LayeredSkillSettingsSnapshot{}, false
		}
		cache[key] = snap
		return snap, true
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
		snap, ok := resolveFor(normDir)
		if !ok {
			continue
		}
		slot.mu.Lock()
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			if c.role == contracts.ClientRoleBrowser {
				clients = append(clients, c)
			}
		}
		slot.mu.Unlock()
		snapCopy := snap
		for _, c := range clients {
			c.send(contracts.RpcDaemonToClient{
				Type:          "skill_settings_push",
				SkillSettings: &snapCopy,
			})
		}
	}

	d.settingsClientsMu.Lock()
	scList := make([]*settingsSocketClient, 0, len(d.settingsClients))
	for _, sc := range d.settingsClients {
		if sc.skill == skill {
			scList = append(scList, sc)
		}
	}
	d.settingsClientsMu.Unlock()

	for _, sc := range scList {
		normDir := ""
		if sc.homeDir != "" {
			normDir = absCleanPath(sc.homeDir)
		}
		if target != "" && normDir != target {
			continue
		}
		snap, ok := resolveFor(normDir)
		if !ok {
			continue
		}
		snapCopy := snap
		sc.send(contracts.RpcDaemonToClient{
			Type:          "skill_settings_push",
			SkillSettings: &snapCopy,
		})
	}
}

// UpdateSkillSettings persists per-skill settings changes in the requested layer and pushes live updates to connected tabs/settings frames.
func (d *Daemon) UpdateSkillSettings(ctx context.Context, skill string, req contracts.ApiSkillSettingsPatchRequest) (contracts.LayeredSkillSettingsSnapshot, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if !core.IsValidSlug(skill) {
		return contracts.LayeredSkillSettingsSnapshot{}, fmt.Errorf("invalid skill name %q", skill)
	}
	resolvedDir := d.resolveHomeDirFromParams(ctx, req.Home, req.HomeDir)
	layer := req.Layer
	if layer == "" {
		if resolvedDir != "" {
			layer = contracts.LayerLocal
		} else {
			layer = contracts.LayerUser
		}
	}
	if layer != contracts.LayerUser && resolvedDir == "" {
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
	if layer == contracts.LayerUser {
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

// PreviewSettings broadcasts live appearance_push over WS without persisting to disk.
func (d *Daemon) PreviewSettings(ctx context.Context, patch contracts.StudioSettingsPatch, homeDir string) (contracts.StudioSettings, error) {
	current, err := d.GetSettings(ctx, homeDir)
	if err != nil {
		return contracts.DefaultStudioSettings, err
	}
	merged := applyPatchInMemory(current, patch)
	d.pushAppearanceToSlots(merged, homeDir)
	return merged, nil
}

// UpdateSettings persists settings changes in the target layer, pushes appearance_push to browsers, and emits settings_changed SSE.
func (d *Daemon) UpdateSettings(ctx context.Context, req SettingsUpdateRequest) (contracts.StudioSettings, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	resolvedDir := d.resolveHomeDirFromParams(ctx, req.Home, req.HomeDir)
	layer := req.Layer
	if layer == "" {
		layer = contracts.LayerUser
	}
	if layer != contracts.LayerUser && resolvedDir == "" {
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

	if layer == contracts.LayerUser {
		seenDirs := make(map[string]struct{})
		d.slotsMu.RLock()
		for _, s := range d.slots {
			seenDirs[absCleanPath(s.getHomeDir())] = struct{}{}
		}
		d.slotsMu.RUnlock()
		d.settingsClientsMu.Lock()
		for _, sc := range d.settingsClients {
			if sc.homeDir == "" {
				seenDirs[""] = struct{}{}
			} else {
				seenDirs[absCleanPath(sc.homeDir)] = struct{}{}
			}
		}
		d.settingsClientsMu.Unlock()
		for dir := range seenDirs {
			if effectiveForDir, dirErr := d.GetSettings(ctx, dir); dirErr == nil {
				d.pushAppearanceToSlots(effectiveForDir, dir)
			}
		}
	} else {
		d.pushAppearanceToSlots(next, resolvedDir)
	}
	// Each open Studio reads its own effective settings; these belong to one home.
	d.emitStudioEvent(contracts.StudioEventSettingsChanged, nil)
	return next, nil
}
