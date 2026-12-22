// Skill discovery across home and global roots plus deterministic directory SHA-256 hashing.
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
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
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

// What a bundle's digest leaves out: for a source tree, its own build output too.
var (
	packedSkipDirs = map[string]bool{"node_modules": true, ".git": true}
	sourceSkipDirs = map[string]bool{"node_modules": true, ".git": true, "dist": true}
)

type cachedDirHash struct {
	fingerprint string
	sha256      string
}

func computeDirFingerprint(dir string, skipDirs map[string]bool) (string, error) {
	info, err := os.Stat(dir)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "<missing>", nil
		}
		return "", err
	}
	if !info.IsDir() {
		return "<notdir>", nil
	}

	type metaEntry struct {
		rel     string
		size    int64
		modNano int64
	}

	var entries []metaEntry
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
		fi, err := d.Info()
		if err != nil {
			return err
		}
		entries = append(entries, metaEntry{
			rel:     filepath.ToSlash(rel),
			size:    fi.Size(),
			modNano: fi.ModTime().UnixNano(),
		})
		return nil
	})
	if err != nil {
		return "", err
	}

	sort.Slice(entries, func(i, j int) bool {
		return entries[i].rel < entries[j].rel
	})

	var sb strings.Builder
	for _, e := range entries {
		sb.WriteString(e.rel)
		sb.WriteByte(0)
		sb.WriteString(strconv.FormatInt(e.size, 10))
		sb.WriteByte(0)
		sb.WriteString(strconv.FormatInt(e.modNano, 10))
		sb.WriteByte('\n')
	}
	return sb.String(), nil
}

func (r *FileSkillRegistry) cachedHashDirectory(kind, dir string, skipDirs map[string]bool) (string, error) {
	cleanDir := absPath(dir)
	hashDir := cleanDir
	if real, err := filepath.EvalSymlinks(cleanDir); err == nil {
		hashDir = real // a walk does not enter a linked folder, and would call every version of it the same
	}
	fp, err := computeDirFingerprint(hashDir, skipDirs)
	if err != nil {
		return "", err
	}
	cacheKey := kind + "\x00" + cleanDir

	r.cacheMu.RLock()
	cached, ok := r.hashCache[cacheKey]
	r.cacheMu.RUnlock()
	if ok && cached.fingerprint == fp {
		return cached.sha256, nil
	}

	digest, err := hashDirectorySkipping(hashDir, skipDirs)
	if err != nil {
		return "", err
	}

	r.cacheMu.Lock()
	if r.hashCache == nil {
		r.hashCache = make(map[string]cachedDirHash)
	}
	r.hashCache[cacheKey] = cachedDirHash{
		fingerprint: fp,
		sha256:      digest,
	}
	r.cacheMu.Unlock()
	return digest, nil
}

// InvalidateDir drops cached SHA-256 digests associated with dir or subdirectories beneath it.
func (r *FileSkillRegistry) InvalidateDir(dir string) {
	cleanDir := absPath(dir)
	prefix := cleanDir + string(filepath.Separator)

	r.cacheMu.Lock()
	for k := range r.hashCache {
		idx := strings.IndexByte(k, 0)
		if idx < 0 {
			continue
		}
		cachedPath := k[idx+1:]
		if cachedPath == cleanDir || strings.HasPrefix(cachedPath, prefix) {
			delete(r.hashCache, k)
		}
	}
	r.cacheMu.Unlock()
}

// InvalidateAll clears all cached bundle and source directory SHA-256 digests.
func (r *FileSkillRegistry) InvalidateAll() {
	r.cacheMu.Lock()
	clear(r.hashCache)
	r.cacheMu.Unlock()
}

func (r *FileSkillRegistry) readValidManifest(skillDir string) (*contracts.BlueprintManifest, bool) {
	manifestPath := contracts.BlueprintManifestFile(skillDir)
	if manifestPath == "" {
		return nil, false
	}
	rawBytes, err := os.ReadFile(manifestPath)
	if err != nil {
		return nil, false
	}

	validated := core.ValidateManifestJSON(rawBytes)
	if !validated.OK || validated.Manifest == nil {
		if r.OnManifestWarning != nil {
			r.OnManifestWarning(manifestPath, validated.Errors)
		}
		return nil, false
	}
	return validated.Manifest, true
}

