// Addresses: every baba has one, and an address leads back to its baba.
package voss

import (
	"cmp"
	"context"
	"fmt"
	"net/url"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/core"
)

// addressPart is a baba as its address and its link write it: its name, or its id when the name has no letter or digit.
func addressPart(babaID, name string) string {
	return cmp.Or(core.AddressWord(name), babaID)
}

// studioURL links to a baba in Studio.
func (v *Voss) studioURL(babaID, name string) string {
	return fmt.Sprintf("http://localhost:%d/%s", v.port(), url.PathEscape(addressPart(babaID, name)))
}

// babaAt finds the id of the baba an address names: "baba", or "voss/baba". The last part is a baba's name or its id. A
// single word that names no baba answers "", for it may be a skill.
func (v *Voss) babaAt(ctx context.Context, target string) (string, error) {
	target = strings.TrimSpace(target)
	addr, ok := core.SplitAddress(target)
	if !ok {
		return "", fmt.Errorf(`%q is not an address. Write a baba as name or voss/name`, target)
	}
	if addr.Voss != "" && core.AddressWord(addr.Voss) != v.address() {
		return "", fmt.Errorf(`%q is another voss. This one is %q, and a voss does not reach another yet`, addr.Voss, v.address())
	}

	all, err := v.listBabas(ctx, true, false)
	if err != nil {
		return "", err
	}
	word, named := core.AddressWord(addr.Baba), ""
	for _, baba := range all.Babas {
		if baba.BabaID == addr.Baba {
			return baba.BabaID, nil
		}
		if named == "" && word != "" && core.AddressWord(baba.Name) == word {
			named = baba.BabaID
		}
	}
	if named == "" && addr.Voss != "" {
		return "", fmt.Errorf(`This voss has no baba %q (see "baba list --all")`, addr.Baba)
	}
	return named, nil
}
