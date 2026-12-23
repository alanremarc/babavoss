// The digest of what a dist folder holds, which tells that a file in it changed. It is computed again only then.
package skills

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

type buildFile struct {
	rel   string
	path  string
	entry fs.DirEntry
}

// buildFiles lists the files of a dist folder by their path in it. A folder that does not exist holds none.
func buildFiles(dir string) ([]buildFile, error) {
	var out []buildFile
	err := filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if path == dir {
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			return err
		}
		if err != nil {
			return err
		}
		if core.SkippedInBuild(entry.Name()) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(dir, path)
		if err != nil {
			return err
		}
		out = append(out, buildFile{rel: filepath.ToSlash(rel), path: path, entry: entry})
		return nil
	})
	sort.Slice(out, func(i, j int) bool { return out[i].rel < out[j].rel })
	return out, err
}

func hashDirectory(dir string) (string, error) {
	build, err := buildFiles(dir)
	if err != nil {
		return "", err
	}
	digest := sha256.New()
	for _, file := range build {
		content, err := os.ReadFile(file.path)
		if err != nil {
			return "", err
		}
		digest.Write([]byte(file.rel + "\x00" + strconv.Itoa(len(content)) + "\x00"))
		digest.Write(content)
		digest.Write([]byte{'\n'})
	}
	return hex.EncodeToString(digest.Sum(nil)), nil
}

// fingerprint names the sizes and times of the files, which tells a changed folder without reading it.
func fingerprint(dir string) (string, error) {
	build, err := buildFiles(dir)
	if err != nil {
		return "", err
	}
	var out strings.Builder
	for _, file := range build {
		info, err := file.entry.Info()
		if err != nil {
			return "", err
		}
		out.WriteString(file.rel + "\x00" + strconv.FormatInt(info.Size(), 10) + "\x00" + strconv.FormatInt(info.ModTime().UnixNano(), 10) + "\n")
	}
	return out.String(), nil
}

type knownDigest struct {
	fingerprint string
	sha256      string
}

// digests remembers the digest of each dist folder. Its zero value is ready to use.
type digests struct {
	mu    sync.RWMutex
	known map[string]knownDigest
}

func (d *digests) of(dir string) (string, error) {
	dir = files.Abs(dir)
	real := dir
	if resolved, err := filepath.EvalSymlinks(dir); err == nil {
		real = resolved // a walk does not enter a linked folder, and would call every version of it the same
	}
	print, err := fingerprint(real)
	if err != nil {
		return "", err
	}

	d.mu.RLock()
	known, ok := d.known[dir]
	d.mu.RUnlock()
	if ok && known.fingerprint == print {
		return known.sha256, nil
	}

	digest, err := hashDirectory(real)
	if err != nil {
		return "", err
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.known == nil {
		d.known = make(map[string]knownDigest)
	}
	d.known[dir] = knownDigest{fingerprint: print, sha256: digest}
	return digest, nil
}

func (d *digests) forget() {
	d.mu.Lock()
	defer d.mu.Unlock()
	clear(d.known)
}
