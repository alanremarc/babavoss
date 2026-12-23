// Pure rules for homes: how one is named, and how its path is shown.
package core

import (
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
)

var notInSlugRe = regexp.MustCompile(`[^a-z0-9-]+`)

// HomeName is what a home is called until the person names it: its folder.
func HomeName(homeDir string) string {
	base := filepath.Base(homeDir)
	if base == "." || base == string(filepath.Separator) {
		return "home"
	}
	return base
}

// HomeSlug turns the name of a home into the word that addresses it, numbered when another home has that word.
func HomeSlug(name string, taken func(slug string) bool) string {
	base := strings.Trim(notInSlugRe.ReplaceAllString(strings.ToLower(strings.TrimSpace(name)), "-"), "-")
	if base == "" {
		base = "home"
	}
	slug := base
	for n := 2; taken(slug); n++ {
		slug = fmt.Sprintf("%s-%d", base, n)
	}
	return slug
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
