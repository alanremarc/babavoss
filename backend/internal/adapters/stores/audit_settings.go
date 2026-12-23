// FileAuditSettingsStore: whether babas are recorded and what counts as trouble, in the files of the three layers.
package stores

import (
	"context"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

var _ contracts.AuditSettingsStore = (*FileAuditSettingsStore)(nil)

// FileAuditSettingsStore reads and writes audit.json of each layer.
type FileAuditSettingsStore struct {
	layerFiles
	mu sync.Mutex
}

// NewFileAuditSettingsStore creates a store whose person layer lies in the data folder.
func NewFileAuditSettingsStore(paths DataPaths) *FileAuditSettingsStore {
	return &FileAuditSettingsStore{layerFiles: layerFiles{person: paths.AuditSettingsFile, inHome: "audit", called: "audit settings"}}
}

type auditSettingsFile struct {
	SchemaVersion int `json:"schemaVersion"`
	contracts.AuditSettingsPatch
}

func (s *FileAuditSettingsStore) load(layer contracts.ConfigLayer, homeDir string) (contracts.AuditSettingsPatch, error) {
	var held contracts.AuditSettingsPatch
	if err := s.read(layer, homeDir, &held); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	return core.SanitizeAuditSettingsPatch(&held), nil
}

// LoadLayer returns the audit settings one layer holds.
func (s *FileAuditSettingsStore) LoadLayer(ctx context.Context, layer contracts.ConfigLayer, homeDir string) (contracts.AuditSettingsPatch, error) {
	if err := ctx.Err(); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.load(layer, homeDir)
}

// PatchLayer lays the values set in patch over the ones a layer holds.
func (s *FileAuditSettingsStore) PatchLayer(ctx context.Context, layer contracts.ConfigLayer, patch contracts.AuditSettingsPatch, homeDir string) (contracts.AuditSettingsPatch, error) {
	if err := ctx.Err(); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	path, err := s.file(layer, homeDir)
	if err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load(layer, homeDir)
	if err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	next := core.PatchAuditSettings(held, patch)
	if err := writeJSON(path, auditSettingsFile{SchemaVersion: 1, AuditSettingsPatch: next}); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	return next, nil
}

// ResetLayer removes the file of a layer.
func (s *FileAuditSettingsStore) ResetLayer(ctx context.Context, layer contracts.ConfigLayer, homeDir string) (contracts.AuditSettingsPatch, error) {
	if err := ctx.Err(); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	path, err := s.file(layer, homeDir)
	if err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return contracts.AuditSettingsPatch{}, files.Remove(path)
}
