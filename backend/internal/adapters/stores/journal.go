// FileJournalStore: agent journal at <project>/.baba/journal.local.json, or journal.json under SURFACE_HOME outside a project.
package stores

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// FileJournalStore keeps each journal as one small schema-versioned JSON file, like its .baba/*.local.json siblings,
// so the ignore pattern workspaces already carry for local config covers it too.
type FileJournalStore struct {
	mu    sync.Mutex
	paths SurfaceHomePaths
}

// NewFileJournalStore creates a FileJournalStore whose user-level journal lives at paths.JournalFile.
func NewFileJournalStore(paths SurfaceHomePaths) *FileJournalStore {
	return &FileJournalStore{paths: paths}
}

// File returns the journal path for projectDir, or the user-level journal when projectDir is empty.
func (s *FileJournalStore) File(projectDir string) string {
	if strings.TrimSpace(projectDir) == "" {
		return s.paths.JournalFile
	}
	return ProjectConfigFile(projectDir, "journal", contracts.LayerLocal)
}

func (s *FileJournalStore) load(filePath string) (contracts.JournalFile, error) {
	empty := contracts.JournalFile{SchemaVersion: 1, Entries: []contracts.JournalEntry{}}
	raw, err := os.ReadFile(filePath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return empty, nil
		}
		return empty, err
	}
	if strings.TrimSpace(string(raw)) == "" {
		return empty, nil
	}
	var file contracts.JournalFile
	if err := json.Unmarshal(raw, &file); err != nil {
		// Refuse to overwrite testimony we cannot parse.
		return empty, fmt.Errorf("journal %q is not valid JSON: %w", filePath, err)
	}
	if file.Entries == nil {
		file.Entries = []contracts.JournalEntry{}
	}
	file.SchemaVersion = 1
	return file, nil
}

// Append adds entry to the journal for projectDir, dropping the oldest entries past MaxJournalEntries.
func (s *FileJournalStore) Append(ctx context.Context, projectDir string, entry contracts.JournalEntry) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	filePath := s.File(projectDir)
	file, err := s.load(filePath)
	if err != nil {
		return err
	}
	entry.Stale = false
	file.Entries = append(file.Entries, entry)
	if over := len(file.Entries) - contracts.MaxJournalEntries; over > 0 {
		file.Entries = file.Entries[over:]
	}
	bytes, err := marshalIndentedLine(file)
	if err != nil {
		return err
	}
	return WriteFileAtomic(filePath, bytes)
}

// Read returns the journal for projectDir, oldest first.
func (s *FileJournalStore) Read(ctx context.Context, projectDir string) ([]contracts.JournalEntry, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	file, err := s.load(s.File(projectDir))
	if err != nil {
		return nil, err
	}
	return file.Entries, nil
}
