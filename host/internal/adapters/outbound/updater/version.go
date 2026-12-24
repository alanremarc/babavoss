// The order of versions (semver.org).
package updater

import (
	"cmp"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

var versionRe = regexp.MustCompile(`^v?(\d{1,9})\.(\d{1,9})\.(\d{1,9})(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$`)

type version struct {
	numbers    [3]int
	prerelease []string
}

func parseVersion(text string) (version, bool) {
	match := versionRe.FindStringSubmatch(strings.TrimSpace(text))
	if match == nil {
		return version{}, false
	}
	var v version
	for i := range v.numbers {
		v.numbers[i], _ = strconv.Atoi(match[i+1]) // nine digits always fit
	}
	if match[4] != "" {
		v.prerelease = strings.Split(match[4], ".")
	}
	return v, true
}

// compare is negative when v is older than other. A prerelease is older than its release.
func (v version) compare(other version) int {
	if order := slices.Compare(v.numbers[:], other.numbers[:]); order != 0 {
		return order
	}
	if len(v.prerelease) == 0 || len(other.prerelease) == 0 {
		return cmp.Compare(len(other.prerelease), len(v.prerelease))
	}
	return slices.CompareFunc(v.prerelease, other.prerelease, comparePart)
}

// comparePart orders numbers by value, and before words.
func comparePart(a, b string) int {
	x, errX := strconv.ParseUint(a, 10, 64)
	y, errY := strconv.ParseUint(b, 10, 64)
	switch {
	case errX == nil && errY == nil:
		return cmp.Compare(x, y)
	case errX == nil:
		return -1
	case errY == nil:
		return 1
	default:
		return strings.Compare(a, b)
	}
}
