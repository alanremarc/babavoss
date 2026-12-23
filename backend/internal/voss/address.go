// Addresses: every baba in a known home has one, and an address leads back to its baba.
package voss

import (
	"context"
	"fmt"
	"path/filepath"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// homeWord is a home as an address writes it: its slug, or for a git worktree "repository@branch".
func (v *Voss) homeWord(home contracts.HomeRecord) string {
	git := v.inspectGit(v.abs(home.Path))
	if git.IsWorktree && git.RepoRoot != "" {
		repo, branch := core.AddressWord(filepath.Base(git.RepoRoot)), core.AddressWord(git.Branch)
		if repo != "" && branch != "" {
			return repo + "@" + branch
		}
	}
	return home.Slug
}

// homeWords tells how an address writes every known home, by its folder, and which folder each way of writing one
// leads to. Two homes that would be written alike go by their slugs, and a slug always leads to its home.
func (v *Voss) homeWords(ctx context.Context) (byDir, dirOf map[string]string) {
	byDir, dirOf = make(map[string]string), make(map[string]string)
	records, err := v.homes.List(ctx)
	if err != nil {
		return byDir, dirOf
	}
	words := make([]string, len(records))
	shared := make(map[string]int, len(records))
	for i, home := range records {
		words[i] = v.homeWord(home)
		shared[words[i]]++
	}
	for i, home := range records {
		dir := v.abs(home.Path)
		if shared[words[i]] > 1 {
			words[i] = home.Slug
		}
		byDir[dir], dirOf[words[i]], dirOf[home.Slug] = words[i], dir, dir
	}
	return byDir, dirOf
}

// addressBabas gives every listed baba of a known home its full address. A baba whose name another baba of its home
// shares, or whose name has no letter or digit, goes by its id. `all` holds the babas that are not listed too.
func (v *Voss) addressBabas(ctx context.Context, listed, all map[string]contracts.ApiBabaSummary) {
	key := func(row contracts.ApiBabaSummary) string {
		return v.abs(row.HomeDir) + "\n" + core.AddressWord(row.Name)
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

	voss := v.address()
	homes, _ := v.homeWords(ctx)
	for id, row := range listed {
		home := homes[v.abs(row.HomeDir)]
		if strings.TrimSpace(row.HomeDir) == "" || home == "" {
			continue
		}
		word := core.AddressWord(row.Name)
		if word == "" || shared[key(row)] > 1 {
			word = id
		}
		row.Address = core.JoinAddress(voss, home, word)
		listed[id] = row
	}
}

// babaAt finds the id of the baba an address names: "baba" in the home asked from, "home/baba", or "voss/home/baba".
// The home is its slug, or for a git worktree "repository@branch". The last part is a baba's name or its id. A single word that names no baba answers "", for it may be a skill.
func (v *Voss) babaAt(ctx context.Context, target, homeDir string) (string, error) {
	target = strings.TrimSpace(target)
	addr, ok := core.SplitAddress(target)
	if !ok {
		return "", fmt.Errorf(`%q is not an address. Write a baba as name, home/name or voss/home/name`, target)
	}
	if addr.Voss != "" && core.AddressWord(addr.Voss) != v.address() {
		return "", fmt.Errorf(`%q is another voss. This one is %q, and a voss does not reach another yet`, addr.Voss, v.address())
	}

	dir := v.homeOrDefault(homeDir)
	if addr.Home != "" {
		_, dirOf := v.homeWords(ctx)
		found, ok := dirOf[strings.ToLower(addr.Home)]
		if !ok {
			return "", fmt.Errorf(`This voss has no home %q`, addr.Home)
		}
		dir = found
	}
	v.meetHome(ctx, dir)

	all, err := v.listBabas(ctx, true, false)
	if err != nil {
		return "", err
	}
	word := core.AddressWord(addr.Baba)
	var named []string
	for _, baba := range v.babasIn(all.Babas, dir) {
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
