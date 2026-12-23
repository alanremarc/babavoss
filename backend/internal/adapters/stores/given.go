// FileGivenStore: the firmware files each home was given, in given.json.
package stores

import (
	"slices"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var _ contracts.GivenStore = (*FileGivenStore)(nil)

// FileGivenStore keeps the paths in the data folder, never in a home, since they are true on this machine only.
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
	// Homes holds the paths by the folder of the home, the last one given first.
	Homes map[string][]string `json:"homes"`
}

func (s *FileGivenStore) load() (givenFile, error) {
	held := givenFile{SchemaVersion: 1}
	_, err := readNamedJSON(s.path, &held)
	if held.Homes == nil {
		held.Homes = make(map[string][]string)
	}
	return held, err
}

// Paths returns the paths given to a home, the last one first.
func (s *FileGivenStore) Paths(homeDir string) ([]string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load()
	return held.Homes[files.Abs(homeDir)], err
}

// Give remembers a path for a home, before every path it was given earlier.
func (s *FileGivenStore) Give(homeDir, file string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	held, err := s.load()
	if err != nil {
		return err
	}
	home, file := files.Abs(homeDir), files.Abs(file)
	others := slices.DeleteFunc(held.Homes[home], func(given string) bool { return given == file })
	held.Homes[home] = append([]string{file}, others...)
	return writeJSON(s.path, held)
}
