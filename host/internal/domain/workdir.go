// What is known of a workdir, and how its path is shown.
package domain

import "strings"

// WorkdirInfo describes one local directory that sessions work in.
type WorkdirInfo struct {
	Path        string `json:"path"`
	Name        string `json:"name"`
	DisplayPath string `json:"displayPath"`
	Missing     bool   `json:"missing"`
	IsGit       bool   `json:"isGit"`
	IsWorktree  bool   `json:"isWorktree"`
	Branch      string `json:"branch,omitempty"`
	RepoRoot    string `json:"repoRoot,omitempty"` // the main checkout, also for a linked worktree
}

// ShortenHomePath writes "~" for the home directory at the start of an absolute path.
func ShortenHomePath(absPath, home string) string {
	home = strings.TrimRight(home, "/")
	if home == "" {
		return absPath
	}
	if rest, inside := strings.CutPrefix(absPath, home); inside && (rest == "" || rest[0] == '/') {
		return "~" + rest
	}
	return absPath
}
