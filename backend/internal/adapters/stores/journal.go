// FileJournalStore: one agent journal per folder under state/journals/, or state/journal.json for none.
package stores

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var _ contracts.JournalStore = (*FileJournalStore)(nil)

// FileJournalStore keeps each journal as one small schema-versioned JSON file in the data folder, so an entry
// neither dirties a repository nor disappears with the worktree it was written in.
type FileJournalStore struct {
	mu    sync.Mutex
	paths DataPaths
}

// NewFileJournalStore creates a FileJournalStore whose journal for no folder lives at paths.JournalFile.
func NewFileJournalStore(paths DataPaths) *FileJournalStore {
	return &FileJournalStore{paths: paths}
}

// File returns the journal path for homeDir, or the journal for no folder when homeDir is empty.
func (s *FileJournalStore) File(homeDir string) string {
	if strings.TrimSpace(homeDir) == "" {
		return s.paths.JournalFile
	}
	dir := files.Abs(homeDir)
	sum := sha256.Sum256([]byte(dir))
	return filepath.Join(s.paths.JournalsDir, fmt.Sprintf("%s-%x.json", filepath.Base(dir), sum[:4]))
}

func (s *FileJournalStore) load(filePath string) (contracts.JournalFile, error) {
	empty := contracts.JournalFile{SchemaVersion: 1, Entries: []contracts.JournalEntry{}}
	raw, err := files.Read(filePath)
	if err != nil {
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
	if err := ctx.Err(); err != nil {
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
	return writeJSON(filePath, file)
}

// Read returns the journal for homeDir, or every journal when it is empty, the oldest entry first.
func (s *FileJournalStore) Read(ctx context.Context, homeDir string) ([]contracts.JournalEntry, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	paths := []string{s.File(homeDir)}
	if strings.TrimSpace(homeDir) == "" {
		others, err := filepath.Glob(filepath.Join(s.paths.JournalsDir, "*.json"))
		if err != nil {
			return nil, err
		}
		paths = append(paths, others...)
	}
	entries := []contracts.JournalEntry{}
	for _, path := range paths {
		file, err := s.load(path)
		if err != nil {
			return nil, err
		}
		entries = append(entries, file.Entries...)
	}
	sort.SliceStable(entries, func(i, j int) bool { return entries[i].TS < entries[j].TS })
	return entries, nil
}
