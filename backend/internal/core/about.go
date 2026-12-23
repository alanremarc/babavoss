// Pure check of what a firmware says of itself, and the name of a version.
package core

import (
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// BlobHash names a file the way git does. It is what "git hash-object" prints for it.
func BlobHash(content []byte) string {
	digest := sha1.New()
	digest.Write([]byte("blob " + strconv.Itoa(len(content)) + "\x00"))
	digest.Write(content)
	return hex.EncodeToString(digest.Sum(nil))
}

// CheckAbout reads the about of a program, and names everything that is wrong with it in one error.
func CheckAbout(raw any) (contracts.About, error) {
	said, ok := raw.(map[string]any)
	if !ok {
		return contracts.About{}, errors.New("the program does not say what it is: give it an about with a name and a description")
	}
	var about contracts.About
	var problems []string

	about.Name, _ = said["name"].(string)
	if !IsValidSlug(about.Name) {
		problems = append(problems, "about.name must be lowercase letters, digits, and hyphens, 63 at most")
	}
	about.Description, _ = said["description"].(string)
	if strings.TrimSpace(about.Description) == "" {
		problems = append(problems, "about.description must say what a baba of it is for")
	}
	if raw, given := said["version"]; given {
		if about.Version, ok = raw.(string); !ok {
			problems = append(problems, "about.version must be a string")
		}
	}
	if raw, given := said["settings"]; given {
		if about.Settings, ok = raw.(bool); !ok {
			problems = append(problems, "about.settings must be true or false")
		}
	}
	if raw, given := said["coopCoep"]; given {
		if about.CoopCoep, ok = raw.(bool); !ok {
			problems = append(problems, "about.coopCoep must be true or false")
		}
	}
	if raw, given := said["paths"]; given {
		paths, wrong := declaredPaths(raw)
		about.Paths, problems = paths, append(problems, wrong...)
	}
	if len(problems) > 0 {
		return contracts.About{}, errors.New(strings.Join(problems, "; "))
	}
	return about, nil
}

// declaredPaths reads the globs a firmware may read, write, and watch.
func declaredPaths(raw any) (*contracts.DeclaredPaths, []string) {
	said, ok := raw.(map[string]any)
	if !ok {
		return nil, []string{"about.paths must be an object"}
	}
	var problems []string
	paths := &contracts.DeclaredPaths{}
	fields := map[string]*[]string{"read": &paths.Read, "write": &paths.Write, "watch": &paths.Watch}
	for _, key := range slices.Sorted(maps.Keys(said)) {
		field, known := fields[key]
		if !known {
			problems = append(problems, fmt.Sprintf("about.paths has no key %q: it takes read, write, and watch", key))
			continue
		}
		globs, ok := asStrings(said[key])
		if !ok {
			problems = append(problems, fmt.Sprintf("about.paths.%s must be a non-empty array of path globs", key))
			continue
		}
		*field = globs
	}
	return paths, problems
}

// asStrings reads a list that holds at least one string and no empty one.
func asStrings(raw any) ([]string, bool) {
	items, ok := raw.([]any)
	if !ok || len(items) == 0 {
		return nil, false
	}
	out := make([]string, len(items))
	for i, item := range items {
		if out[i], _ = item.(string); out[i] == "" {
			return nil, false
		}
	}
	return out, true
}
