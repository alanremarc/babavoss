// Package gitrepo reads the state of a git checkout from its files, without running git.
package gitrepo

import (
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

var _ ports.GitInspector = (*Inspector)(nil)

var commitRe = regexp.MustCompile(`^[0-9a-f]{40,64}$`)

// Inspector reads what git knows of directories.
type Inspector struct {
	home string // for the short form of paths
}

// New creates an Inspector.
func New() *Inspector {
	home, _ := os.UserHomeDir()
	return &Inspector{home: home}
}

// checkout is where git keeps what it knows of one working tree.
type checkout struct {
	dir       string // the top of the working tree
	gitDir    string // holds its HEAD
	commonDir string // holds what all checkouts of the repository share
}

func (c checkout) isWorktree() bool { return c.gitDir != c.commonDir }

// repoRoot is the main checkout, or the repository itself when it is a bare one.
func (c checkout) repoRoot() string {
	switch {
	case !c.isWorktree():
		return c.dir
	case filepath.Base(c.commonDir) == ".git":
		return filepath.Dir(c.commonDir)
	default:
		return c.commonDir
	}
}

// Inspect describes a directory. One inside of a checkout belongs to that checkout.
func (i *Inspector) Inspect(dir string) domain.WorkdirInfo {
	if dir == "" {
		return domain.WorkdirInfo{Missing: true}
	}
	if abs, err := filepath.Abs(dir); err == nil {
		dir = abs
	}
	info := domain.WorkdirInfo{Path: dir, Name: filepath.Base(dir), DisplayPath: domain.ShortenHomePath(dir, i.home)}
	if !isDir(dir) {
		info.Missing = true
		return info
	}
	for top := dir; ; top = filepath.Dir(top) {
		if found, ok := checkoutAt(top); ok {
			info.IsGit = true
			info.IsWorktree = found.isWorktree()
			info.Branch = branchOf(found.gitDir)
			info.RepoRoot = found.repoRoot()
			return info
		}
		if top == filepath.Dir(top) {
			return info
		}
	}
}

// ListWorktrees lists the checkouts of a repository. repoRoot is what Inspect gives as RepoRoot.
func (i *Inspector) ListWorktrees(repoRoot string) []domain.WorkdirInfo {
	if repoRoot == "" {
		return nil
	}
	repoRoot, err := filepath.Abs(repoRoot)
	if err != nil {
		return nil
	}
	common := repoRoot // a bare repository, which has no main checkout
	var all []domain.WorkdirInfo
	if main, ok := checkoutAt(repoRoot); ok {
		common = main.commonDir
		all = append(all, i.Inspect(main.repoRoot()))
	}

	links := filepath.Join(common, "worktrees")
	entries, _ := os.ReadDir(links)
	var linked []domain.WorkdirInfo
	for _, entry := range entries {
		// The file holds the path of the worktree's own .git file.
		gitFile := readPath(filepath.Join(links, entry.Name(), "gitdir"))
		if gitFile == "" {
			continue
		}
		if info := i.Inspect(filepath.Dir(gitFile)); info.IsWorktree && isAt(info.Path) {
			linked = append(linked, info)
		}
	}
	slices.SortFunc(linked, func(a, b domain.WorkdirInfo) int { return strings.Compare(a.Path, b.Path) })
	return append(all, linked...)
}

// checkoutAt finds the checkout whose top is dir.
func checkoutAt(dir string) (checkout, bool) {
	gitPath := filepath.Join(dir, ".git")
	found := checkout{dir: dir, gitDir: gitPath}
	if !isDir(gitPath) {
		// A linked worktree and a submodule have a file that says where their repository is.
		content, err := os.ReadFile(gitPath)
		target, says := strings.CutPrefix(string(content), "gitdir:")
		if err != nil || !says {
			return checkout{}, false
		}
		found.gitDir = absFrom(dir, strings.TrimSpace(target))
	}
	if _, err := os.Stat(filepath.Join(found.gitDir, "HEAD")); err != nil {
		return checkout{}, false
	}
	found.commonDir = found.gitDir
	if common := readPath(filepath.Join(found.gitDir, "commondir")); common != "" {
		found.commonDir = common
	}
	return found, true
}

func isAt(dir string) bool {
	_, ok := checkoutAt(dir)
	return ok
}

// branchOf reads the branch, or the short commit when none is checked out.
func branchOf(gitDir string) string {
	raw, _ := os.ReadFile(filepath.Join(gitDir, "HEAD"))
	head := strings.TrimSpace(string(raw))
	if branch, on := strings.CutPrefix(head, "ref: refs/heads/"); on {
		return branch
	}
	if commitRe.MatchString(head) {
		return head[:7]
	}
	return ""
}

// readPath reads a file that holds one path, which may be relative to the file's directory. It gives "" when there is none.
func readPath(file string) string {
	raw, err := os.ReadFile(file)
	path := strings.TrimSpace(string(raw))
	if err != nil || path == "" {
		return ""
	}
	return absFrom(filepath.Dir(file), path)
}

func absFrom(dir, path string) string {
	if filepath.IsAbs(path) {
		return filepath.Clean(path)
	}
	return filepath.Join(dir, path)
}

func isDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}
