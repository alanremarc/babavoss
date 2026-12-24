// FileAuditSettingsStore: what the person set for the audit, in one file of the data folder.
package stores

import (
	"context"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

var _ contracts.AuditSettingsStore = (*FileAuditSettingsStore)(nil)

// FileAuditSettingsStore reads and writes audit.json.
type FileAuditSettingsStore struct {
	path string
	mu   sync.Mutex
}

// NewFileAuditSettingsStore creates a store in the data folder.
func NewFileAuditSettingsStore(paths DataPaths) *FileAuditSettingsStore {
	return &FileAuditSettingsStore{path: paths.AuditSettingsFile}
}

type auditSettingsFile struct {
	SchemaVersion int `json:"schemaVersion"`
	contracts.AuditSettingsPatch
}

// File is where the audit settings are kept.
func (s *FileAuditSettingsStore) File() string { return s.path }

func (s *FileAuditSettingsStore) load(ctx context.Context) (contracts.AuditSettingsPatch, error) {
	if err := ctx.Err(); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	var held contracts.AuditSettingsPatch
	if _, err := readJSON(s.path, &held); err != nil {
		return contracts.AuditSettingsPatch{}, err
	}
	return core.SanitizeAuditSettingsPatch(&held), nil
}

// Load returns what the person set.
func (s *FileAuditSettingsStore) Load(ctx context.Context) (contracts.AuditSettingsPatch, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.load(ctx)
}

// Patch lays the values set in patch over the ones the person set.
func (s *FileAuditSettingsStore) Patch(ctx context.Context, patch contracts.AuditSettingsPatch) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load(ctx)
	if err != nil {
		return err
	}
	return writeJSON(s.path, auditSettingsFile{SchemaVersion: 1, AuditSettingsPatch: core.PatchAuditSettings(held, patch)})
}

// Reset removes the file, so the defaults count again.
func (s *FileAuditSettingsStore) Reset(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return files.Remove(s.path)
}
