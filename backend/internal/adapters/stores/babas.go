// FileBabaStore: each baba is one folder of the data folder, babas/<babaId>/. This file saves, lists, and removes them.
package stores

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const stateFile = "state.json"

var _ contracts.BabaStore = (*FileBabaStore)(nil)

// FileBabaStore keeps the babas of one voss.
type FileBabaStore struct {
	mu  sync.Mutex
	dir string
}

// NewFileBabaStore creates a store in the data folder at paths.
func NewFileBabaStore(paths DataPaths) *FileBabaStore {
	return &FileBabaStore{dir: paths.BabasDir}
}

func (s *FileBabaStore) babaDir(babaID string) string {
	return filepath.Join(s.dir, babaID)
}

// ensureDir makes a baba's folder.
func (s *FileBabaStore) ensureDir(babaID string) (string, error) {
	if !core.IsValidSlug(babaID) {
		return "", fmt.Errorf("invalid babaId %q", babaID)
	}
	dir := s.babaDir(babaID)
	return dir, os.MkdirAll(dir, 0o755)
}

// Has says whether anything of a baba is kept.
func (s *FileBabaStore) Has(babaID string) bool {
	return core.IsValidSlug(babaID) && files.IsDir(s.babaDir(babaID))
}

func (s *FileBabaStore) readSaved(babaID string) (*contracts.SavedBaba, error) {
	if !core.IsValidSlug(babaID) {
		return nil, nil
	}
	path := filepath.Join(s.babaDir(babaID), stateFile)
	var saved contracts.SavedBaba
	found, err := readNamedJSON(path, &saved)
	if err != nil || !found {
		return nil, err
	}
	if saved.SchemaVersion != 1 {
		return nil, fmt.Errorf("read %s: unknown schema version %d", path, saved.SchemaVersion)
	}
	return &saved, nil
}

// Load reads a baba's state, or nil when it has none.
func (s *FileBabaStore) Load(ctx context.Context, babaID string) (*contracts.SavedBaba, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.readSaved(babaID)
}

// Save writes a baba's state.
func (s *FileBabaStore) Save(ctx context.Context, saved contracts.SavedBaba) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	saved.SchemaVersion = 1
	s.mu.Lock()
	defer s.mu.Unlock()
	dir, err := s.ensureDir(saved.BabaID)
	if err != nil {
		return err
	}
	return writeJSON(filepath.Join(dir, stateFile), saved)
}

// List reads every baba, newest save first.
func (s *FileBabaStore) List(ctx context.Context) ([]contracts.StoredBaba, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	entries, err := os.ReadDir(s.dir)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	out := make([]contracts.StoredBaba, 0, len(entries))
	for _, entry := range entries {
		id := entry.Name()
		if !entry.IsDir() || !core.IsValidSlug(id) {
			continue
		}
		baba := contracts.StoredBaba{BabaID: id, CanUndo: len(s.snapshotGens(id)) > 0, Claim: s.Claim(id)}
		if saved, err := s.readSaved(id); err == nil {
			baba.Save = saved
		}
		if failed := s.FailedUpdate(id); failed != nil {
			baba.UpdateFailed = failed.Reason
		}
		out = append(out, baba)
	}
	savedAt := func(b contracts.StoredBaba) string {
		if b.Save == nil {
			return ""
		}
		return b.Save.SavedAt
	}
	sort.Slice(out, func(i, j int) bool {
		if a, b := savedAt(out[i]), savedAt(out[j]); a != b {
			return a > b
		}
		return out[i].BabaID < out[j].BabaID
	})
	return out, nil
}

// Remove deletes everything that is kept of a baba.
func (s *FileBabaStore) Remove(_ context.Context, babaID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !core.IsValidSlug(babaID) {
		return nil
	}
	return os.RemoveAll(s.babaDir(babaID))
}

// RemoveUnchanged deletes a baba in which nothing changed, and reports whether it did.
func (s *FileBabaStore) RemoveUnchanged(_ context.Context, babaID string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	saved, err := s.readSaved(babaID)
	if err != nil || !core.IsValidSlug(babaID) || saved.Changed() || len(s.snapshotGens(babaID)) > 0 {
		return false, err
	}
	return true, os.RemoveAll(s.babaDir(babaID))
}
