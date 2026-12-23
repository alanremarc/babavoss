// FileVossStore: the file by which a running voss is found, and the list of babas that were open, so that a restarted voss opens them again.
package stores

import (
	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var _ contracts.VossStore = (*FileVossStore)(nil)

// FileVossStore keeps what a voss says of itself in the data folder.
type FileVossStore struct{ paths DataPaths }

// NewFileVossStore creates a store in the data folder at paths.
func NewFileVossStore(paths DataPaths) *FileVossStore {
	return &FileVossStore{paths: paths}
}

// Running returns what the running voss wrote of itself, or nil when none did.
func (s *FileVossStore) Running() (*contracts.VossInfo, error) {
	var info contracts.VossInfo
	if found, err := readJSON(s.paths.VossFile, &info); err != nil || !found {
		return nil, err
	}
	return &info, nil
}

// SetRunning says that this voss runs.
func (s *FileVossStore) SetRunning(info contracts.VossInfo) error {
	return writeJSON(s.paths.VossFile, info)
}

// ClearRunning says that no voss runs any more.
func (s *FileVossStore) ClearRunning() error {
	return files.Remove(s.paths.VossFile)
}

type openBabasFile struct {
	SchemaVersion int                        `json:"schemaVersion"`
	Babas         []contracts.OpenBabaRecord `json:"babas"`
}

// SetOpenBabas saves the list of open babas.
func (s *FileVossStore) SetOpenBabas(babas []contracts.OpenBabaRecord) error {
	if babas == nil {
		babas = []contracts.OpenBabaRecord{}
	}
	return writeJSON(s.paths.OpenBabasFile, openBabasFile{SchemaVersion: 1, Babas: babas})
}

// OpenBabas reads the list of babas that were open, or nil when there is none.
func (s *FileVossStore) OpenBabas() ([]contracts.OpenBabaRecord, error) {
	var held openBabasFile
	if found, err := readNamedJSON(s.paths.OpenBabasFile, &held); err != nil || !found {
		return nil, err
	}
	out := make([]contracts.OpenBabaRecord, 0, len(held.Babas))
	seen := make(map[string]bool)
	for _, rec := range held.Babas {
		if rec.BabaID == "" || rec.Skill == "" || seen[rec.BabaID] {
			continue
		}
		seen[rec.BabaID] = true
		out = append(out, rec)
	}
	return out, nil
}
