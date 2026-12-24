// FileGivenStore: the firmware files the voss was given outside any skill, in given.json.
package stores

import (
	"slices"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var _ contracts.GivenStore = (*FileGivenStore)(nil)

// FileGivenStore keeps the paths in the data folder.
type FileGivenStore struct {
	mu   sync.Mutex
	path string
}

// NewFileGivenStore creates a store over the list in the data folder.
func NewFileGivenStore(paths DataPaths) *FileGivenStore {
	return &FileGivenStore{path: paths.GivenFile}
}

type givenFile struct {
	SchemaVersion int `json:"schemaVersion"`
	// Paths holds the last one given first.
	Paths []string `json:"paths"`
}

// Paths returns the paths, the last one given first.
func (s *FileGivenStore) Paths() ([]string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var held givenFile
	_, err := readNamedJSON(s.path, &held)
	return held.Paths, err
}

// Give remembers a path, before every path given earlier.
func (s *FileGivenStore) Give(file string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	var held givenFile
	if _, err := readNamedJSON(s.path, &held); err != nil {
		return err
	}
	file = files.Abs(file)
	others := slices.DeleteFunc(held.Paths, func(given string) bool { return given == file })
	return writeJSON(s.path, givenFile{SchemaVersion: 1, Paths: append([]string{file}, others...)})
}
