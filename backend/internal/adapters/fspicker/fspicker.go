// Package fspicker provides local project discovery, path browsing/autocomplete, and opt-in native OS folder picking.
package fspicker

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
)

const (
	maxDiscoveredProjects = 80
	maxBrowseEntries      = 60
	isoTimestampLayout    = "2006-01-02T15:04:05.000Z"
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

var (
	gitDirPattern  = regexp.MustCompile(`(?m)^gitdir:\s*(.+)$`)
	gitRefPattern  = regexp.MustCompile(`^ref:\s+refs/heads/(.+)$`)
	gitHashPattern = regexp.MustCompile(`(?i)^[0-9a-f]{7,40}$`)
	t3HashPattern  = regexp.MustCompile(`(?i)^t3-[0-9a-f]{6,}`)
)

// DirectoryEntry mirrors sdk/contracts/rpc.ts FsDirectoryEntry JSON layout.
type DirectoryEntry struct {
	Name        string `json:"name"`
	Path        string `json:"path"`
	DisplayPath string `json:"displayPath"`
	IsGit       bool   `json:"isGit"`
	IsWorktree  bool   `json:"isWorktree"`
	Branch      string `json:"branch,omitempty"`
	SkillCount  int    `json:"skillCount"`
	BabaCount   int    `json:"babaCount"`
	UpdatedAt   string `json:"updatedAt,omitempty"`
}

// Breadcrumb mirrors sdk/contracts/rpc.ts FsBreadcrumb JSON layout.
type Breadcrumb struct {
	Label string `json:"label"`
	Path  string `json:"path"`
}

// DiscoverResponse mirrors sdk/contracts/rpc.ts ApiFsDiscoverResponse JSON layout.
type DiscoverResponse struct {
	HomeDir               string           `json:"homeDir"`
	NativePickerSupported bool             `json:"nativePickerSupported"`
	Projects              []DirectoryEntry `json:"projects"`
}

// BrowseResponse mirrors sdk/contracts/rpc.ts ApiFsBrowseResponse JSON layout.
type BrowseResponse struct {
	HomeDir     string           `json:"homeDir"`
	Dir         string           `json:"dir"`
	DisplayDir  string           `json:"displayDir"`
	ParentDir   *string          `json:"parentDir"`
	Prefix      string           `json:"prefix"`
	Exists      bool             `json:"exists"`
	Current     *DirectoryEntry  `json:"current,omitempty"`
	Breadcrumbs []Breadcrumb     `json:"breadcrumbs"`
	Entries     []DirectoryEntry `json:"entries"`
}

// PickResponse mirrors sdk/contracts/rpc.ts ApiFsPickResponse JSON layout.
type PickResponse struct {
	OK        bool   `json:"ok"`
	Supported bool   `json:"supported"`
	Cancelled bool   `json:"cancelled,omitempty"`
	Path      string `json:"path,omitempty"`
	Message   string `json:"message,omitempty"`
}

// NativeCommandResult holds stdout, stderr, and exit code from a native folder picker command.
type NativeCommandResult struct {
	ExitCode int
	Stdout   string
	Stderr   string
}

// NativeCommandRunner executes a native OS folder picker CLI command.
type NativeCommandRunner func(ctx context.Context, cmd []string) (NativeCommandResult, error)

// Options configures discovery roots, home directory, platform, and native picker hooks.
type Options struct {
	HomeDir    string
	ScanRoots  []string
	ExtraRoots []string
	Platform   string
	RunNative  NativeCommandRunner
	HasBinary  func(name string) bool
}

func defaultRunNative(ctx context.Context, cmd []string) (NativeCommandResult, error) {
	if len(cmd) == 0 {
		return NativeCommandResult{ExitCode: 1, Stderr: "empty command"}, nil
	}
	c := exec.CommandContext(ctx, cmd[0], cmd[1:]...)
	var stdout, stderr bytes.Buffer
	c.Stdout = &stdout
	c.Stderr = &stderr

	err := c.Run()
	if err == nil {
		return NativeCommandResult{
			ExitCode: 0,
			Stdout:   stdout.String(),
			Stderr:   stderr.String(),
		}, nil
	}

	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) {
		return NativeCommandResult{
			ExitCode: exitErr.ExitCode(),
			Stdout:   stdout.String(),
			Stderr:   stderr.String(),
		}, nil
	}

	return NativeCommandResult{
		ExitCode: 1,
		Stdout:   stdout.String(),
		Stderr:   err.Error(),
	}, err
}

