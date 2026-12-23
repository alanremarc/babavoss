// FileJournalStore: one agent journal per home under state/journals/, or state/journal.json outside a home.
package stores

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// FileJournalStore keeps each journal as one small schema-versioned JSON file in the data folder, so an entry
// neither dirties a repository nor disappears with the worktree it was written in.
type FileJournalStore struct {
	mu    sync.Mutex
	paths DataPaths
}

// NewFileJournalStore creates a FileJournalStore whose journal outside a home lives at paths.JournalFile.
func NewFileJournalStore(paths DataPaths) *FileJournalStore {
	return &FileJournalStore{paths: paths}
}

// File returns the journal path for homeDir, or the journal outside a home when homeDir is empty.
func (s *FileJournalStore) File(homeDir string) string {
	if strings.TrimSpace(homeDir) == "" {
		return s.paths.JournalFile
	}
	dir := absPath(homeDir)
	sum := sha256.Sum256([]byte(dir))
	return filepath.Join(s.paths.JournalsDir, fmt.Sprintf("%s-%x.json", filepath.Base(dir), sum[:4]))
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
		// Never write over a journal that cannot be read.
		return empty, fmt.Errorf("journal %q is not valid JSON: %w", filePath, err)
	}
	if file.Entries == nil {
		file.Entries = []contracts.JournalEntry{}
	}
	file.SchemaVersion = 1
	return file, nil
}

// Append adds entry to the journal for homeDir, dropping the oldest entries past MaxJournalEntries.
func (s *FileJournalStore) Append(ctx context.Context, homeDir string, entry contracts.JournalEntry) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	filePath := s.File(homeDir)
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

// Read returns the journal for homeDir, oldest first.
func (s *FileJournalStore) Read(ctx context.Context, homeDir string) ([]contracts.JournalEntry, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	file, err := s.load(s.File(homeDir))
	if err != nil {
		return nil, err
	}
	return file.Entries, nil
}
