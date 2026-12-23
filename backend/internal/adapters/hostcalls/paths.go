// Where a path really leads, so that no link escapes the paths a blueprint declares.
package hostcalls

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
)

const maxSymlinkHops = 40

func canonicalizeHome(homeDir string) string {
	abs := files.Abs(homeDir)
	if canonical, err := filepath.EvalSymlinks(abs); err == nil {
		return canonical
	}
	return abs
}

// resolveCanonicalPath resolves targetPath relative to homeDir and canonicalizes all symlinks,
// including dangling symlinks and nearest existing ancestor directories for not-yet-created targets.
func resolveCanonicalPath(targetPath, homeDir string) (string, string, error) {
	var resolved string
	if filepath.IsAbs(targetPath) {
		resolved = filepath.Clean(targetPath)
	} else {
		resolved = filepath.Clean(filepath.Join(homeDir, targetPath))
	}

	canonical, err := evalSymlinksWithDangling(resolved, 0)
	if err != nil {
		return resolved, "", err
	}
	return resolved, canonical, nil
}

func evalSymlinksWithDangling(path string, hops int) (string, error) {
	if hops > maxSymlinkHops {
		return "", fmt.Errorf("too many symlink levels resolving %q", path)
	}

	cleaned := filepath.Clean(path)
	if canonical, err := filepath.EvalSymlinks(cleaned); err == nil {
		return canonical, nil
	}

	cursor := cleaned
	var missing []string

	for {
		if info, lstatErr := os.Lstat(cursor); lstatErr == nil && info.Mode()&os.ModeSymlink != 0 {
			linkTarget, readErr := os.Readlink(cursor)
			if readErr != nil {
				return "", readErr
			}
			var next string
			if filepath.IsAbs(linkTarget) {
				next = linkTarget
			} else {
				linkDir := filepath.Dir(cursor)
				if canonicalDir, dirErr := evalSymlinksWithDangling(linkDir, hops+1); dirErr == nil {
					linkDir = canonicalDir
				}
				next = filepath.Join(linkDir, linkTarget)
			}
			for i := len(missing) - 1; i >= 0; i-- {
				next = filepath.Join(next, missing[i])
			}
			return evalSymlinksWithDangling(next, hops+1)
		}

		parent := filepath.Dir(cursor)
		if parent == cursor {
			return cleaned, nil
		}

		missing = append(missing, filepath.Base(cursor))
		cursor = parent

		if canonicalParent, err := filepath.EvalSymlinks(cursor); err == nil {
			out := canonicalParent
			for i := len(missing) - 1; i >= 0; i-- {
				out = filepath.Join(out, missing[i])
			}
			return filepath.Clean(out), nil
		}
	}
}
