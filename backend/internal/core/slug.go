// Package core holds the rules of a voss, without I/O. This file holds the one form of a skill name and a babaId.
package core

import "regexp"

var slugRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,62}$`)

// IsValidSlug reports whether value is a valid lowercase skill or babaId slug.
func IsValidSlug(value string) bool {
	return slugRe.MatchString(value)
}
