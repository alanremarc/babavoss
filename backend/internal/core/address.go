// The address of a baba, "voss/baba": how a name is written in one, and how one is cut into its parts.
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

// Address names a baba from the outside in. Voss is empty where the address leaves it out.
type Address struct {
	Voss, Baba string
}

// SplitAddress cuts "baba" or "voss/baba" into its parts. It fails on an empty part or a third one.
func SplitAddress(target string) (Address, bool) {
	voss, baba, hasVoss := strings.Cut(strings.TrimSpace(target), "/")
	if !hasVoss {
		voss, baba = "", voss
	}
	if (hasVoss && strings.TrimSpace(voss) == "") || strings.TrimSpace(baba) == "" || strings.Contains(baba, "/") {
		return Address{}, false
	}
	return Address{Voss: voss, Baba: baba}, true
}

// JoinAddress writes the full address of a baba.
func JoinAddress(voss, baba string) string {
	return voss + "/" + baba
}
