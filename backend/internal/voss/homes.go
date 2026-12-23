// Homes: the folders babas live in, which of them this voss knows, and what each holds.
package voss

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// homeFrom is the folder of the home that is named, by its folder or its slug, or "".
func (v *Voss) homeFrom(ctx context.Context, slug, dir string) string {
	if dir = strings.TrimSpace(dir); dir != "" {
		return v.abs(dir)
	}
	if slug = strings.TrimSpace(slug); slug != "" {
		if home, err := v.homes.GetBySlug(ctx, slug); err == nil && home != nil {
			return v.abs(home.Path)
		}
	}
	return ""
}

func (v *Voss) homeFromQuery(r *http.Request) string {
	return v.homeFrom(r.Context(), r.URL.Query().Get("home"), r.URL.Query().Get("homeDir"))
}

func (v *Voss) homeOrDefault(dir string) string {
	return cmp.Or(v.abs(strings.TrimSpace(dir)), v.defaultHomeDir)
}

// homeAsked is the home whose skills are asked for. A folder it did not know becomes known.
func (v *Voss) homeAsked(r *http.Request) string {
	query := r.URL.Query()
	if dir := v.homeFrom(r.Context(), query.Get("home"), ""); dir != "" {
		return dir
	}
	dir := v.homeFrom(r.Context(), "", query.Get("homeDir"))
	if dir == "" {
		return v.defaultHomeDir
	}
	v.touchHomeIfDir(r.Context(), dir)
	return dir
}

// onlyHome is the one home a page of Studio is limited to, or "" for every home. An unknown home is an error, so a page
// never gets another home's data.
func (v *Voss) onlyHome(r *http.Request) (string, error) {
	slug := strings.TrimSpace(r.URL.Query().Get("home"))
	dir := v.homeFrom(r.Context(), slug, "")
	if slug != "" && dir == "" {
		return "", notFound(`home "%s" not found`, slug)
	}
	return dir, nil
}

// knownHomes lists every folder that may hold babas: registered homes, and those of open or used babas.
func (v *Voss) knownHomes() []string {
	var dirs []string
	if homes, err := v.homes.List(context.Background()); err == nil {
		for _, home := range homes {
			dirs = append(dirs, home.Path)
		}
	}
	for _, open := range v.open.all() {
		dirs = append(dirs, open.HomeDir)
	}
	for _, baba := range v.liveBabas() {
		dirs = append(dirs, baba.facts().homeDir)
	}
	dirs = append(dirs, v.defaultHomeDir)

	seen := map[string]bool{"": true}
	return slices.DeleteFunc(dirs, func(dir string) bool {
		skip := seen[dir]
		seen[dir] = true
		return skip
	})
}

// touchHomeIfDir makes a folder known, or notes that a known one was used.
func (v *Voss) touchHomeIfDir(ctx context.Context, dir string) {
	dir = v.abs(dir)
	if !v.files.IsDir(dir) {
		return
	}
	known, _ := v.homes.GetByPath(ctx, dir)
	if _, err := v.homes.Touch(ctx, dir, ""); err == nil && known == nil {
		v.tell(contracts.StudioEventHomesChanged, map[string]any{"path": dir})
	}
}

// meetHome makes a folder known when babas already live in it, as after they were moved or copied there.
func (v *Voss) meetHome(ctx context.Context, dir string) {
	dir = v.abs(strings.TrimSpace(dir))
	if dir == "" || !v.saves.HoldsBabas(dir) {
		return
	}
	if known, _ := v.homes.GetByPath(ctx, dir); known == nil {
		v.touchHomeIfDir(ctx, dir)
	}
}

// listHomes lists the homes this voss knows with what each holds, or only the one at onlyDir.
func (v *Voss) listHomes(ctx context.Context, onlyDir string) (contracts.ApiHomesResponse, error) {
	records, err := v.homes.List(ctx)
	if err != nil {
		return contracts.ApiHomesResponse{}, err
	}
	stored, _ := v.saves.List(ctx)
	words, _ := v.homeWords(ctx)
	openIn := make(map[string]string) // the home of every baba that is open or awake
	for _, open := range v.open.all() {
		openIn[open.BabaID] = v.abs(open.HomeDir)
	}
	for _, info := range v.babas.List(false) {
		openIn[info.BabaID] = v.abs(info.HomeDir)
	}

	homes := make([]contracts.ApiHomeSummary, 0, len(records))
	var repos []string
	for _, record := range records {
		dir := v.abs(record.Path)
		if onlyDir != "" && dir != onlyDir {
			continue
		}
		home := contracts.ApiHomeSummary{
			HomeRecord:  record,
			DisplayPath: core.ShortenHomePath(dir, v.files.UserHome()),
			Exists:      v.files.IsDir(dir),
			Address:     v.address() + "/" + words[dir],
		}
		if home.Exists {
			skills, _ := v.skills.Discover(ctx, dir)
			home.SkillCount = len(skills)
			git := v.inspectGit(dir)
			home.IsGit, home.IsWorktree, home.Branch, home.RepoRoot = git.IsGit, git.IsWorktree, git.Branch, git.RepoRoot
			if git.RepoRoot != "" && !slices.Contains(repos, git.RepoRoot) {
				repos = append(repos, git.RepoRoot)
			}
		}
		for _, in := range openIn {
			if in == dir {
				home.OpenBabas++
			}
		}
		for _, baba := range stored {
			if baba.HomeDir == dir && baba.Save.Changed() {
				home.SavedBabas++
			}
		}
		homes = append(homes, home)
	}
	answer := contracts.ApiHomesResponse{Homes: homes}
	if onlyDir == "" {
		answer.Worktrees = v.unopenedCheckouts(repos, records)
	}
	return answer, nil
}

// unopenedCheckouts lists the checkouts of the homes' repositories that are no homes yet.
func (v *Voss) unopenedCheckouts(repos []string, records []contracts.HomeRecord) []contracts.ApiWorktree {
	known := make(map[string]bool, len(records))
	for _, record := range records {
		known[v.abs(record.Path)] = true
	}
	var unopened []contracts.ApiWorktree
	for _, repo := range repos {
		for _, dir := range v.checkouts(repo) {
			if known[dir] {
				continue
			}
			git := v.inspectGit(dir)
			unopened = append(unopened, contracts.ApiWorktree{
				Name:        core.HomeName(dir),
				Path:        dir,
				DisplayPath: core.ShortenHomePath(dir, v.files.UserHome()),
				IsWorktree:  git.IsWorktree,
				Branch:      git.Branch,
				RepoRoot:    repo,
			})
		}
	}
	return unopened
}

// addHome makes a folder a home of this voss.
func (v *Voss) addHome(ctx context.Context, req contracts.ApiAddHomeRequest) (contracts.ApiHomeSummary, error) {
	if strings.TrimSpace(req.Path) == "" {
		return contracts.ApiHomeSummary{}, fmt.Errorf("Home directory path is required")
	}
	dir := v.files.ExpandUser(strings.TrimSpace(req.Path))
	if !v.files.IsDir(dir) {
		return contracts.ApiHomeSummary{}, fmt.Errorf("Directory not found: %s", dir)
	}
	record, err := v.homes.Touch(ctx, dir, req.Name)
	if err != nil {
		return contracts.ApiHomeSummary{}, err
	}
	v.tell(contracts.StudioEventHomesChanged, map[string]any{"slug": record.Slug})
	if homes, err := v.listHomes(ctx, v.abs(record.Path)); err == nil && len(homes.Homes) > 0 {
		return homes.Homes[0], nil
	}
	return contracts.ApiHomeSummary{HomeRecord: record, Exists: true}, nil
}
