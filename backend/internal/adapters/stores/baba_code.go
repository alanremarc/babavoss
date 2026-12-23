// The code a baba runs, kept as its own copy in its folder, and swapped whole.
package stores

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const (
	codeDir       = "code"
	stagedCodeDir = "code.next"
	oldCodeDir    = "code.old"
	// codeFile lies inside the code folder, so the code and its description are always swapped together.
	codeFile = ".baba.json"
)

// Code returns what the baba's code folder holds and where it is, or nil when it has none yet.
func (s *FileBabaStore) Code(homeDir, babaID string) (*contracts.BabaCode, string) {
	s.mu.Lock() // a swap in progress looks like one that was cut short
	defer s.mu.Unlock()
	dir := filepath.Join(BabaDir(homeDir, babaID), codeDir)
	if !files.IsDir(dir) {
		// A swap that was cut short leaves the previous code beside its place.
		_ = os.Rename(filepath.Join(BabaDir(homeDir, babaID), oldCodeDir), dir)
	}
	var code contracts.BabaCode
	if found, err := readNamedJSON(filepath.Join(dir, codeFile), &code); err != nil || !found {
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
		s.where[babaID] = files.Abs(homeDir)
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
	meta, err := indentJSON(contracts.BabaCode{BundleSha256: skill.BundleSha256, Manifest: skill.Manifest, Avatar: skill.Avatar})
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
			if core.SkippedInBuild(entry.Name()) {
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
