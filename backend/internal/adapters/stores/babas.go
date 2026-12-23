// FileBabaStore: each baba is one folder in its home, <home>/.baba/babas/<babaId>/. This file finds, saves, lists, and removes them.
package stores

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const (
	stateFile = "state.json"
	resetFile = "reset.json"
)

var _ contracts.BabaStore = (*FileBabaStore)(nil)

// FileBabaStore finds babas by the folders in the homes it is given.
type FileBabaStore struct {
	homes func() []string

	mu sync.Mutex
	// where remembers the home a baba was last found in. The folder is checked on every use, since a home can move.
	where map[string]string
}

// NewFileBabaStore creates a store over homes, which is asked again on every search.
func NewFileBabaStore(homes func() []string) *FileBabaStore {
	return &FileBabaStore{homes: homes, where: make(map[string]string)}
}

func babasDir(homeDir string) string {
	return filepath.Join(files.Abs(homeDir), ".baba", "babas")
}

// BabaDir returns the folder of a baba in a home.
func BabaDir(homeDir, babaID string) string {
	return filepath.Join(babasDir(homeDir), babaID)
}

// HoldsBabas says whether babas live in a folder.
func (s *FileBabaStore) HoldsBabas(homeDir string) bool {
	return files.IsDir(babasDir(homeDir))
}

func sameDir(a, b string) bool {
	one, errOne := os.Stat(a)
	two, errTwo := os.Stat(b)
	return errOne == nil && errTwo == nil && os.SameFile(one, two)
}

// ensureDir makes a baba's folder, and the .gitignore that keeps all of them out of the home's repository.
func ensureDir(homeDir, babaID string) (string, error) {
	if !core.IsValidSlug(babaID) {
		return "", fmt.Errorf("invalid babaId %q", babaID)
	}
	if homeDir == "" || !files.IsDir(homeDir) {
		return "", fmt.Errorf("%w: %s", contracts.ErrHomeGone, homeDir)
	}
	dir := BabaDir(homeDir, babaID)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	ignore := filepath.Join(babasDir(homeDir), ".gitignore")
	if _, err := os.Stat(ignore); errors.Is(err, fs.ErrNotExist) {
		if err := os.WriteFile(ignore, []byte("*\n"), 0o644); err != nil {
			return "", err
		}
	}
	return dir, nil
}

func (s *FileBabaStore) find(babaID string) string {
	if !core.IsValidSlug(babaID) {
		return ""
	}
	if home, ok := s.where[babaID]; ok {
		if files.IsDir(BabaDir(home, babaID)) {
			return home
		}
		delete(s.where, babaID)
	}
	// A copied folder brings its id along. The original is the one that was last saved where it lies.
	found := ""
	for _, home := range s.homes() {
		home = files.Abs(home)
		if !files.IsDir(BabaDir(home, babaID)) {
			continue
		}
		if savedHere(home, babaID) {
			found = home
			break
		}
		if found == "" {
			found = home
		}
	}
	if found != "" {
		s.where[babaID] = found
	}
	return found
}

func savedHere(homeDir, babaID string) bool {
	var saved contracts.SavedBaba
	found, err := readNamedJSON(filepath.Join(BabaDir(homeDir, babaID), stateFile), &saved)
	return err == nil && found && saved.HomeDir != "" && files.Abs(saved.HomeDir) == files.Abs(homeDir)
}

// ownID gives a copied folder an id of its own, so that it is a baba beside the original. It returns the new id.
func (s *FileBabaStore) ownID(homeDir, babaID string) (string, error) {
	saved, err := readSaved(homeDir, babaID, stateFile)
	if err != nil {
		return "", err
	}
	if saved == nil {
		return "", fmt.Errorf("the copy of %s in %s has no state", babaID, homeDir)
	}
	base := strings.TrimRight(saved.Skill[:min(len(saved.Skill), 54)], "-")
	for range 16 {
		var raw [4]byte
		if _, err := rand.Read(raw[:]); err != nil {
			return "", err
		}
		id := base + "-" + hex.EncodeToString(raw[:])
		if !core.IsValidSlug(id) {
			return "", fmt.Errorf("the copy of %s in %s names no skill", babaID, homeDir)
		}
		if s.find(id) != "" {
			continue
		}
		if err := os.Rename(BabaDir(homeDir, babaID), BabaDir(homeDir, id)); err != nil {
			return "", err
		}
		s.where[id] = homeDir
		saved.BabaID, saved.HomeDir = id, homeDir
		saved.Name, saved.Avatar = "", "" // the voss gives it its own
		// A copy taken from an awake baba says that a voss runs it.
		return id, errors.Join(files.Remove(filepath.Join(BabaDir(homeDir, id), claimFile)), writeJSON(filepath.Join(BabaDir(homeDir, id), stateFile), saved))
	}
	return "", fmt.Errorf("no free id for the copy of %s in %s", babaID, homeDir)
}

// Find returns the home a baba lives in, or "" when no home has it.
func (s *FileBabaStore) Find(_ context.Context, babaID string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.find(babaID)
}

