// Package git reads the state of a git checkout from its files, without running git.
package git

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
)

var (
	gitDirPattern = regexp.MustCompile(`(?m)^gitdir:\s*(.+)$`)
	refPattern    = regexp.MustCompile(`^ref:\s+refs/heads/(.+)$`)
	hashPattern   = regexp.MustCompile(`(?i)^[0-9a-f]{7,40}$`)
)

// Checkout is what git knows of a folder. RepoRoot is the main checkout, also for a linked worktree.
type Checkout struct {
	IsGit      bool
	IsWorktree bool
	Branch     string
	RepoRoot   string
}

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
func Inspect(dir string) Checkout {
	dir = files.Abs(dir)
	gitPath := filepath.Join(dir, ".git")
	info, err := os.Lstat(gitPath)
	if err != nil {
		return Checkout{}
	}

	if info.IsDir() {
		head, _ := os.ReadFile(filepath.Join(gitPath, "HEAD"))
		return Checkout{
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

		return Checkout{
			IsGit:      true,
			IsWorktree: isWorktree,
			Branch:     branch,
			RepoRoot:   repoRoot,
		}
	}

	return Checkout{}
}
