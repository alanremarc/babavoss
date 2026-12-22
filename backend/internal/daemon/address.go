// The addresses of babas on this voss: giving each baba one, and finding the baba an address names.
package daemon

import (
	"context"
	"fmt"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// vossAddress is this voss as an address writes it.
func vossAddress() string {
	if word := core.AddressWord(vossName()); word != "" {
		return word
	}
	return "voss"
}

// addressBabas gives every listed baba of a known home its full address. A baba whose name another baba of its home
// shares, or whose name has no letter or digit, goes by its id. `all` holds the babas that are not listed too.
func (d *Daemon) addressBabas(ctx context.Context, listed, all map[string]contracts.ApiBabaSummary) {
	key := func(row contracts.ApiBabaSummary) string {
		return absCleanPath(row.HomeDir) + "\n" + core.AddressWord(row.Name)
	}
	shared := make(map[string]int, len(all))
	for id, row := range all {
		if now, ok := listed[id]; ok {
			row = now
		}
		shared[key(row)]++
	}
	for id, row := range listed {
		if _, counted := all[id]; !counted {
			shared[key(row)]++
		}
	}

	voss := vossAddress()
	slugs := make(map[string]string)
	for id, row := range listed {
		if strings.TrimSpace(row.HomeDir) == "" {
			continue
		}
		dir := absCleanPath(row.HomeDir)
		slug, asked := slugs[dir]
		if !asked {
			if rec, err := d.homes.GetByPath(ctx, dir); err == nil && rec != nil {
				slug = rec.Slug
			}
			slugs[dir] = slug
		}
		if slug == "" {
			continue
		}
		word := core.AddressWord(row.Name)
		if word == "" || shared[key(row)] > 1 {
			word = id
		}
		row.Address = core.JoinAddress(voss, slug, word)
		listed[id] = row
	}
}

// BabaAt finds the id of the baba an address names: "baba" in the home asked from, "home/baba", or "voss/home/baba".
// The last part is a baba's name or its id. A single word that names no baba answers "", for it may be a skill.
func (d *Daemon) BabaAt(ctx context.Context, target, homeDir string) (string, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	target = strings.TrimSpace(target)
	addr, ok := core.SplitAddress(target)
	if !ok {
		return "", fmt.Errorf(`%q is not an address. Write a baba as name, home/name or voss/home/name`, target)
	}
	if addr.Voss != "" && core.AddressWord(addr.Voss) != vossAddress() {
		return "", fmt.Errorf(`%q is another voss. This one is %q, and a voss does not reach another yet`, addr.Voss, vossAddress())
	}

	dir := absCleanPath(strings.TrimSpace(homeDir))
	if dir == "" {
		dir = d.defaultHomeDir
	}
	if addr.Home != "" {
		rec, err := d.homes.GetBySlug(ctx, addr.Home)
		if err != nil || rec == nil {
			return "", fmt.Errorf(`This voss has no home %q`, addr.Home)
		}
		dir = rec.Path
	}
	d.meetHome(ctx, dir)

	all, err := d.ListBabas(ctx, true, false)
	if err != nil {
		return "", err
	}
	word := core.AddressWord(addr.Baba)
	var named []string
	for _, baba := range babasIn(all.Babas, dir) {
		if baba.BabaID == addr.Baba {
			return baba.BabaID, nil
		}
		if word != "" && core.AddressWord(baba.Name) == word {
			named = append(named, baba.BabaID)
		}
	}
	switch {
	case len(named) == 1:
		return named[0], nil
	case len(named) > 1:
		sort.Strings(named)
		return "", fmt.Errorf(`%q names %d babas: %s. Use the babaId of one`, target, len(named), strings.Join(named, ", "))
	case addr.Home == "":
		return "", nil
	}
	return "", fmt.Errorf(`The home %q has no baba %q (see "baba list --all")`, addr.Home, addr.Baba)
}
