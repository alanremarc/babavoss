// Lists of babas and skills, and the addresses of babas in Studio.
package daemon

import (
	"context"
	"fmt"
	"net/url"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// ListSkills returns discovered skills with their manifest summary.
func (d *Daemon) ListSkills(ctx context.Context, homeDir, scope string) (contracts.ApiSkillsResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	discovered, err := d.registry.Discover(ctx, homeDir)
	if err != nil {
		return contracts.ApiSkillsResponse{}, err
	}

	skills := make([]contracts.ApiSkillSummary, 0, len(discovered))
	for _, skill := range discovered {
		if scope == "user" && skill.Source != contracts.SkillSourceGlobal {
			continue
		}
		if scope == "home" && skill.Source != contracts.SkillSourceHome {
			continue
		}

		var caps contracts.CapabilityDeclarations
		if skill.Manifest.Capabilities != nil {
			caps = *skill.Manifest.Capabilities
		}

		summary := contracts.ApiSkillSummary{
			Name:         skill.Name,
			Description:  skill.Manifest.Description,
			Version:      skill.Manifest.Version,
			Source:       skill.Source,
			Mode:         skill.Mode,
			HasUI:        skill.UIPath != "",
			HasSettings:  skill.Manifest.Settings && skill.UIPath != "",
			BundleSha256: skill.BundleSha256,
			Capabilities: caps,
		}
		skills = append(skills, summary)
	}

	return contracts.ApiSkillsResponse{Skills: skills}, nil
}

// ListBabas lists live (and optionally closed/saved) babas along with queued human-first notices.
func (d *Daemon) ListBabas(ctx context.Context, includeClosed, drainNotices bool) (contracts.ApiBabasResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	savedList, err := d.saves.List(ctx)
	if err != nil {
		return contracts.ApiBabasResponse{}, err
	}

	canUndo := make(map[string]bool)
	if keptList, err := d.resets.List(ctx); err == nil {
		for _, env := range keptList {
			canUndo[env.BabaID] = true
		}
	}
	savedByBaba := make(map[string]contracts.SaveEnvelope, len(savedList))
	for _, env := range savedList {
		savedByBaba[env.BabaID] = env
	}

	byID := make(map[string]contracts.ApiBabaSummary)
	port := d.Port()
	openSet := d.openBabaIDSet()

	for _, snap := range d.babas.List(includeClosed) {
		savedEnv, hasSave := savedByBaba[snap.BabaID]
		title := savedEnv.Title
		if slot := d.getSlot(snap.BabaID); slot != nil {
			if liveTitle := slot.getTitle(); liveTitle != "" {
				title = liveTitle
			}
		}
		_, isOpen := openSet[snap.BabaID]
		byID[snap.BabaID] = contracts.ApiBabaSummary{
			BabaID:    snap.BabaID,
			Skill:     snap.Skill,
			Title:     title,
			HomeDir:   snap.HomeDir,
			Runtime:   snap.Runtime,
			Open:      isOpen,
			Gen:       snap.Gen,
			Route:     snap.Route,
			URL:       fmt.Sprintf("http://%s.%s.localhost:%d/", snap.Skill, snap.BabaID, port),
			StudioURL: d.studioBabaURL(ctx, snap.HomeDir, snap.BabaID),
			UpdatedAt: snap.UpdatedAt,
			HasSave:   hasSave,
			CanUndo:   canUndo[snap.BabaID],
		}
	}

	if includeClosed {
		for _, rec := range d.snapshotOpenBabas() {
			if existing, exists := byID[rec.BabaID]; exists {
				existing.Open = true
				byID[rec.BabaID] = existing
				continue
			}
			savedEnv, hasSave := savedByBaba[rec.BabaID]
			title := rec.Title
			homeDir := rec.HomeDir
			gen := 0
			updatedAt := rec.OpenedAt
			if hasSave {
				if savedEnv.Title != "" {
					title = savedEnv.Title
				}
				if savedEnv.HomeDir != "" {
					homeDir = savedEnv.HomeDir
				}
				gen = savedEnv.Gen
				if savedEnv.SavedAt != "" {
					updatedAt = savedEnv.SavedAt
				}
			}
			byID[rec.BabaID] = contracts.ApiBabaSummary{
				BabaID:    rec.BabaID,
				Skill:     rec.Skill,
				Title:     title,
				HomeDir:   homeDir,
				Runtime:   contracts.BabaRuntimeClosed,
				Open:      true,
				Gen:       gen,
				Route:     "/",
				URL:       fmt.Sprintf("http://%s.%s.localhost:%d/", rec.Skill, rec.BabaID, port),
				StudioURL: d.studioBabaURL(ctx, homeDir, rec.BabaID),
				UpdatedAt: updatedAt,
				HasSave:   hasSave,
				CanUndo:   canUndo[rec.BabaID],
			}
		}

		for _, env := range savedList {
			if _, exists := byID[env.BabaID]; !exists {
				byID[env.BabaID] = contracts.ApiBabaSummary{
					BabaID:    env.BabaID,
					Skill:     env.Skill,
					Title:     env.Title,
					HomeDir:   env.HomeDir,
					Runtime:   contracts.BabaRuntimeClosed,
					Gen:       env.Gen,
					Route:     "/",
					URL:       fmt.Sprintf("http://%s.%s.localhost:%d/", env.Skill, env.BabaID, port),
					StudioURL: d.studioBabaURL(ctx, env.HomeDir, env.BabaID),
					UpdatedAt: env.SavedAt,
					HasSave:   true,
					CanUndo:   canUndo[env.BabaID],
				}
			}
		}
	}

	babas := make([]contracts.ApiBabaSummary, 0, len(byID))
	for _, p := range byID {
		babas = append(babas, p)
	}
	sort.Slice(babas, func(i, j int) bool {
		if babas[i].UpdatedAt != babas[j].UpdatedAt {
			return babas[i].UpdatedAt > babas[j].UpdatedAt
		}
		return babas[i].BabaID < babas[j].BabaID
	})

	var notices []contracts.BabaNotice
	if drainNotices {
		notices = d.babas.DrainNotices()
	} else {
		notices = d.babas.PeekNotices()
	}

	return contracts.ApiBabasResponse{
		Notices: notices,
		Babas:   babas,
	}, nil
}

// babasIn keeps the babas of one home, or all of them when homeDir is empty.
func babasIn(babas []contracts.ApiBabaSummary, homeDir string) []contracts.ApiBabaSummary {
	if homeDir == "" {
		return babas
	}
	own := make([]contracts.ApiBabaSummary, 0, len(babas))
	for _, baba := range babas {
		if absCleanPath(baba.HomeDir) == homeDir {
			own = append(own, baba)
		}
	}
	return own
}

// babaHomeDir finds the home a baba belongs to, or "" when no record of the baba is left.
func (d *Daemon) babaHomeDir(ctx context.Context, babaID string) string {
	dir := ""
	if slot := d.getSlot(babaID); slot != nil {
		dir = slot.getHomeDir()
	}
	if dir == "" {
		if rec, ok := d.getOpenBaba(babaID); ok {
			dir = rec.HomeDir
		}
	}
	if dir == "" {
		if saved, err := d.saves.Load(ctx, babaID); err == nil && saved != nil {
			dir = saved.HomeDir
		}
	}
	if dir == "" {
		return ""
	}
	return absCleanPath(dir)
}

// studioURL links to a place inside a home. A folder that is not registered has no address, so it links to the picker.
func (d *Daemon) studioURL(ctx context.Context, homeDir, place string) string {
	base := fmt.Sprintf("http://localhost:%d/", d.Port())
	if strings.TrimSpace(homeDir) == "" {
		return base
	}
	rec, err := d.homes.GetByPath(ctx, absCleanPath(homeDir))
	if err != nil || rec == nil {
		return base
	}
	return base + url.PathEscape(rec.Slug) + place
}

func (d *Daemon) studioBabaURL(ctx context.Context, homeDir, babaID string) string {
	return d.studioURL(ctx, homeDir, "/babas/"+url.PathEscape(babaID))
}