func defaultHasBinary(name string) bool {
	_, err := exec.LookPath(name)
	return err == nil
}

func resolveAbs(p string) string {
	if abs, err := filepath.Abs(p); err == nil {
		return abs
	}
	return filepath.Clean(p)
}

func resolveHomeDir(homeDir string) string {
	if homeDir != "" {
		return resolveAbs(homeDir)
	}
	if h, err := os.UserHomeDir(); err == nil && h != "" {
		return resolveAbs(h)
	}
	return "/"
}

// ShortenHomePath replaces a leading homeDir prefix with "~".
func ShortenHomePath(absPath, homeDir string) string {
	sep := string(filepath.Separator)
	cleanHome := homeDir
	if len(cleanHome) > 1 && strings.HasSuffix(cleanHome, sep) {
		cleanHome = strings.TrimRight(cleanHome, sep)
	}

	if absPath == cleanHome {
		return "~"
	}
	if cleanHome != "" && strings.HasPrefix(absPath, cleanHome+sep) {
		return "~" + absPath[len(cleanHome):]
	}

	return absPath
}

// ExpandUserPath expands leading "~" or "~/" against homeDir and resolves to an absolute path.
func ExpandUserPath(raw, homeDir string) string {
	trimmed := strings.TrimSpace(raw)
	sep := string(filepath.Separator)

	if trimmed == "" || trimmed == "~" {
		return resolveAbs(homeDir)
	}
	if strings.HasPrefix(trimmed, "~/") || strings.HasPrefix(trimmed, "~"+sep) {
		return resolveAbs(filepath.Join(homeDir, trimmed[2:]))
	}

	return resolveAbs(trimmed)
}

func buildBreadcrumbs(dir, homeDir string) []Breadcrumb {
	sep := string(filepath.Separator)
	cleanHome := resolveAbs(homeDir)
	cleanDir := resolveAbs(dir)

	if cleanDir == cleanHome || strings.HasPrefix(cleanDir, cleanHome+sep) {
		crumbs := []Breadcrumb{{Label: "~", Path: cleanHome}}
		rel := strings.Split(cleanDir[len(cleanHome):], sep)
		acc := cleanHome
		for _, part := range rel {
			if part == "" {
				continue
			}
			acc = filepath.Join(acc, part)
			crumbs = append(crumbs, Breadcrumb{Label: part, Path: acc})
		}
		return crumbs
	}

	crumbs := []Breadcrumb{{Label: "/", Path: "/"}}
	parts := strings.Split(cleanDir, sep)
	acc := ""
	for _, part := range parts {
		if part == "" {
			continue
		}
		acc = acc + sep + part
		crumbs = append(crumbs, Breadcrumb{Label: part, Path: acc})
	}
	return crumbs
}

// GitMetadata describes git repository and linked worktree metadata for a local directory.
type GitMetadata struct {
	IsGit      bool
	IsWorktree bool
	Branch     string
	RepoRoot   string
}

type gitInfo struct {
	isGit      bool
	isWorktree bool
	branch     string
	repoRoot   string
}

// InspectGit returns git repository, branch, worktree, and shared repo-root metadata for dir.
func InspectGit(dir string) GitMetadata {
	info := readGitInfo(resolveAbs(dir))
	return GitMetadata{
		IsGit:      info.isGit,
		IsWorktree: info.isWorktree,
		Branch:     info.branch,
		RepoRoot:   info.repoRoot,
	}
}

func parseGitHead(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if m := gitRefPattern.FindStringSubmatch(trimmed); len(m) > 1 {
		return strings.TrimSpace(m[1])
	}
	if gitHashPattern.MatchString(trimmed) {
		return trimmed[:7]
	}
	return ""
}

