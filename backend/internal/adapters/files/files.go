// Package files holds what every adapter needs of the file system: absolute paths, what lies at a path, and writes a crash cannot break.
package files

import (
	"cmp"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// Abs makes a path absolute and clean.
func Abs(path string) string {
	abs, err := filepath.Abs(path)
	if err != nil {
		return filepath.Clean(path)
	}
	return abs
}

// ExpandUser is Abs for a path a person typed: a leading "~" is their home folder, and so is an empty path.
func ExpandUser(raw, userHomeDir string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" || trimmed == "~" {
		return Abs(userHomeDir)
	}
	if strings.HasPrefix(trimmed, "~/") || strings.HasPrefix(trimmed, "~"+string(filepath.Separator)) {
		return Abs(filepath.Join(userHomeDir, trimmed[2:]))
	}
	return Abs(trimmed)
}

// IsDir says whether a folder, or a link to one, lies at path.
func IsDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

// IsFile says whether something other than a folder lies at path.
func IsFile(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

// IsDirEntry says whether an entry of a listed folder is a folder or a link to one. path is where the entry lies.
func IsDirEntry(entry fs.DirEntry, path string) bool {
	return entry.IsDir() || entry.Type()&fs.ModeSymlink != 0 && IsDir(path)
}

// CompareNames orders names as a person reads them, without regard to case first.
func CompareNames(a, b string) int {
	return cmp.Or(strings.Compare(strings.ToLower(a), strings.ToLower(b)), strings.Compare(a, b))
}

// Read reads a file, or returns nil when there is none. An empty file is empty, not nil.
func Read(path string) ([]byte, error) {
	content, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	return content, err
}

// Remove deletes a file. One that does not exist is no error.
func Remove(path string) error {
	if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// WriteAtomic writes a file that only its owner can read. A reader sees the old content or the new, never a part, even
// after a crash. Every error names the step and wraps the system's own.
func WriteAtomic(path string, content []byte) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create parent directory %q: %w", dir, err)
	}
	tmp, err := os.CreateTemp(dir, ".baba-tmp-*")
	if err != nil {
		return fmt.Errorf("create temp file in %q: %w", dir, err)
	}
	if err := fill(tmp, content); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmp.Name())
		return err
	}
	if err := os.Rename(tmp.Name(), path); err != nil {
		_ = os.Remove(tmp.Name())
		return fmt.Errorf("rename temp file %q to %q: %w", tmp.Name(), path, err)
	}
	return nil
}

func fill(tmp *os.File, content []byte) error {
	if err := tmp.Chmod(0o600); err != nil {
		return fmt.Errorf("chmod temp file %q: %w", tmp.Name(), err)
	}
	if _, err := tmp.Write(content); err != nil {
		return fmt.Errorf("write temp file %q: %w", tmp.Name(), err)
	}
	if err := tmp.Sync(); err != nil {
		return fmt.Errorf("sync temp file %q: %w", tmp.Name(), err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp file %q: %w", tmp.Name(), err)
	}
	return nil
}

// Disk is the file system of this computer.
type Disk struct{}

var _ contracts.Files = Disk{}

func (Disk) Abs(path string) string { return Abs(path) }

func (Disk) IsDir(path string) bool { return IsDir(path) }

func (d Disk) ExpandUser(typed string) string { return ExpandUser(typed, d.UserHome()) }

func (Disk) UserHome() string {
	dir, _ := os.UserHomeDir()
	return dir
}

// ReadInside reads a file below dir, and nothing a path or a link leads to outside of it.
func (Disk) ReadInside(dir, path string) ([]byte, error) {
	full := filepath.Join(dir, path)
	if !IsBelow(dir, full) {
		return nil, contracts.ErrOutside
	}
	info, err := os.Stat(full)
	if err != nil || !info.Mode().IsRegular() {
		return nil, fs.ErrNotExist
	}
	realDir, errDir := filepath.EvalSymlinks(dir)
	realFull, errFull := filepath.EvalSymlinks(full)
	if errDir == nil && errFull == nil && !IsBelow(realDir, realFull) {
		return nil, contracts.ErrOutside
	}
	return os.ReadFile(full)
}

// IsBelow says whether path is dir or lies in it, by their names alone.
func IsBelow(dir, path string) bool {
	rel, err := filepath.Rel(dir, path)
	return err == nil && filepath.IsLocal(rel)
}
