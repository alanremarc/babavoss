// Finds folders that look like homes, and lists the folders a person can go into.
package fspicker

import (
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/adapters/git"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const (
	maxDiscoveredHomes = 80
	maxBrowseEntries   = 60
)

var defaultScanRoots = []string{
	"Work",
	"work",
	"Projects",
	"projects",
	"Code",
	"code",
	"dev",
	"Dev",
	"src",
	"repos",
	"Repos",
	"workspace",
	"Workspace",
	".t3/worktrees",
}

var skipDirs = map[string]struct{}{
	"node_modules":  {},
	".git":          {},
	"dist":          {},
	"build":         {},
	"out":           {},
	"target":        {},
	"vendor":        {},
	".next":         {},
	".nuxt":         {},
	".cache":        {},
	".venv":         {},
	"venv":          {},
	"__pycache__":   {},
	".turbo":        {},
	".parcel-cache": {},
	"coverage":      {},
}

// t3HashPattern matches the folder names T3 Code gives to worktrees, which say nothing to a person.
var t3HashPattern = regexp.MustCompile(`(?i)^t3-[0-9a-f]{6,}`)

func resolveUserHomeDir(userHomeDir string) string {
	if userHomeDir != "" {
		return files.Abs(userHomeDir)
	}
	if h, err := os.UserHomeDir(); err == nil && h != "" {
		return files.Abs(h)
	}
	return "/"
}

func countDirSkills(dir string) (skillCount int, babaCount int) {
	seenSkills := make(map[string]struct{})
	seenBabas := make(map[string]struct{})
	candidates := []string{
		filepath.Join(dir, ".agents", "skills"),
		filepath.Join(dir, ".claude", "skills"),
		filepath.Join(dir, "skills"),
	}

	for _, root := range candidates {
		entries, err := os.ReadDir(root)
		if err != nil {
			continue
		}

		for _, entry := range entries {
			name := entry.Name()
			if strings.HasPrefix(name, ".") {
				continue
			}
			skillDir := filepath.Join(root, name)
			if !files.IsDirEntry(entry, skillDir) {
				continue
			}
			if files.IsFile(filepath.Join(skillDir, "SKILL.md")) {
				seenSkills[name] = struct{}{}
			}
			if files.IsFile(filepath.Join(skillDir, contracts.BlueprintManifestName)) {
				seenBabas[name] = struct{}{}
			}
		}
	}

	return len(seenSkills), len(seenBabas)
}

// inspectFolder says what a person needs to recognise a folder: its name, its checkout, and what it holds.
func inspectFolder(dir, userHomeDir string) contracts.FsDirectoryEntry {
	abs := files.Abs(dir)
	checkout := git.Inspect(abs)
	skillCount, babaCount := countDirSkills(abs)
	dirStat, statErr := os.Stat(abs)

	rawName := filepath.Base(abs)
	if rawName == "" || rawName == "." {
		rawName = abs
	}
	parentName := filepath.Base(filepath.Dir(abs))
	name := rawName
	if checkout.IsWorktree && t3HashPattern.MatchString(rawName) && parentName != "" && parentName != "worktrees" && parentName != "/" && parentName != "." {
		name = parentName + " (worktree)"
	}

	entry := contracts.FsDirectoryEntry{
		Name:        name,
		Path:        abs,
		DisplayPath: core.ShortenHomePath(abs, userHomeDir),
		IsGit:       checkout.IsGit,
		IsWorktree:  checkout.IsWorktree,
		Branch:      checkout.Branch,
		RepoRoot:    checkout.RepoRoot,
		SkillCount:  skillCount,
		BabaCount:   babaCount,
	}
	if statErr == nil {
		entry.UpdatedAt = dirStat.ModTime().UTC().Format(contracts.TimeLayout)
	}
	return entry
}

func entryScore(e contracts.FsDirectoryEntry) int {
	score := 0
	if e.BabaCount > 0 {
		score += 4
	}
	if e.SkillCount > 0 {
		score += 2
	}
	if e.IsGit {
		score += 1
	}
	return score
}