func (r *FileSkillRegistry) buildDiscoveredSkill(skillDir string, source contracts.SkillSourceKind, manifest contracts.BlueprintManifest) (*contracts.DiscoveredSkill, error) {
	absDir := absPath(skillDir)
	distDir := resolveFromDir(absDir, manifest.Dist)
	entryPath := resolveFromDir(absDir, manifest.Entry)
	uiPath := ""
	if manifest.UI != "" {
		uiPath = resolveFromDir(absDir, manifest.UI)
	}

	var mode contracts.SkillBundleMode
	var bundleSha256 string

	if contracts.BlueprintBundleFile(distDir) != "" {
		mode = contracts.SkillBundlePacked
		hash, err := r.cachedHashDirectory("packed", distDir, packedSkipDirs)
		if err != nil {
			return nil, err
		}
		bundleSha256 = hash
	} else {
		mode = contracts.SkillBundleDev
		hash, err := r.cachedHashDirectory("dev", absDir, sourceSkipDirs)
		if err != nil {
			return nil, err
		}
		bundleSha256 = "dev:" + hash
	}

	return &contracts.DiscoveredSkill{
		Avatar:       r.readAvatar(absDir),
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

// FileSkillRegistry discovers skills from home roots and global skill directories.
type FileSkillRegistry struct {
	globalSkillDirs   []string
	OnManifestWarning func(manifestPath string, errs []string)

	cacheMu   sync.RWMutex
	hashCache map[string]cachedDirHash
}

// NewFileSkillRegistry creates a FileSkillRegistry with optional global skill roots.
func NewFileSkillRegistry(globalSkillDirs ...string) *FileSkillRegistry {
	dirs := make([]string, 0, len(globalSkillDirs))
	for _, d := range globalSkillDirs {
		if trimmed := strings.TrimSpace(d); trimmed != "" {
			dirs = append(dirs, trimmed)
		}
	}
	return &FileSkillRegistry{
		globalSkillDirs: dirs,
		hashCache:       make(map[string]cachedDirHash),
	}
}

type skillRoot struct {
	dir    string
	source contracts.SkillSourceKind
}

func (r *FileSkillRegistry) walkCandidateSkills(
	ctx context.Context,
	homeDir string,
	visit func(candidateDir string, source contracts.SkillSourceKind, manifest contracts.BlueprintManifest) (stop bool, err error),
) error {
	if err := checkCtx(ctx); err != nil {
		return err
	}

	roots := make([]skillRoot, 0, 3+len(r.globalSkillDirs))
	if strings.TrimSpace(homeDir) != "" {
		roots = append(roots,
			skillRoot{dir: filepath.Join(homeDir, "skills"), source: contracts.SkillSourceHome},
			skillRoot{dir: filepath.Join(homeDir, ".agents", "skills"), source: contracts.SkillSourceHome},
			skillRoot{dir: filepath.Join(homeDir, ".claude", "skills"), source: contracts.SkillSourceHome},
		)
	}
	for _, dir := range r.globalSkillDirs {
		roots = append(roots, skillRoot{dir: dir, source: contracts.SkillSourceGlobal})
	}

	seenDirs := make(map[string]struct{})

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

			canonicalDir := absPath(candidateDir)
			if resolved, symErr := filepath.EvalSymlinks(candidateDir); symErr == nil {
				canonicalDir = filepath.Clean(resolved)
			}
			if _, seen := seenDirs[canonicalDir]; seen {
				continue
			}
			seenDirs[canonicalDir] = struct{}{}

			manifest, ok := r.readValidManifest(candidateDir)
			if !ok {
				continue
			}

			stop, visitErr := visit(candidateDir, root.source, *manifest)
			if visitErr != nil {
				return visitErr
			}
			if stop {
				return nil
			}
		}
	}

	return nil
}

// readAvatar reads the image a blueprint's author drew, or "" when there is none that can be used.
func (r *FileSkillRegistry) readAvatar(skillDir string) string {
	file := filepath.Join(skillDir, contracts.BlueprintAvatarFile)
	raw, err := os.ReadFile(file)
	if err != nil {
		return ""
	}
	svg, err := core.CleanAvatar(string(raw))
	if err != nil && r.OnManifestWarning != nil {
		r.OnManifestWarning(file, []string{err.Error()})
	}
	return svg
}

// Avatars reads the images of a home's blueprints by skill name, without looking at their code.
func (r *FileSkillRegistry) Avatars(ctx context.Context, homeDir string) (map[string]string, error) {
	drawn := make(map[string]string)
	err := r.walkCandidateSkills(ctx, homeDir, func(candidateDir string, _ contracts.SkillSourceKind, manifest contracts.BlueprintManifest) (bool, error) {
		if _, exists := drawn[manifest.Name]; !exists {
			drawn[manifest.Name] = r.readAvatar(candidateDir)
		}
		return false, nil
	})
	return drawn, err
}

// Discover scans home roots first, then global roots, deduplicating by skill name and sorting by name.
func (r *FileSkillRegistry) Discover(ctx context.Context, homeDir string) ([]contracts.DiscoveredSkill, error) {
	found := make(map[string]contracts.DiscoveredSkill)
	err := r.walkCandidateSkills(ctx, homeDir, func(candidateDir string, source contracts.SkillSourceKind, manifest contracts.BlueprintManifest) (bool, error) {
		if _, exists := found[manifest.Name]; exists {
			return false, nil
		}
		skill, err := r.buildDiscoveredSkill(candidateDir, source, manifest)
		if err != nil {
			return false, err
		}
		found[skill.Name] = *skill
		return false, nil
	})
	if err != nil {
		return nil, err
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

// Find scans candidate roots in precedence order and hashes only the skill matching skillName, or returns nil.
func (r *FileSkillRegistry) Find(ctx context.Context, homeDir string, skillName string) (*contracts.DiscoveredSkill, error) {
	var match *contracts.DiscoveredSkill
	err := r.walkCandidateSkills(ctx, homeDir, func(candidateDir string, source contracts.SkillSourceKind, manifest contracts.BlueprintManifest) (bool, error) {
		if manifest.Name != skillName {
			return false, nil
		}
		skill, err := r.buildDiscoveredSkill(candidateDir, source, manifest)
		if err != nil {
			return false, err
		}
		match = skill
		return true, nil
	})
	if err != nil {
		return nil, err
	}
	return match, nil
}