func readGitInfo(dir string) gitInfo {
	gitPath := filepath.Join(dir, ".git")
	info, err := os.Lstat(gitPath)
	if err != nil {
		return gitInfo{}
	}

	if info.IsDir() {
		head, _ := os.ReadFile(filepath.Join(gitPath, "HEAD"))
		return gitInfo{
			isGit:      true,
			isWorktree: false,
			branch:     parseGitHead(string(head)),
			repoRoot:   resolveAbs(dir),
		}
	}

	if info.Mode().IsRegular() {
		// Git worktrees and submodules use a `.git` file containing `gitdir: <path>`.
		content, _ := os.ReadFile(gitPath)
		match := gitDirPattern.FindStringSubmatch(string(content))
		isWorktree := false
		branch := ""
		repoRoot := ""

		if len(match) > 1 {
			gitDirRaw := strings.TrimSpace(match[1])
			sep := string(filepath.Separator)
			isWorktree = strings.Contains(gitDirRaw, sep+"worktrees"+sep) || strings.Contains(gitDirRaw, "/worktrees/")

			gitDir := gitDirRaw
			if !filepath.IsAbs(gitDir) {
				gitDir = filepath.Join(dir, gitDir)
			}
			gitDir = filepath.Clean(gitDir)
			head, _ := os.ReadFile(filepath.Join(gitDir, "HEAD"))
			branch = parseGitHead(string(head))

			if isWorktree {
				commonDir := ""
				if rawCommon, err := os.ReadFile(filepath.Join(gitDir, "commondir")); err == nil {
					trimmed := strings.TrimSpace(string(rawCommon))
					if trimmed != "" {
						if filepath.IsAbs(trimmed) {
							commonDir = filepath.Clean(trimmed)
						} else {
							commonDir = filepath.Clean(filepath.Join(gitDir, trimmed))
						}
					}
				}
				if commonDir == "" {
					// Fallback: <repo>/.git/worktrees/<name> -> <repo>/.git
					parent := filepath.Dir(gitDir)
					if filepath.Base(parent) == "worktrees" {
						commonDir = filepath.Dir(parent)
					}
				}
				if commonDir != "" && filepath.Base(commonDir) == ".git" {
					repoRoot = resolveAbs(filepath.Dir(commonDir))
				}
			}
		}

		return gitInfo{
			isGit:      true,
			isWorktree: isWorktree,
			branch:     branch,
			repoRoot:   repoRoot,
		}
	}

	return gitInfo{}
}

func isRegularFile(path string) bool {
	st, err := os.Stat(path)
	return err == nil && !st.IsDir()
}

func isDirOrSymlinkDir(entry os.DirEntry, fullPath string) bool {
	if entry.IsDir() {
		return true
	}
	if entry.Type()&os.ModeSymlink != 0 {
		st, err := os.Stat(fullPath)
		return err == nil && st.IsDir()
	}
	return false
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
			if !isDirOrSymlinkDir(entry, skillDir) {
				continue
			}
			if isRegularFile(filepath.Join(skillDir, "SKILL.md")) {
				seenSkills[name] = struct{}{}
			}
			if isRegularFile(filepath.Join(skillDir, "surface.json")) {
				seenBabas[name] = struct{}{}
			}
		}
	}

	return len(seenSkills), len(seenBabas)
}

// InspectDirectoryEntry inspects a directory for git status, worktree metadata, and skill/baba counts.
func InspectDirectoryEntry(dir, homeDir string) DirectoryEntry {
	abs := resolveAbs(dir)
	git := readGitInfo(abs)
	skillCount, babaCount := countDirSkills(abs)
	dirStat, statErr := os.Stat(abs)

	rawName := filepath.Base(abs)
	if rawName == "" || rawName == "." {
		rawName = abs
	}
	parentName := filepath.Base(filepath.Dir(abs))
	name := rawName
	if git.isWorktree && t3HashPattern.MatchString(rawName) && parentName != "" && parentName != "worktrees" && parentName != "/" && parentName != "." {
		name = parentName + " (worktree)"
	}

	entry := DirectoryEntry{
		Name:        name,
		Path:        abs,
		DisplayPath: ShortenHomePath(abs, homeDir),
		IsGit:       git.isGit,
		IsWorktree:  git.isWorktree,
		Branch:      git.branch,
		SkillCount:  skillCount,
		BabaCount:   babaCount,
	}
	if statErr == nil {
		entry.UpdatedAt = dirStat.ModTime().UTC().Format(isoTimestampLayout)
	}
	return entry
}

