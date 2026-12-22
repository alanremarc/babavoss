// BabaStore over homes: each baba is one folder, <home>/.baba/babas/<babaId>/, with its code, state, last reset, and claim.
package stores

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const (
	stateFile        = "state.json"
	resetFile        = "reset.json"
	claimFile        = "runtime.json"
	failedUpdateFile = "update-failed.json"

	codeDir       = "code"
	stagedCodeDir = "code.next"
	oldCodeDir    = "code.old"
	// codeFile lies inside the code folder, so the code and its description are always swapped together.
	codeFile = ".baba.json"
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
	return filepath.Join(absPath(homeDir), ".baba", "babas")
}

// BabaDir returns the folder of a baba in a home.
func BabaDir(homeDir, babaID string) string {
	return filepath.Join(babasDir(homeDir), babaID)
}

// HoldsBabas says whether babas live in a folder.
func HoldsBabas(homeDir string) bool {
	return isDir(babasDir(homeDir))
}

func isDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

func sameDir(a, b string) bool {
	one, errOne := os.Stat(a)
	two, errTwo := os.Stat(b)
	return errOne == nil && errTwo == nil && os.SameFile(one, two)
}

// readJSON reports false when the file does not exist.
func readJSON(path string, into any) (bool, error) {
	raw, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if err := json.Unmarshal(raw, into); err != nil {
		return false, fmt.Errorf("read %s: %w", path, err)
	}
	return true, nil
}

func removeFile(path string) error {
	if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// ensureDir makes a baba's folder, and the .gitignore that keeps all of them out of the home's repository.
func ensureDir(homeDir, babaID string) (string, error) {
	if !core.IsValidSlug(babaID) {
		return "", fmt.Errorf("invalid babaId %q", babaID)
	}
	if homeDir == "" || !isDir(homeDir) {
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
		if isDir(BabaDir(home, babaID)) {
			return home
		}
		delete(s.where, babaID)
	}
	// A copied folder brings its id along. The original is the one that was last saved where it lies.
	found := ""
	for _, home := range s.homes() {
		home = absPath(home)
		if !isDir(BabaDir(home, babaID)) {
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
	var env contracts.SaveEnvelope
	found, err := readJSON(filepath.Join(BabaDir(homeDir, babaID), stateFile), &env)
	return err == nil && found && env.HomeDir != "" && absPath(env.HomeDir) == absPath(homeDir)
}

// ownID gives a copied folder an id of its own, so that it is a baba beside the original. It returns the new id.
func (s *FileBabaStore) ownID(homeDir, babaID string) (string, error) {
	env, err := readEnvelope(homeDir, babaID, stateFile)
	if err != nil {
		return "", err
	}
	if env == nil {
		return "", fmt.Errorf("the copy of %s in %s has no state", babaID, homeDir)
	}
	base := strings.TrimRight(env.Skill[:min(len(env.Skill), 54)], "-")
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
		env.BabaID, env.HomeDir = id, homeDir
		env.Name, env.Avatar = "", "" // the host gives it its own
		data, err := marshalIndentedLine(env)
		if err != nil {
			return "", err
		}
		// A copy taken from an awake baba says that a host runs it.
		return id, errors.Join(removeFile(filepath.Join(BabaDir(homeDir, id), claimFile)), WriteFileAtomic(filepath.Join(BabaDir(homeDir, id), stateFile), data))
	}
	return "", fmt.Errorf("no free id for the copy of %s in %s", babaID, homeDir)
}

// Find returns the home a baba lives in, or "" when no home has it.
func (s *FileBabaStore) Find(_ context.Context, babaID string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.find(babaID)
}

func readEnvelope(homeDir, babaID, file string) (*contracts.SaveEnvelope, error) {
	path := filepath.Join(BabaDir(homeDir, babaID), file)
	var env contracts.SaveEnvelope
	found, err := readJSON(path, &env)
	if err != nil || !found {
		return nil, err
	}
	if env.SchemaVersion != 1 {
		return nil, fmt.Errorf("read %s: unknown schema version %d", path, env.SchemaVersion)
	}
	env.BabaID, env.HomeDir = babaID, homeDir
	if env.Avatar == "" && env.Name != "" { // saved before babas were born with a name, so someone gave it this one
		env.Chosen = true
	}
	return &env, nil
}

func (s *FileBabaStore) load(ctx context.Context, babaID, file string) (*contracts.SaveEnvelope, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	home := s.find(babaID)
	if home == "" {
		return nil, nil
	}
	return readEnvelope(home, babaID, file)
}

func (s *FileBabaStore) save(ctx context.Context, env contracts.SaveEnvelope, file string) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}
	env.SchemaVersion = 1
	data, err := marshalIndentedLine(env)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	dir, err := ensureDir(env.HomeDir, env.BabaID)
	if err != nil {
		return err
	}
	s.where[env.BabaID] = absPath(env.HomeDir)
	return WriteFileAtomic(filepath.Join(dir, file), data)
}

