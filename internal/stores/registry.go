// Skill discovery across project and global roots plus deterministic directory SHA-256 hashing.
package stores

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/alanremarc/babavoss/internal/contracts"
	"github.com/alanremarc/babavoss/internal/core"
)

var _ contracts.SkillRegistry = (*FileSkillRegistry)(nil)

func resolveFromDir(base, rel string) string {
	if filepath.IsAbs(rel) {
		return filepath.Clean(rel)
	}
	return filepath.Clean(filepath.Join(base, rel))
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func hashDirectorySkipping(dir string, skipDirs map[string]bool) (string, error) {
	info, err := os.Stat(dir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			h := sha256.New()
			return hex.EncodeToString(h.Sum(nil)), nil
		}
		return "", err
	}
	if !info.IsDir() {
		h := sha256.New()
		return hex.EncodeToString(h.Sum(nil)), nil
	}

	type fileEntry struct {
		rel  string
		full string
	}

	var files []fileEntry
	err = filepath.WalkDir(dir, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if path == dir {
			return nil
		}
		if skipDirs[d.Name()] {
			if d.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(dir, path)
		if err != nil {
			return err
		}
		files = append(files, fileEntry{
			rel:  filepath.ToSlash(rel),
			full: path,
		})
		return nil
	})
	if err != nil {
		return "", err
	}

	sort.Slice(files, func(i, j int) bool {
		return files[i].rel < files[j].rel
	})

	h := sha256.New()
	for _, f := range files {
		bytes, err := os.ReadFile(f.full)
		if err != nil {
			return "", err
		}
		h.Write([]byte(f.rel))
		h.Write([]byte{0})
		h.Write([]byte(strconv.Itoa(len(bytes))))
		h.Write([]byte{0})
		h.Write(bytes)
		h.Write([]byte{'\n'})
	}

	return hex.EncodeToString(h.Sum(nil)), nil
}

// HashDirectory computes a deterministic SHA-256 hex digest over sorted relative POSIX paths and file contents, skipping node_modules and .git.
func HashDirectory(dir string) (string, error) {
	return hashDirectorySkipping(dir, map[string]bool{
		"node_modules": true,
		".git":         true,
	})
}

// HashSkillSourceDir computes a deterministic SHA-256 hex digest over a skill's source tree, skipping node_modules, .git, and dist.
func HashSkillSourceDir(skillDir string) (string, error) {
	return hashDirectorySkipping(skillDir, map[string]bool{
		"node_modules": true,
		".git":         true,
		"dist":         true,
	})
}

func loadSkillAtDir(skillDir string, source contracts.SkillSourceKind) (*contracts.DiscoveredSkill, error) {
	manifestPath := filepath.Join(skillDir, "surface.json")
	rawBytes, err := os.ReadFile(manifestPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, nil
	}

	validated := core.ValidateManifestJSON(rawBytes)
	if !validated.OK || validated.Manifest == nil {
		return nil, nil
	}

	manifest := *validated.Manifest
	absDir := absPath(skillDir)
	distDir := resolveFromDir(absDir, manifest.Dist)
	entryPath := resolveFromDir(absDir, manifest.Entry)
	uiPath := ""
	if manifest.UI != "" {
		uiPath = resolveFromDir(absDir, manifest.UI)
	}

	var mode contracts.SkillBundleMode
	var bundleSha256 string

	if fileExists(filepath.Join(distDir, "surface.js")) {
		mode = contracts.SkillBundlePacked
		hash, err := HashDirectory(distDir)
		if err != nil {
			return nil, err
		}
		bundleSha256 = hash
	} else {
		mode = contracts.SkillBundleDev
		hash, err := HashSkillSourceDir(absDir)
		if err != nil {
			return nil, err
		}
		bundleSha256 = "dev:" + hash
	}

	return &contracts.DiscoveredSkill{
		Name:         manifest.Name,
		Dir:          absDir,
		DistDir:      distDir,
		EntryPath:    entryPath,
		UIPath:       uiPath,
		Manifest:     manifest,
		Source:       source,
		Mode:         mode,
		BundleSha256: bundleSha256,
	}, nil
}

// FileSkillRegistry discovers skills from project roots and global skill directories.
type FileSkillRegistry struct {
	globalSkillDirs []string
}

// NewFileSkillRegistry creates a FileSkillRegistry with optional global skill roots.
func NewFileSkillRegistry(globalSkillDirs ...string) *FileSkillRegistry {
	dirs := make([]string, 0, len(globalSkillDirs))
	for _, d := range globalSkillDirs {
		if trimmed := strings.TrimSpace(d); trimmed != "" {
			dirs = append(dirs, trimmed)
		}
	}
	return &FileSkillRegistry{globalSkillDirs: dirs}
}

type skillRoot struct {
	dir    string
	source contracts.SkillSourceKind
}

// Discover scans project roots first, then global roots, deduplicating by skill name and sorting by name.
func (r *FileSkillRegistry) Discover(ctx context.Context, projectDir string) ([]contracts.DiscoveredSkill, error) {
	if err := checkCtx(ctx); err != nil {
		return nil, err
	}

	roots := make([]skillRoot, 0, 3+len(r.globalSkillDirs))
	if strings.TrimSpace(projectDir) != "" {
		roots = append(roots,
			skillRoot{dir: filepath.Join(projectDir, "skills"), source: contracts.SkillSourceProject},
			skillRoot{dir: filepath.Join(projectDir, ".agents", "skills"), source: contracts.SkillSourceProject},
			skillRoot{dir: filepath.Join(projectDir, ".claude", "skills"), source: contracts.SkillSourceProject},
		)
	}
	for _, dir := range r.globalSkillDirs {
		roots = append(roots, skillRoot{dir: dir, source: contracts.SkillSourceGlobal})
	}

	found := make(map[string]contracts.DiscoveredSkill)
	for _, root := range roots {
		entries, err := os.ReadDir(root.dir)
		if err != nil {
			continue
		}

		for _, entry := range entries {
			isDir := entry.IsDir()
			isSymlink := entry.Type()&os.ModeSymlink != 0
			if !isDir && !isSymlink {
				continue
			}

			candidateDir := filepath.Join(root.dir, entry.Name())
			if isSymlink {
				info, err := os.Stat(candidateDir)
				if err != nil || !info.IsDir() {
					continue
				}
			}

			skill, err := loadSkillAtDir(candidateDir, root.source)
			if err != nil {
				return nil, err
			}
			if skill == nil {
				continue
			}
			if _, exists := found[skill.Name]; !exists {
				found[skill.Name] = *skill
			}
		}
	}

	result := make([]contracts.DiscoveredSkill, 0, len(found))
	for _, s := range found {
		result = append(result, s)
	}
	sort.Slice(result, func(i, j int) bool {
		return result[i].Name < result[j].Name
	})

	return result, nil
}

// Find discovers skills for projectDir and returns the skill matching skillName, or nil.
func (r *FileSkillRegistry) Find(ctx context.Context, projectDir string, skillName string) (*contracts.DiscoveredSkill, error) {
	all, err := r.Discover(ctx, projectDir)
	if err != nil {
		return nil, err
	}
	for _, s := range all {
		if s.Name == skillName {
			cp := s
			return &cp, nil
		}
	}
	return nil, nil
}
