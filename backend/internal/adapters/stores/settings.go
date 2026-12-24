// FileSettingsStore: what the person set for Studio and for skills, in one file of the data folder.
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

// FileSettingsStore reads and writes settings.json.
type FileSettingsStore struct {
	path string
	mu   sync.Mutex
}

// NewFileSettingsStore creates a store in the data folder.
func NewFileSettingsStore(paths DataPaths) *FileSettingsStore {
	return &FileSettingsStore{path: paths.SettingsFile}
}

type settingsFile struct {
	SchemaVersion int `json:"schemaVersion"`
	contracts.StudioSettingsPatch
	Skills map[string]map[string]any `json:"skills,omitempty"`
}

// File is where the settings are kept.
func (s *FileSettingsStore) File() string { return s.path }

func (s *FileSettingsStore) load(ctx context.Context) (settingsFile, error) {
	if err := ctx.Err(); err != nil {
		return settingsFile{}, err
	}
	var held settingsFile
	if _, err := readJSON(s.path, &held); err != nil {
		return settingsFile{}, err
	}
	held.StudioSettingsPatch = core.SanitizeSettingsPatch(&held.StudioSettingsPatch)
	held.Skills = core.SanitizeSkillSettings(held.Skills)
	return held, nil
}

// save writes the file, or removes it when nothing is set.
func (s *FileSettingsStore) save(held settingsFile) error {
	held.SchemaVersion = 1
	held.StudioSettingsPatch = core.SanitizeSettingsPatch(&held.StudioSettingsPatch)
	held.Skills = core.SanitizeSkillSettings(held.Skills)
	if held.StudioSettingsPatch == (contracts.StudioSettingsPatch{}) && held.Skills == nil {
		return files.Remove(s.path)
	}
	return writeJSON(s.path, held)
}

func (s *FileSettingsStore) change(ctx context.Context, change func(held *settingsFile)) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load(ctx)
	if err != nil {
		return err
	}
	change(&held)
	return s.save(held)
}

// Load returns what the person set for Studio.
func (s *FileSettingsStore) Load(ctx context.Context) (contracts.StudioSettingsPatch, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load(ctx)
	return held.StudioSettingsPatch, err
}

// Patch lays the values set in patch over the ones the person set.
func (s *FileSettingsStore) Patch(ctx context.Context, patch contracts.StudioSettingsPatch) error {
	return s.change(ctx, func(held *settingsFile) {
		held.StudioSettingsPatch = core.PatchSettings(held.StudioSettingsPatch, patch)
	})
}

// Reset drops the values of keys, or all of them when no key is given. The settings of skills stay.
func (s *FileSettingsStore) Reset(ctx context.Context, keys []contracts.StudioSettingKey) error {
	return s.change(ctx, func(held *settingsFile) {
		held.StudioSettingsPatch = core.ResetSettings(held.StudioSettingsPatch, keys)
	})
}

func checkSkillName(skill string) error {
	if !core.IsValidSlug(skill) {
		return fmt.Errorf("invalid skill name %q", skill)
	}
	return nil
}

func (s *FileSettingsStore) changeSkill(ctx context.Context, skill string, change func(held map[string]any) map[string]any) error {
	if err := checkSkillName(skill); err != nil {
		return err
	}
	return s.change(ctx, func(held *settingsFile) {
		if held.Skills == nil {
			held.Skills = make(map[string]map[string]any)
		}
		held.Skills[skill] = change(held.Skills[skill])
	})
}

// LoadSkill returns what the person set for a skill. It is empty when that is nothing.
func (s *FileSettingsStore) LoadSkill(ctx context.Context, skill string) (map[string]any, error) {
	if err := checkSkillName(skill); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load(ctx)
	if err != nil {
		return nil, err
	}
	return core.CloneSkillSettingsMap(held.Skills[skill]), nil
}

// PatchSkill lays values over the ones the person set for a skill. A nil value drops its key.
func (s *FileSettingsStore) PatchSkill(ctx context.Context, skill string, values map[string]any) error {
	return s.changeSkill(ctx, skill, func(held map[string]any) map[string]any {
		return core.PatchSkillSettings(held, values)
	})
}

// ResetSkill drops keys of a skill's settings, or all of them when no key is given.
func (s *FileSettingsStore) ResetSkill(ctx context.Context, skill string, keys []string) error {
	return s.changeSkill(ctx, skill, func(held map[string]any) map[string]any {
		return core.ResetSkillSettings(held, keys)
	})
}