// Load reads a baba's state, or nil when it has none.
func (s *FileBabaStore) Load(ctx context.Context, babaID string) (*contracts.SaveEnvelope, error) {
	return s.load(ctx, babaID, stateFile)
}

// Save writes a baba's state into its home.
func (s *FileBabaStore) Save(ctx context.Context, env contracts.SaveEnvelope) error {
	return s.save(ctx, env, stateFile)
}

// LoadReset reads what the last reset cleared, or nil.
func (s *FileBabaStore) LoadReset(ctx context.Context, babaID string) (*contracts.SaveEnvelope, error) {
	return s.load(ctx, babaID, resetFile)
}

// SaveReset keeps what a reset cleared.
func (s *FileBabaStore) SaveReset(ctx context.Context, env contracts.SaveEnvelope) error {
	return s.save(ctx, env, resetFile)
}

// RemoveReset forgets what the last reset cleared.
func (s *FileBabaStore) RemoveReset(_ context.Context, babaID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	home := s.find(babaID)
	if home == "" {
		return nil
	}
	return removeFile(filepath.Join(BabaDir(home, babaID), resetFile))
}

// List reads every baba of every home, newest save first. A folder that was copied from another home gets its own id here.
func (s *FileBabaStore) List(ctx context.Context) ([]contracts.StoredBaba, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	out := make([]contracts.StoredBaba, 0)
	seen := make(map[string]bool)
	for _, home := range s.homes() {
		home = absPath(home)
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
			baba := contracts.StoredBaba{BabaID: id, HomeDir: home, CanUndo: fileExists(filepath.Join(dir, resetFile)), Claim: s.Claim(home, id)}
			if env, err := readEnvelope(home, id, stateFile); err == nil {
				baba.Save = env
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
	saved, err := readEnvelope(homeDir, babaID, stateFile)
	if err != nil || saved.Changed() {
		return false, err
	}
	kept, err := readEnvelope(homeDir, babaID, resetFile)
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

// --- Code ---

// Code returns what the baba's code folder holds and where it is, or nil when it has none yet.
func (s *FileBabaStore) Code(homeDir, babaID string) (*contracts.BabaCode, string) {
	s.mu.Lock() // a swap in progress looks like one that was cut short
	defer s.mu.Unlock()
	dir := filepath.Join(BabaDir(homeDir, babaID), codeDir)
	if !isDir(dir) {
		// A swap that was cut short leaves the previous code beside its place.
		_ = os.Rename(filepath.Join(BabaDir(homeDir, babaID), oldCodeDir), dir)
	}
	var code contracts.BabaCode
	if found, err := readJSON(filepath.Join(dir, codeFile), &code); err != nil || !found {
		return nil, ""
	}
	return &code, dir
}

// StageCode copies a skill's built program next to the baba's code. It never links: build tools rewrite dist files in
// place, which would change a linked copy too. Where the file system can share blocks, the copy costs no space.
func (s *FileBabaStore) StageCode(homeDir, babaID string, skill contracts.DiscoveredSkill) (string, error) {
	s.mu.Lock()
	dir, err := ensureDir(homeDir, babaID)
	if err == nil {
		s.where[babaID] = absPath(homeDir)
	}
	s.mu.Unlock()
	if err != nil {
		return "", err
	}
	staged := filepath.Join(dir, stagedCodeDir)
	if err := os.RemoveAll(staged); err != nil {
		return "", err
	}
	if err := copyDir(skill.DistDir, staged); err != nil {
		return "", fmt.Errorf("copy the code of %s: %w", skill.Name, err)
	}
	meta, err := marshalIndentedLine(contracts.BabaCode{BundleSha256: skill.BundleSha256, Manifest: skill.Manifest, Avatar: skill.Avatar})
	if err != nil {
		return "", err
	}
	return staged, os.WriteFile(filepath.Join(staged, codeFile), meta, 0o644)
}

// AdoptCode puts the staged code in the place of the baba's code.
func (s *FileBabaStore) AdoptCode(homeDir, babaID string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	dir := BabaDir(homeDir, babaID)
	current, old := filepath.Join(dir, codeDir), filepath.Join(dir, oldCodeDir)
	if err := os.RemoveAll(old); err != nil {
		return err
	}
	if err := os.Rename(current, old); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if err := os.Rename(filepath.Join(dir, stagedCodeDir), current); err != nil {
		_ = os.Rename(old, current)
		return err
	}
	return os.RemoveAll(old)
}

// DropStagedCode deletes code that was tried and not taken.
func (s *FileBabaStore) DropStagedCode(homeDir, babaID string) error {
	return os.RemoveAll(filepath.Join(BabaDir(homeDir, babaID), stagedCodeDir))
}

func copyDir(from, to string) error {
	root, err := filepath.EvalSymlinks(from)
	if err != nil {
		return err
	}
	return filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		target := filepath.Join(to, rel)
		if entry.IsDir() {
			if packedSkipDirs[entry.Name()] {
				return filepath.SkipDir
			}
			return os.MkdirAll(target, 0o755)
		}
		if entry.Type()&fs.ModeSymlink != 0 {
			real, err := filepath.EvalSymlinks(path)
			if err != nil || !strings.HasPrefix(real, root+string(filepath.Separator)) {
				return nil // a link out of the build is not part of the program
			}
			path = real
		}
		return copyFile(path, target)
	})
}

func copyFile(from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	if info, err := in.Stat(); err != nil || !info.Mode().IsRegular() {
		return err
	}
	out, err := os.OpenFile(to, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	return errors.Join(err, out.Close())
}

// --- Host notes ---

// writeNote writes a small file of the host beside the state, or removes it when there is nothing to note.
func writeNote(homeDir, babaID, file string, note any, clear bool) error {
	path := filepath.Join(BabaDir(homeDir, babaID), file)
	if clear {
		return removeFile(path)
	}
	if _, err := ensureDir(homeDir, babaID); err != nil {
		return err
	}
	data, err := marshalIndentedLine(note)
	if err != nil {
		return err
	}
	return WriteFileAtomic(path, data)
}

// FailedUpdate names the blueprint code the baba last refused, or nil.
func (s *FileBabaStore) FailedUpdate(homeDir, babaID string) *contracts.FailedUpdate {
	var failed contracts.FailedUpdate
	if found, err := readJSON(filepath.Join(BabaDir(homeDir, babaID), failedUpdateFile), &failed); err != nil || !found {
		return nil
	}
	return &failed
}

// SetFailedUpdate notes refused code, or clears the note when failed is nil.
func (s *FileBabaStore) SetFailedUpdate(homeDir, babaID string, failed *contracts.FailedUpdate) error {
	return writeNote(homeDir, babaID, failedUpdateFile, failed, failed == nil)
}

// Claim reads which host runs a baba, or nil. Whether that host still lives is for the reader to find out.
func (s *FileBabaStore) Claim(homeDir, babaID string) *contracts.RuntimeClaim {
	var claim contracts.RuntimeClaim
	if found, err := readJSON(filepath.Join(BabaDir(homeDir, babaID), claimFile), &claim); err != nil || !found {
		return nil
	}
	return &claim
}

// SetClaim writes the host that runs a baba, or frees the baba when claim is nil.
func (s *FileBabaStore) SetClaim(homeDir, babaID string, claim *contracts.RuntimeClaim) error {
	return writeNote(homeDir, babaID, claimFile, claim, claim == nil)
}