func readSaved(homeDir, babaID, file string) (*contracts.SavedBaba, error) {
	path := filepath.Join(BabaDir(homeDir, babaID), file)
	var saved contracts.SavedBaba
	found, err := readNamedJSON(path, &saved)
	if err != nil || !found {
		return nil, err
	}
	if saved.SchemaVersion != 1 {
		return nil, fmt.Errorf("read %s: unknown schema version %d", path, saved.SchemaVersion)
	}
	saved.BabaID, saved.HomeDir = babaID, homeDir
	return &saved, nil
}

func (s *FileBabaStore) load(ctx context.Context, babaID, file string) (*contracts.SavedBaba, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	home := s.find(babaID)
	if home == "" {
		return nil, nil
	}
	return readSaved(home, babaID, file)
}

func (s *FileBabaStore) save(ctx context.Context, saved contracts.SavedBaba, file string) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	saved.SchemaVersion = 1
	s.mu.Lock()
	defer s.mu.Unlock()
	dir, err := ensureDir(saved.HomeDir, saved.BabaID)
	if err != nil {
		return err
	}
	s.where[saved.BabaID] = files.Abs(saved.HomeDir)
	return writeJSON(filepath.Join(dir, file), saved)
}

// Load reads a baba's state, or nil when it has none.
func (s *FileBabaStore) Load(ctx context.Context, babaID string) (*contracts.SavedBaba, error) {
	return s.load(ctx, babaID, stateFile)
}

// Save writes a baba's state into its home.
func (s *FileBabaStore) Save(ctx context.Context, saved contracts.SavedBaba) error {
	return s.save(ctx, saved, stateFile)
}

// LoadReset reads what the last reset cleared, or nil.
func (s *FileBabaStore) LoadReset(ctx context.Context, babaID string) (*contracts.SavedBaba, error) {
	return s.load(ctx, babaID, resetFile)
}

// SaveReset keeps what a reset cleared.
func (s *FileBabaStore) SaveReset(ctx context.Context, saved contracts.SavedBaba) error {
	return s.save(ctx, saved, resetFile)
}

// RemoveReset forgets what the last reset cleared.
func (s *FileBabaStore) RemoveReset(_ context.Context, babaID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	home := s.find(babaID)
	if home == "" {
		return nil
	}
	return files.Remove(filepath.Join(BabaDir(home, babaID), resetFile))
}

// List reads every baba of every home, newest save first. A folder that was copied from another home gets its own id here.
func (s *FileBabaStore) List(ctx context.Context) ([]contracts.StoredBaba, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	out := make([]contracts.StoredBaba, 0)
	seen := make(map[string]bool)
	for _, home := range s.homes() {
		home = files.Abs(home)
		entries, err := os.ReadDir(babasDir(home))
		if err != nil {
			continue // a home without babas, or one that is gone
		}
		for _, entry := range entries {
			id := entry.Name()
			if !entry.IsDir() || seen[id] {
				continue
			}
			if lives := s.find(id); lives == "" {
				continue
			} else if lives != home {
				if sameDir(BabaDir(lives, id), BabaDir(home, id)) {
					continue // one home, listed under two paths
				}
				if id, err = s.ownID(home, id); err != nil {
					continue // a folder that cannot be told apart stays as it is
				}
			}
			seen[id] = true
			dir := BabaDir(home, id)
			baba := contracts.StoredBaba{BabaID: id, HomeDir: home, CanUndo: files.IsFile(filepath.Join(dir, resetFile)), Claim: s.Claim(home, id)}
			if saved, err := readSaved(home, id, stateFile); err == nil {
				baba.Save = saved
			}
			if failed := s.FailedUpdate(home, id); failed != nil {
				baba.UpdateFailed = failed.Reason
			}
			out = append(out, baba)
		}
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

// Remove deletes a baba's folder, and the empty folders around it, so the home is left as it was before its first baba.
func (s *FileBabaStore) Remove(_ context.Context, babaID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	home := s.find(babaID)
	if home == "" {
		return nil
	}
	return s.removeFolder(home, babaID)
}

// RemoveUnchanged deletes a baba in which nothing changed, and reports whether it did. It looks and deletes in one place:
// when the home is moved in between, there is nothing to delete here, and the baba in the new place is left alone.
func (s *FileBabaStore) RemoveUnchanged(_ context.Context, homeDir, babaID string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	saved, err := readSaved(homeDir, babaID, stateFile)
	if err != nil || saved.Changed() {
		return false, err
	}
	kept, err := readSaved(homeDir, babaID, resetFile)
	if err != nil || kept != nil {
		return false, err
	}
	return true, s.removeFolder(homeDir, babaID)
}

func (s *FileBabaStore) removeFolder(home, babaID string) error {
	if err := os.RemoveAll(BabaDir(home, babaID)); err != nil {
		return err
	}
	delete(s.where, babaID)

	babas := babasDir(home)
	ignore := filepath.Join(babas, ".gitignore")
	raw, _ := os.ReadFile(ignore)
	if entries, err := os.ReadDir(babas); err == nil && len(entries) == 1 && string(raw) == "*\n" {
		_ = os.Remove(ignore)
		_ = os.Remove(babas)
		_ = os.Remove(filepath.Dir(babas)) // refuses while it holds settings or blueprint state
	}
	return nil
}
