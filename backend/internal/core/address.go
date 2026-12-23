// The address of a baba, "voss/home/baba": how a name is written in one, and how one is cut into its parts.
package core

import (
	"strings"
	"unicode"
)

// AddressWord is a name as an address writes it: lowercase, with one hyphen for whatever is not a letter or a digit.
func AddressWord(name string) string {
	var word strings.Builder
	gap := false
	for _, r := range strings.ToLower(strings.TrimSpace(name)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			if gap && word.Len() > 0 {
				word.WriteByte('-')
			}
			gap = false
			word.WriteRune(r)
		} else {
			gap = true
		}
	}
	return word.String()
}

// IsStudioPage says whether a word after a home in a link of Studio names one of its pages, so that no baba's name can.
func IsStudioPage(word string) bool {
	switch word {
	case "babas", "skills", "audit", "settings":
		return true
	}
	return false
}

// Address names a baba from the outside in. Voss and Home are empty where the address leaves them out.
type Address struct {
	Voss, Home, Baba string
}

// SplitAddress cuts "baba", "home/baba" or "voss/home/baba" into its parts. It fails on an empty part or a fourth one.
func SplitAddress(target string) (Address, bool) {
	parts := strings.Split(strings.TrimSpace(target), "/")
	for _, part := range parts {
		if strings.TrimSpace(part) == "" {
			return Address{}, false
		}
	}
	switch len(parts) {
	case 1:
		return Address{Baba: parts[0]}, true
	case 2:
		return Address{Home: parts[0], Baba: parts[1]}, true
	case 3:
		return Address{Voss: parts[0], Home: parts[1], Baba: parts[2]}, true
	}
	return Address{}, false
}

// JoinAddress writes the full address of a baba.
func JoinAddress(voss, home, baba string) string {
	return voss + "/" + home + "/" + baba
}
