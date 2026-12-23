// FileSettingsStore: the settings of Studio and of skills, in the files of the person, a home, and a checkout.
package stores

import (
	"context"
	"fmt"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

var _ contracts.SettingsStore = (*FileSettingsStore)(nil)

// FileSettingsStore reads and writes settings.json of each layer.
type FileSettingsStore struct {
	layerFiles
	mu sync.Mutex
}

// NewFileSettingsStore creates a store whose person layer lies in the data folder.
func NewFileSettingsStore(paths DataPaths) *FileSettingsStore {
	return &FileSettingsStore{layerFiles: layerFiles{person: paths.SettingsFile, inHome: "settings", called: "settings"}}
}

type settingsFile struct {
	SchemaVersion int `json:"schemaVersion"`
	contracts.StudioSettingsPatch
	Skills map[string]map[string]any `json:"skills,omitempty"`
}

func (s *FileSettingsStore) load(layer contracts.ConfigLayer, homeDir string) (settingsFile, error) {
	var held settingsFile
	if err := s.read(layer, homeDir, &held); err != nil {
		return settingsFile{}, err
	}
	held.StudioSettingsPatch = core.SanitizeSettingsPatch(&held.StudioSettingsPatch)
	held.Skills = core.SanitizeSkillSettings(held.Skills)
	return held, nil
}

// save writes a layer, or removes its file when the layer holds nothing.
func (s *FileSettingsStore) save(layer contracts.ConfigLayer, homeDir string, held settingsFile) error {
	path, err := s.file(layer, homeDir)
	if err != nil {
		return err
	}
	held.SchemaVersion = 1
	held.StudioSettingsPatch = core.SanitizeSettingsPatch(&held.StudioSettingsPatch)
	held.Skills = core.SanitizeSkillSettings(held.Skills)
	if held.StudioSettingsPatch == (contracts.StudioSettingsPatch{}) && held.Skills == nil {
		return files.Remove(path)
	}
	return writeJSON(path, held)
}

// Load returns the settings of the person, with the defaults where they set none.
func (s *FileSettingsStore) Load(ctx context.Context) (contracts.StudioSettings, error) {
	if err := ctx.Err(); err != nil {
		return contracts.DefaultStudioSettings, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var person contracts.StudioSettingsPatch
	if err := s.read(contracts.LayerPerson, "", &person); err != nil {
		return contracts.DefaultStudioSettings, err
	}
	return core.MergeSettingsLayers(contracts.SettingsLayers{Person: person}, contracts.LayerFiles{}).Effective, nil
}

// LoadLayer returns the settings one layer holds.
func (s *FileSettingsStore) LoadLayer(ctx context.Context, layer contracts.ConfigLayer, homeDir string) (contracts.StudioSettingsPatch, error) {
	if err := ctx.Err(); err != nil {
		return contracts.StudioSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load(layer, homeDir)
	return held.StudioSettingsPatch, err
}

func (s *FileSettingsStore) change(ctx context.Context, layer contracts.ConfigLayer, homeDir string, change func(held *settingsFile)) (settingsFile, error) {
	if err := ctx.Err(); err != nil {
		return settingsFile{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load(layer, homeDir)
	if err != nil {
		return settingsFile{}, err
	}
	change(&held)
	if err := s.save(layer, homeDir, held); err != nil {
		return settingsFile{}, err
	}
	return held, nil
}

// PatchLayer lays the values set in patch over the ones a layer holds.
func (s *FileSettingsStore) PatchLayer(ctx context.Context, layer contracts.ConfigLayer, patch contracts.StudioSettingsPatch, homeDir string) (contracts.StudioSettingsPatch, error) {
	held, err := s.change(ctx, layer, homeDir, func(held *settingsFile) {
		held.StudioSettingsPatch = core.PatchSettings(held.StudioSettingsPatch, patch)
	})
	return held.StudioSettingsPatch, err
}

// ResetLayer drops the values of keys, or all of them when no key is given. The settings of skills stay.
func (s *FileSettingsStore) ResetLayer(ctx context.Context, layer contracts.ConfigLayer, keys []contracts.StudioSettingKey, homeDir string) (contracts.StudioSettingsPatch, error) {
	held, err := s.change(ctx, layer, homeDir, func(held *settingsFile) {
		held.StudioSettingsPatch = core.ResetSettings(held.StudioSettingsPatch, keys)
	})
	return held.StudioSettingsPatch, err
}

func (s *FileSettingsStore) changeSkill(ctx context.Context, skill string, layer contracts.ConfigLayer, homeDir string, change func(held map[string]any) map[string]any) (map[string]any, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if !core.IsValidSlug(skill) {
		return nil, fmt.Errorf("invalid skill name %q", skill)
	}
	var values map[string]any
	_, err := s.change(ctx, layer, homeDir, func(held *settingsFile) {
		values = change(held.Skills[skill])
		if held.Skills == nil {
			held.Skills = make(map[string]map[string]any)
		}
		held.Skills[skill] = values
	})
	if err != nil {
		return nil, err
	}
	return skillValues(values), nil
}

// skillValues is a copy of what a layer holds for a skill, or nil when that is nothing.
func skillValues(held map[string]any) map[string]any {
	if len(held) == 0 {
		return nil
	}
	return core.CloneSkillSettingsMap(held)
}

// LoadSkillLayer returns the settings one layer holds for a skill, or nil.
func (s *FileSettingsStore) LoadSkillLayer(ctx context.Context, skill string, layer contracts.ConfigLayer, homeDir string) (map[string]any, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if !core.IsValidSlug(skill) {
		return nil, fmt.Errorf("invalid skill name %q", skill)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load(layer, homeDir)
	if err != nil {
		return nil, err
	}
	return skillValues(held.Skills[skill]), nil
}

// PatchSkillLayer lays values over the ones a layer holds for a skill. A nil value drops its key.
func (s *FileSettingsStore) PatchSkillLayer(ctx context.Context, skill string, layer contracts.ConfigLayer, values map[string]any, homeDir string) (map[string]any, error) {
	return s.changeSkill(ctx, skill, layer, homeDir, func(held map[string]any) map[string]any {
		return core.PatchSkillSettings(held, values)
	})
}

// ResetSkillLayer drops keys of a skill's settings, or all of them when no key is given.
func (s *FileSettingsStore) ResetSkillLayer(ctx context.Context, skill string, layer contracts.ConfigLayer, keys []string, homeDir string) (map[string]any, error) {
	return s.changeSkill(ctx, skill, layer, homeDir, func(held map[string]any) map[string]any {
		return core.ResetSkillSettings(held, keys)
	})
}