func entryScore(e DirectoryEntry) int {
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

func compareNames(a, b string) int {
	al := strings.ToLower(a)
	bl := strings.ToLower(b)
	if al != bl {
		return strings.Compare(al, bl)
	}
	return strings.Compare(a, b)
}

// IsNativeFolderPickerSupported reports whether a native OS folder picker binary is available.
func IsNativeFolderPickerSupported(opts Options) bool {
	platform := opts.Platform
	if platform == "" {
		platform = runtime.GOOS
	}
	hasBinary := opts.HasBinary
	if hasBinary == nil {
		hasBinary = defaultHasBinary
	}

	switch platform {
	case "darwin":
		return hasBinary("osascript")
	case "linux":
		return hasBinary("zenity") || hasBinary("kdialog")
	default:
		return false
	}
}

// DiscoverLocalProjects scans standard project roots (plus any extra roots) for git repos, worktrees, and skill projects.
func DiscoverLocalProjects(opts Options) DiscoverResponse {
	homeDir := resolveHomeDir(opts.HomeDir)

	var roots []string
	seenRoots := make(map[string]struct{})
	addRoot := func(p string) {
		if p == "" {
			return
		}
		abs := resolveAbs(p)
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
			addRoot(filepath.Join(homeDir, rel))
		}
	}

	for _, extra := range opts.ExtraRoots {
		if extra != "" {
			addRoot(extra)
		}
	}

	found := make(map[string]DirectoryEntry)

	var scanDir func(dir string, depth int)
	scanDir = func(dir string, depth int) {
		if len(found) >= maxDiscoveredProjects {
			return
		}
		children, err := os.ReadDir(dir)
		if err != nil {
			return
		}

		for _, child := range children {
			if len(found) >= maxDiscoveredProjects {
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

			entry := InspectDirectoryEntry(full, homeDir)
			if entry.IsGit || entry.BabaCount > 0 || entry.SkillCount > 0 {
				found[full] = entry
				// Do not descend into nested repos once a project root is found.
				continue
			}

			if depth > 1 {
				scanDir(full, depth-1)
			}
		}
	}

	for _, root := range roots {
		info, err := os.Stat(root)
		if err != nil || !info.IsDir() {
			continue
		}
		// Check if the root itself is a project, otherwise scan 2 levels deep (handles ~/.t3/worktrees/<repo>/<wt>).
		rootEntry := InspectDirectoryEntry(root, homeDir)
		if rootEntry.IsGit || rootEntry.BabaCount > 0 || rootEntry.SkillCount > 0 {
			found[root] = rootEntry
		} else {
			scanDir(root, 2)
		}
	}

	projects := make([]DirectoryEntry, 0, len(found))
	for _, entry := range found {
		projects = append(projects, entry)
	}

	sort.Slice(projects, func(i, j int) bool {
		a, b := projects[i], projects[j]
		aScore, bScore := entryScore(a), entryScore(b)
		if aScore != bScore {
			return aScore > bScore
		}
		if a.UpdatedAt != b.UpdatedAt {
			return a.UpdatedAt > b.UpdatedAt
		}
		return compareNames(a.Name, b.Name) < 0
	})

	return DiscoverResponse{
		HomeDir:               homeDir,
		NativePickerSupported: IsNativeFolderPickerSupported(opts),
		Projects:              projects,
	}
}

// BrowseDirectory lists subdirectories for path browsing and prefix completion with repo-first sorting.
func BrowseDirectory(rawPath string, opts Options) BrowseResponse {
	homeDir := resolveHomeDir(opts.HomeDir)
	input := strings.TrimSpace(rawPath)

	var targetDir string
	prefix := ""

	if input == "" || input == "~" || input == "~/" {
		targetDir = homeDir
	} else {
		expanded := ExpandUserPath(input, homeDir)
		if st, err := os.Stat(expanded); err == nil && st.IsDir() {
			targetDir = expanded
		} else {
			targetDir = filepath.Dir(expanded)
			prefix = strings.ToLower(filepath.Base(expanded))
		}
	}

	dirStat, err := os.Stat(targetDir)
	exists := err == nil && dirStat.IsDir()

	var parentDir *string
	if targetDir != "/" {
		parent := filepath.Dir(targetDir)
		if parent != "" && parent != targetDir {
			parentDir = &parent
		}
	}

	breadcrumbs := buildBreadcrumbs(targetDir, homeDir)

	if !exists {
		return BrowseResponse{
			HomeDir:     homeDir,
			Dir:         targetDir,
			DisplayDir:  ShortenHomePath(targetDir, homeDir),
			ParentDir:   parentDir,
			Prefix:      prefix,
			Exists:      false,
			Breadcrumbs: breadcrumbs,
			Entries:     []DirectoryEntry{},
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
		if isDirOrSymlinkDir(item, full) {
			matchingDirs = append(matchingDirs, full)
		}
	}

	sort.Slice(matchingDirs, func(i, j int) bool {
		return compareNames(matchingDirs[i], matchingDirs[j]) < 0
	})
	if len(matchingDirs) > maxBrowseEntries {
		matchingDirs = matchingDirs[:maxBrowseEntries]
	}

	current := InspectDirectoryEntry(targetDir, homeDir)
	entries := make([]DirectoryEntry, 0, len(matchingDirs))
	for _, d := range matchingDirs {
		entries = append(entries, InspectDirectoryEntry(d, homeDir))
	}

	sort.Slice(entries, func(i, j int) bool {
		a, b := entries[i], entries[j]
		aScore, bScore := entryScore(a), entryScore(b)
		if aScore != bScore {
			return aScore > bScore
		}
		return compareNames(a.Name, b.Name) < 0
	})

	return BrowseResponse{
		HomeDir:     homeDir,
		Dir:         targetDir,
		DisplayDir:  ShortenHomePath(targetDir, homeDir),
		ParentDir:   parentDir,
		Prefix:      prefix,
		Exists:      true,
		Current:     &current,
		Breadcrumbs: breadcrumbs,
		Entries:     entries,
	}
}

// PickNativeFolder opens the OS-native directory chooser (osascript, zenity, or kdialog).
func PickNativeFolder(startDir string, opts Options) PickResponse {
	return PickNativeFolderContext(context.Background(), startDir, opts)
}

// PickNativeFolderContext opens the OS-native directory chooser with cancellation support.
func PickNativeFolderContext(ctx context.Context, startDir string, opts Options) PickResponse {
	platform := opts.Platform
	if platform == "" {
		platform = runtime.GOOS
	}
	hasBinary := opts.HasBinary
	if hasBinary == nil {
		hasBinary = defaultHasBinary
	}
	runNative := opts.RunNative
	if runNative == nil {
		runNative = defaultRunNative
	}
	homeDir := resolveHomeDir(opts.HomeDir)

	initial := homeDir
	if strings.TrimSpace(startDir) != "" {
		initial = ExpandUserPath(startDir, homeDir)
	}

	if platform == "darwin" && hasBinary("osascript") {
		escaped := strings.ReplaceAll(initial, `"`, `\"`)
		script := fmt.Sprintf(`POSIX path of (choose folder with prompt "Select project folder" default location POSIX file "%s")`, escaped)
		res, err := runNative(ctx, []string{"osascript", "-e", script})
		if err != nil || res.ExitCode != 0 {
			return PickResponse{OK: true, Supported: true, Cancelled: true}
		}
		chosen := strings.TrimRight(strings.TrimSpace(res.Stdout), "/")
		if chosen == "" {
			chosen = "/"
		}
		return PickResponse{OK: true, Supported: true, Path: chosen}
	}

	if platform == "linux" && hasBinary("zenity") {
		filename := initial
		if !strings.HasSuffix(filename, "/") {
			filename += "/"
		}
		res, err := runNative(ctx, []string{
			"zenity",
			"--file-selection",
			"--directory",
			"--title=Select project folder",
			"--filename=" + filename,
		})
		if err != nil || res.ExitCode != 0 {
			return PickResponse{OK: true, Supported: true, Cancelled: true}
		}
		chosen := strings.TrimSpace(res.Stdout)
		if chosen == "" {
			return PickResponse{OK: true, Supported: true, Cancelled: true}
		}
		return PickResponse{OK: true, Supported: true, Path: resolveAbs(chosen)}
	}

	if platform == "linux" && hasBinary("kdialog") {
		res, err := runNative(ctx, []string{
			"kdialog",
			"--getexistingdirectory",
			initial,
			"--title",
			"Select project folder",
		})
		if err != nil || res.ExitCode != 0 {
			return PickResponse{OK: true, Supported: true, Cancelled: true}
		}
		chosen := strings.TrimSpace(res.Stdout)
		if chosen == "" {
			return PickResponse{OK: true, Supported: true, Cancelled: true}
		}
		return PickResponse{OK: true, Supported: true, Path: resolveAbs(chosen)}
	}

	return PickResponse{
		OK:        false,
		Supported: false,
		Message:   "No native OS folder picker (zenity, kdialog, or osascript) found on this machine.",
	}
}
