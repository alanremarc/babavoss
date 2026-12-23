// Package skills finds the skills on this machine. This file finds the ones with a blueprint, in a home and in the folders for every home.
package skills

import (
	"context"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

var _ contracts.SkillRegistry = (*Registry)(nil)

func (r *Registry) readValidManifest(skillDir string) (*contracts.BlueprintManifest, bool) {
	manifestPath := filepath.Join(skillDir, contracts.BlueprintManifestName)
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

func (r *Registry) buildDiscoveredSkill(skillDir string, source contracts.SkillSourceKind, manifest contracts.BlueprintManifest) (*contracts.DiscoveredSkill, error) {
	absDir := files.Abs(skillDir)
	distDir := within(absDir, manifest.Dist)
	entryPath := within(absDir, manifest.Entry)
	uiPath := ""
	if manifest.UI != "" {
		uiPath = within(absDir, manifest.UI)
	}

	bundleSha256 := ""
	if files.IsFile(filepath.Join(distDir, contracts.BlueprintBundleName)) {
		hash, err := r.digests.of(distDir)
		if err != nil {
			return nil, err
		}
		bundleSha256 = hash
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
		BundleSha256: bundleSha256,
	}, nil
}

// Registry finds the skills of a home, and the ones for every home.
type Registry struct {
	globalSkillDirs   []string
	OnManifestWarning func(manifestPath string, errs []string)

	digests digests
}

// NewRegistry creates a registry that looks into globalSkillDirs after the folders of a home.
func NewRegistry(globalSkillDirs ...string) *Registry {
	dirs := make([]string, 0, len(globalSkillDirs))
	for _, d := range globalSkillDirs {
		if trimmed := strings.TrimSpace(d); trimmed != "" {
			dirs = append(dirs, trimmed)
		}
	}
	return &Registry{
		globalSkillDirs: dirs,
	}
}

// Refresh forgets the digests of all dist folders.
func (r *Registry) Refresh() {
	r.digests.forget()
}

// within resolves a path of blueprint.json, which is relative to the skill's folder.
func within(skillDir, path string) string {
	if filepath.IsAbs(path) {
		return filepath.Clean(path)
	}
	return filepath.Join(skillDir, path)
}

// HomeSkillDirs lists the folders of a home that hold skills. Of two skills with one name, the one in the earlier folder wins.
func HomeSkillDirs(homeDir string) []string {
	return []string{
		filepath.Join(homeDir, "skills"),
		filepath.Join(homeDir, ".agents", "skills"),
		filepath.Join(homeDir, ".claude", "skills"),
	}
}

type skillRoot struct {
	dir    string
	source contracts.SkillSourceKind
}

func (r *Registry) walkCandidateSkills(
	ctx context.Context,
	homeDir string,
	visit func(candidateDir string, source contracts.SkillSourceKind, manifest contracts.BlueprintManifest) (stop bool, err error),
) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	roots := make([]skillRoot, 0, 3+len(r.globalSkillDirs))
	if strings.TrimSpace(homeDir) != "" {
		for _, dir := range HomeSkillDirs(homeDir) {
			roots = append(roots, skillRoot{dir: dir, source: contracts.SkillSourceHome})
		}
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
			candidateDir := filepath.Join(root.dir, entry.Name())
			if !files.IsDirEntry(entry, candidateDir) {
				continue
			}

			canonicalDir := files.Abs(candidateDir)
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
func (r *Registry) readAvatar(skillDir string) string {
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
func (r *Registry) Avatars(ctx context.Context, homeDir string) (map[string]string, error) {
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
func (r *Registry) Discover(ctx context.Context, homeDir string) ([]contracts.DiscoveredSkill, error) {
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
func (r *Registry) Find(ctx context.Context, homeDir string, skillName string) (*contracts.DiscoveredSkill, error) {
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
