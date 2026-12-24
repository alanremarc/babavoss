// Pure rules for folders: how one is named, and how its path is shown.
package core

import (
	"path/filepath"
	"strings"
)

// FolderName is what a folder is called: the last part of its path.
func FolderName(dir string) string {
	return filepath.Base(dir)
}

// ShortenHomePath replaces a leading userHomeDir prefix with "~".
func ShortenHomePath(absPath, userHomeDir string) string {
	sep := string(filepath.Separator)
	cleanHome := userHomeDir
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
