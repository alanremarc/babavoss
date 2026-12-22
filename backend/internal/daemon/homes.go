// Registered homes and their summaries.
package daemon

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/adapters/fspicker"
	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (d *Daemon) resolveHomeDirFromParams(ctx context.Context, homeSlug, homeDir string) string {
	if strings.TrimSpace(homeDir) != "" {
		return absCleanPath(strings.TrimSpace(homeDir))
	}
	if strings.TrimSpace(homeSlug) != "" {
		if rec, err := d.homes.GetBySlug(ctx, strings.TrimSpace(homeSlug)); err == nil && rec != nil {
			return rec.Path
		}
	}
	return ""
}

// knownHomes lists every folder that may hold babas: registered homes, and those of open or used babas.
func (d *Daemon) knownHomes() []string {
	dirs := make([]string, 0, 16)
	if records, err := d.homes.List(context.Background()); err == nil {
		for _, rec := range records {
			dirs = append(dirs, rec.Path)
		}
	}
	for _, rec := range d.snapshotOpenBabas() {
		dirs = append(dirs, rec.HomeDir)
	}
	d.slotsMu.RLock()
	for _, slot := range d.slots {
		dirs = append(dirs, slot.getHomeDir())
	}
	d.slotsMu.RUnlock()
	dirs = append(dirs, d.defaultHomeDir)

	seen := make(map[string]bool, len(dirs))
	return slices.DeleteFunc(dirs, func(dir string) bool {
		skip := dir == "" || seen[dir]
		seen[dir] = true
		return skip
	})
}

func (d *Daemon) touchHomeIfDir(ctx context.Context, dir, name string) {
	normalized := absCleanPath(dir)
	info, err := os.Stat(normalized)
	if err != nil || !info.IsDir() {
		return
	}
	existing, _ := d.homes.GetByPath(ctx, normalized)
	if _, err := d.homes.Touch(ctx, normalized, name); err == nil && existing == nil {
		d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"path": normalized})
	}
}

// meetHome makes a folder known when babas already live in it, as after they were moved or copied there.
func (d *Daemon) meetHome(ctx context.Context, dir string) {
	if dir = strings.TrimSpace(dir); dir == "" || !stores.HoldsBabas(dir) {
		return
	}
	if known, _ := d.homes.GetByPath(ctx, absCleanPath(dir)); known == nil {
		d.touchHomeIfDir(ctx, dir, "")
	}
}

func (d *Daemon) resolveRequestHomeDir(ctx context.Context, u *url.URL) string {
	slug := strings.TrimSpace(u.Query().Get("home"))
	if slug != "" {
		if found, err := d.homes.GetBySlug(ctx, slug); err == nil && found != nil {
			return found.Path
		}
	}

	explicitDir := strings.TrimSpace(u.Query().Get("homeDir"))
	if explicitDir != "" {
		resolvedDir := absCleanPath(explicitDir)
		d.touchHomeIfDir(ctx, resolvedDir, "")
		return resolvedDir
	}

	return d.defaultHomeDir
}

// ListHomes returns all registered homes enriched with skill and baba counts.
func (d *Daemon) ListHomes(ctx context.Context) (contracts.ApiHomesResponse, error) {
	return d.listHomesIn(ctx, "")
}

// listHomesIn is ListHomes limited to the home at onlyDir, or every home when onlyDir is empty.
func (d *Daemon) listHomesIn(ctx context.Context, onlyDir string) (contracts.ApiHomesResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	records, err := d.homes.List(ctx)
	if err != nil {
		return contracts.ApiHomesResponse{}, err
	}
	saved, _ := d.saves.List(ctx)
	live := d.babas.List(false)
	words, _ := d.homeWords(ctx)

	summaries := make([]contracts.ApiHomeSummary, 0, len(records))
	defaultAbs := absCleanPath(d.defaultHomeDir)
	defaultSlug := ""
	userHomeDir, _ := os.UserHomeDir()

	for _, rec := range records {
		normalized := absCleanPath(rec.Path)
		if onlyDir != "" && normalized != onlyDir {
			continue
		}
		info, statErr := os.Stat(normalized)
		exists := statErr == nil && info.IsDir()

		skillCount := 0
		if exists {
			if discovered, discErr := d.registry.Discover(ctx, normalized); discErr == nil {
				skillCount = len(discovered)
			}
		}

		openIDs := make(map[string]struct{})
		for _, p := range live {
			if p.Runtime != contracts.BabaRuntimeClosed && absCleanPath(p.HomeDir) == normalized {
				openIDs[p.BabaID] = struct{}{}
			}
		}
		for _, rec := range d.snapshotOpenBabas() {
			if absCleanPath(rec.HomeDir) == normalized {
				openIDs[rec.BabaID] = struct{}{}
			}
		}
		openBabas := len(openIDs)
		savedBabas := 0
		for _, s := range saved {
			if s.HomeDir == normalized && s.Save.Changed() {
				savedBabas++
			}
		}

		if normalized == defaultAbs {
			defaultSlug = rec.Slug
		}

		var gitMeta fspicker.GitMetadata
		if exists {
			gitMeta = fspicker.InspectGit(normalized)
		}

		summaries = append(summaries, contracts.ApiHomeSummary{
			HomeRecord:  rec,
			DisplayPath: fspicker.ShortenHomePath(normalized, userHomeDir),
			IsGit:       gitMeta.IsGit,
			IsWorktree:  gitMeta.IsWorktree,
			Branch:      gitMeta.Branch,
			RepoRoot:    gitMeta.RepoRoot,
			Exists:      exists,
			Address:     vossAddress() + "/" + words[normalized],
			SkillCount:  skillCount,
			OpenBabas:   openBabas,
			SavedBabas:  savedBabas,
		})
	}

	return contracts.ApiHomesResponse{
		Homes:           summaries,
		DefaultHomeSlug: defaultSlug,
	}, nil
}

// AddHome registers an existing local directory as a home.
func (d *Daemon) AddHome(ctx context.Context, req contracts.ApiAddHomeRequest) (contracts.ApiHomeSummary, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	rawPath := strings.TrimSpace(req.Path)
	if rawPath == "" {
		return contracts.ApiHomeSummary{}, fmt.Errorf("Home directory path is required")
	}

	userHomeDir, _ := os.UserHomeDir()
	normalized := fspicker.ExpandUserPath(rawPath, userHomeDir)
	info, err := os.Stat(normalized)
	if err != nil || !info.IsDir() {
		return contracts.ApiHomeSummary{}, fmt.Errorf("Directory not found: %s", normalized)
	}

	rec, err := d.homes.Touch(ctx, normalized, req.Name)
	if err != nil {
		return contracts.ApiHomeSummary{}, err
	}
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"slug": rec.Slug})

	all, err := d.ListHomes(ctx)
	if err == nil {
		for _, p := range all.Homes {
			if p.Slug == rec.Slug {
				return p, nil
			}
		}
	}

	return contracts.ApiHomeSummary{
		HomeRecord: rec,
		Exists:     true,
	}, nil
}

// Helper for filepath.Dir in fs/discover
func dirOf(p string) string {
	return filepath.Dir(p)
}
