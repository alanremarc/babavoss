// Package git reads the state of a git checkout from its files, without running git.
package git

import (
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var (
	gitDirPattern = regexp.MustCompile(`(?m)^gitdir:\s*(.+)$`)
	refPattern    = regexp.MustCompile(`^ref:\s+refs/heads/(.+)$`)
	hashPattern   = regexp.MustCompile(`(?i)^[0-9a-f]{7,40}$`)
)

func parseHead(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return ""
	}
	if m := refPattern.FindStringSubmatch(trimmed); len(m) > 1 {
		return strings.TrimSpace(m[1])
	}
	if hashPattern.MatchString(trimmed) {
		return trimmed[:7]
	}
	return ""
}

// Inspect reads the branch and the repository of the checkout at dir. A folder that is none gives a zero Checkout.
func Inspect(dir string) contracts.Checkout {
	dir = files.Abs(dir)
	gitPath := filepath.Join(dir, ".git")
	info, err := os.Lstat(gitPath)
	if err != nil {
		return contracts.Checkout{}
	}

	if info.IsDir() {
		head, _ := os.ReadFile(filepath.Join(gitPath, "HEAD"))
		return contracts.Checkout{
			IsGit:    true,
			Branch:   parseHead(string(head)),
			RepoRoot: dir,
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
			branch = parseHead(string(head))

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
					repoRoot = files.Abs(filepath.Dir(commonDir))
				}
			}
		}

		return contracts.Checkout{
			IsGit:      true,
			IsWorktree: isWorktree,
			Branch:     branch,
			RepoRoot:   repoRoot,
		}
	}

	return contracts.Checkout{}
}

// Checkouts lists the checkouts of the repository whose main one is at repoRoot, as `git worktree list` does, without
// those whose folder is gone.
func Checkouts(repoRoot string) []string {
	repoRoot = files.Abs(repoRoot)
	if !Inspect(repoRoot).IsGit {
		return nil
	}
	kept := filepath.Join(repoRoot, ".git", "worktrees")
	entries, _ := os.ReadDir(kept)
	var worktrees []string
	for _, entry := range entries {
		// The file holds the path of the worktree's own `.git` file.
		raw, err := os.ReadFile(filepath.Join(kept, entry.Name(), "gitdir"))
		link := strings.TrimSpace(string(raw))
		if err != nil || link == "" {
			continue
		}
		if !filepath.IsAbs(link) {
			link = filepath.Join(kept, entry.Name(), link)
		}
		if dir := filepath.Dir(files.Abs(link)); Inspect(dir).IsWorktree {
			worktrees = append(worktrees, dir)
		}
	}
	slices.Sort(worktrees)
	return append([]string{repoRoot}, worktrees...)
}