// DiscoverLocalHomes scans standard home roots (plus any extra roots) for git repos, worktrees, and skill homes.
func DiscoverLocalHomes(opts Options) contracts.ApiFsDiscoverResponse {
	userHomeDir := resolveUserHomeDir(opts.UserHomeDir)

	var roots []string
	seenRoots := make(map[string]struct{})
	addRoot := func(p string) {
		if p == "" {
			return
		}
		abs := files.Abs(p)
		if _, exists := seenRoots[abs]; !exists {
			seenRoots[abs] = struct{}{}
			roots = append(roots, abs)
		}
	}

	if opts.ScanRoots != nil {
		for _, r := range opts.ScanRoots {
			addRoot(r)
		}
	} else {
		for _, rel := range defaultScanRoots {
			addRoot(filepath.Join(userHomeDir, rel))
		}
	}

	for _, extra := range opts.ExtraRoots {
		addRoot(extra)
	}

	found := make(map[string]contracts.FsDirectoryEntry)

	var scanDir func(dir string, depth int)
	scanDir = func(dir string, depth int) {
		if len(found) >= maxDiscoveredHomes {
			return
		}
		children, err := os.ReadDir(dir)
		if err != nil {
			return
		}

		for _, child := range children {
			if len(found) >= maxDiscoveredHomes {
				break
			}
			name := child.Name()
			if !child.IsDir() || strings.HasPrefix(name, ".") {
				continue
			}
			if _, skip := skipDirs[name]; skip {
				continue
			}

			full := filepath.Join(dir, name)
			if _, ok := found[full]; ok {
				continue
			}

			entry := inspectFolder(full, userHomeDir)
			if looksLikeHome(entry) {
				found[full] = entry
				// Do not descend into nested repos once a home root is found.
				continue
			}

			if depth > 1 {
				scanDir(full, depth-1)
			}
		}
	}

	for _, root := range roots {
		if !files.IsDir(root) {
			continue
		}
		// Check if the root itself is a home, otherwise scan 2 levels deep (actions ~/.t3/worktrees/<repo>/<wt>).
		rootEntry := inspectFolder(root, userHomeDir)
		if looksLikeHome(rootEntry) {
			found[root] = rootEntry
		} else {
			scanDir(root, 2)
		}
	}

	homes := make([]contracts.FsDirectoryEntry, 0, len(found))
	for _, entry := range found {
		homes = append(homes, entry)
	}

	sort.Slice(homes, func(i, j int) bool {
		a, b := homes[i], homes[j]
		aScore, bScore := entryScore(a), entryScore(b)
		if aScore != bScore {
			return aScore > bScore
		}
		if a.UpdatedAt != b.UpdatedAt {
			return a.UpdatedAt > b.UpdatedAt
		}
		return files.CompareNames(a.Name, b.Name) < 0
	})

	return contracts.ApiFsDiscoverResponse{
		UserHomeDir:           userHomeDir,
		NativePickerSupported: nativePickerSupported(opts),
		Homes:                 homes,
	}
}

// looksLikeHome tells a folder worth adding from one that is only on the way.
func looksLikeHome(entry contracts.FsDirectoryEntry) bool {
	return entry.IsGit || entry.BabaCount > 0 || entry.SkillCount > 0
}

// BrowseDirectory lists subdirectories for path browsing and prefix completion: homes first, each group by name.
func BrowseDirectory(rawPath string, opts Options) contracts.ApiFsBrowseResponse {
	userHomeDir := resolveUserHomeDir(opts.UserHomeDir)
	input := strings.TrimSpace(rawPath)

	var targetDir string
	prefix := ""

	if input == "" || input == "~" || input == "~/" {
		targetDir = userHomeDir
	} else {
		expanded := files.ExpandUser(input, userHomeDir)
		if files.IsDir(expanded) {
			targetDir = expanded
		} else {
			targetDir = filepath.Dir(expanded)
			prefix = strings.ToLower(filepath.Base(expanded))
		}
	}

	exists := files.IsDir(targetDir)

	var parentDir *string
	if targetDir != "/" {
		parent := filepath.Dir(targetDir)
		if parent != "" && parent != targetDir {
			parentDir = &parent
		}
	}

	if !exists {
		return contracts.ApiFsBrowseResponse{
			UserHomeDir: userHomeDir,
			Dir:         targetDir,
			DisplayDir:  core.ShortenHomePath(targetDir, userHomeDir),
			ParentDir:   parentDir,
			Prefix:      prefix,
			Exists:      false,
			Entries:     []contracts.FsDirectoryEntry{},
		}
	}

	showHidden := strings.HasPrefix(prefix, ".")
	rawEntries, _ := os.ReadDir(targetDir)
	var matchingDirs []string

	for _, item := range rawEntries {
		name := item.Name()
		if _, skip := skipDirs[name]; skip {
			continue
		}
		if !showHidden && strings.HasPrefix(name, ".") {
			continue
		}
		if prefix != "" && !strings.HasPrefix(strings.ToLower(name), prefix) {
			continue
		}
		full := filepath.Join(targetDir, name)
		if files.IsDirEntry(item, full) {
			matchingDirs = append(matchingDirs, full)
		}
	}

	sort.Slice(matchingDirs, func(i, j int) bool {
		return files.CompareNames(matchingDirs[i], matchingDirs[j]) < 0
	})
	if len(matchingDirs) > maxBrowseEntries {
		matchingDirs = matchingDirs[:maxBrowseEntries]
	}

	current := inspectFolder(targetDir, userHomeDir)
	entries := make([]contracts.FsDirectoryEntry, 0, len(matchingDirs))
	for _, d := range matchingDirs {
		entries = append(entries, inspectFolder(d, userHomeDir))
	}

	sort.Slice(entries, func(i, j int) bool {
		a, b := entries[i], entries[j]
		if aHome, bHome := looksLikeHome(a), looksLikeHome(b); aHome != bHome {
			return aHome
		}
		return files.CompareNames(a.Name, b.Name) < 0
	})

	return contracts.ApiFsBrowseResponse{
		UserHomeDir: userHomeDir,
		Dir:         targetDir,
		DisplayDir:  core.ShortenHomePath(targetDir, userHomeDir),
		ParentDir:   parentDir,
		Prefix:      prefix,
		Exists:      true,
		Current:     &current,
		Entries:     entries,
	}
}
