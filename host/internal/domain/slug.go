// The one form of a skill name, session name, and session id, and the names Babavoss makes up for sessions.
package domain

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
)

// MaxSlugLength is the most characters a slug can have.
const MaxSlugLength = 63

var slugRe = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)

// IsValidSlug reports whether value is lowercase letters and digits in words joined by single hyphens.
func IsValidSlug(value string) bool {
	return len(value) <= MaxSlugLength && slugRe.MatchString(value)
}

// Slugify turns any text into a slug: lowercase, with one hyphen for whatever is not an ASCII letter or digit. It
// returns "" when the text holds none.
func Slugify(text string) string {
	var slug strings.Builder
	gap := false
	for _, r := range strings.ToLower(text) {
		if (r < 'a' || r > 'z') && (r < '0' || r > '9') {
			gap = true
			continue
		}
		if gap && slug.Len() > 0 {
			slug.WriteByte('-')
		}
		gap = false
		slug.WriteRune(r)
	}
	if slug.Len() > MaxSlugLength {
		return strings.TrimRight(slug.String()[:MaxSlugLength], "-")
	}
	return slug.String()
}

// ReservedSessionNames are CLI subcommands and HUD routes that no session may take as its name.
var ReservedSessionNames = []string{
	"audit", "close", "export", "fork", "help", "import", "journal", "list",
	"new", "open", "reload", "rename", "reset", "rm", "serve", "service",
	"settings", "skills", "snapshots", "status", "types", "undo", "update",
	"version", "wait",
}

// IsReservedSessionName reports whether lower-cased value collides with a CLI command or HUD route.
func IsReservedSessionName(value string) bool {
	return slices.Contains(ReservedSessionNames, strings.ToLower(strings.TrimSpace(value)))
}

// NormalizeSessionName trims and lowercases a name someone typed, and checks that a non-reserved slug is left.
func NormalizeSessionName(raw string) (string, error) {
	name := strings.ToLower(strings.TrimSpace(raw))
	if !IsValidSlug(name) {
		return "", NewError(E_INVALID, "%q is no session name: use lowercase letters and digits, with single hyphens between words, %d characters at most", raw, MaxSlugLength)
	}
	if IsReservedSessionName(name) {
		return "", NewError(E_INVALID, "%q is a reserved Babavoss command name", raw)
	}
	return name, nil
}

var (
	nameStarts = strings.Fields("ba be bi bo da de di do fa fe fi fo ga ha ja jo ka ke ki ko la le li lo lu ma me mi mo na ne ni no nu o pa pe ra re ri ro ru sa se si so su ta te ti to tu va ve vi wa we wi yo yu za ze zo")
	nameEnds   = strings.Fields("bi bo da do fi ka ki ko la li lo lu ma mi mo na ni no nu ra ri ro ru sa si so ta ti to va vi vo za zi zo")
	// Two syllables that already mean something nobody wants to be called, in English, Romance and Slavic languages.
	unwantedNames = strings.Fields("dado didi fefa kaka kaki kako loka mama memo nazi papa pedo peda pena peni popo puta rapa sado sida tata teta titi toto baka bobo dodo homo viki lolo hamas loli negro nero suka suki sosi sosa siki sika beda yobi yobo zona fiki debi gadi zada zado zadi nuda nudo wili nasi")
)

// GenerateSessionName makes a short pronounceable name that is not taken. The same seed and taken names give the same
// name. taken is compared without regard to case.
func GenerateSessionName(seed string, taken map[string]bool) string {
	used := make(map[string]bool, len(taken)+len(ReservedSessionNames))
	for _, reserved := range ReservedSessionNames {
		used[reserved] = true
	}
	for name, is := range taken {
		if is {
			used[strings.ToLower(name)] = true
		}
	}

	draw := draws("name " + seed)
	pick := func(from []string) string { return from[int(draw()*float64(len(from)))] }
	name := "kizi"
	for range 64 {
		start, end := pick(nameStarts), pick(nameEnds)
		if start == end || slices.Contains(unwantedNames, start+end) {
			continue
		}
		name = start + end
		if !used[name] {
			return name
		}
	}
	for n := 2; ; n++ {
		if numbered := fmt.Sprintf("%s-%d", name, n); !used[numbered] {
			return numbered
		}
	}
}

// draws gives numbers in [0, 1) that follow from the seed alone (FNV-1a into Mulberry32).
func draws(seed string) func() float64 {
	state := uint32(2166136261)
	for i := range len(seed) {
		state = (state ^ uint32(seed[i])) * 16777619
	}
	return func() float64 {
		state += 0x6d2b79f5
		t := (state ^ state>>15) * (1 | state)
		t = (t + (t^t>>7)*(61|t)) ^ t
		return float64(t^t>>14) / (1 << 32)
	}
}
