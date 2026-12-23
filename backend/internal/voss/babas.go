// Lists of babas and skills, and the addresses of babas in Studio.
package voss

import (
	"context"
	"fmt"
	"net/url"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// ListSkills returns discovered skills with their manifest summary.
func (d *Voss) ListSkills(ctx context.Context, homeDir, scope string) (contracts.ApiSkillsResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	discovered, err := d.registry.Discover(ctx, homeDir)
	if err != nil {
		return contracts.ApiSkillsResponse{}, err
	}

	skills := make([]contracts.ApiSkillSummary, 0, len(discovered))
	for _, skill := range discovered {
		if scope == "person" && skill.Source != contracts.SkillSourceGlobal {
			continue
		}
		if scope == "home" && skill.Source != contracts.SkillSourceHome {
			continue
		}

		var paths contracts.DeclaredPaths
		if skill.Manifest.Paths != nil {
			paths = *skill.Manifest.Paths
		}

		summary := contracts.ApiSkillSummary{
			Name:         skill.Name,
			Description:  skill.Manifest.Description,
			Version:      skill.Manifest.Version,
			Source:       skill.Source,
			HasUI:        skill.UIPath != "",
			HasSettings:  skill.Manifest.Settings && skill.UIPath != "",
			BundleSha256: skill.BundleSha256,
			Paths:        paths,
			Avatar:       blueprintAvatarURL(homeDir, skill.Name, skill.Avatar),
		}
		skills = append(skills, summary)
	}

	return contracts.ApiSkillsResponse{Skills: skills}, nil
}

// ListBabas lists the babas that are awake, and the sleeping ones when asked, with what an agent has not been told yet.
func (d *Voss) ListBabas(ctx context.Context, includeAsleep, drainNotices bool) (contracts.ApiBabasResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	stored, err := d.saves.List(ctx)
	if err != nil {
		return contracts.ApiBabasResponse{}, err
	}
	elsewhere := make(map[contracts.RuntimeClaim]bool) // one answer per voss is enough for a list
	runsElsewhere := func(claim *contracts.RuntimeClaim) bool {
		if claim == nil || *claim == d.ownClaim() {
			return false
		}
		alive, asked := elsewhere[*claim]
		if !asked {
			alive = vossLives(*claim)
			elsewhere[*claim] = alive
		}
		return alive
	}

	unborn := false
	avatars := make(map[string]string)
	byID := make(map[string]contracts.ApiBabaSummary)
	inFolder := make(map[string]contracts.ApiBabaSummary, len(stored))
	for _, baba := range stored {
		row := contracts.ApiBabaSummary{
			BabaID:        baba.BabaID,
			HomeDir:       baba.HomeDir,
			Status:        contracts.BabaAsleep,
			Route:         "/",
			Saved:         baba.Save.Changed(),
			CanUndo:       baba.CanUndo,
			UpdateFailed:  baba.UpdateFailed,
			RunsElsewhere: runsElsewhere(baba.Claim),
		}
		if env := baba.Save; env != nil {
			row.Skill, row.Name, row.Title, row.Change = env.Skill, env.Name, env.Title, env.Change
			row.Gen, row.UpdatedAt = env.Gen, env.SavedAt
			avatars[baba.BabaID] = env.Avatar
			unborn = unborn || d.unborn(baba)
		}
		inFolder[baba.BabaID] = row
		if row.Saved && includeAsleep {
			byID[baba.BabaID] = row
		}
	}

	for _, rec := range d.listOpenBabas() {
		row, hasFolder := inFolder[rec.BabaID]
		if !hasFolder {
			row = contracts.ApiBabaSummary{BabaID: rec.BabaID, HomeDir: rec.HomeDir, Status: contracts.BabaAsleep, Route: "/"}
		}
		row.Skill, row.Open = rec.Skill, true
		if row.Title == "" {
			row.Title = rec.Title
		}
		if row.Name == "" {
			row.Name = rec.Name
		}
		if avatars[rec.BabaID] == "" {
			avatars[rec.BabaID] = rec.Avatar
		}
		if row.UpdatedAt == "" {
			row.UpdatedAt = rec.OpenedAt
		}
		inFolder[rec.BabaID] = row
		if includeAsleep {
			byID[rec.BabaID] = row
		}
	}

	for _, info := range d.babas.List(false) {
		row := inFolder[info.BabaID]
		row.BabaID, row.Skill, row.HomeDir = info.BabaID, info.Skill, info.HomeDir
		row.Status, row.Gen, row.Route, row.UpdatedAt = info.Status, info.Gen, info.Route, info.UpdatedAt
		row.Saved = row.Saved || info.Gen > 0
		if slot := d.getSlot(info.BabaID); slot != nil {
			row.Name, row.Change = slot.getName(), slot.getChange()
			avatars[info.BabaID] = slot.getAvatar()
			if title := slot.getTitle(); title != "" {
				row.Title = title
			}
		}
		byID[info.BabaID] = row
	}

	blueprints := d.blueprintAvatars(ctx)
	for id, row := range byID {
		row.Avatar = babaAvatarURL(id, avatars[id])
		row.BlueprintAvatar = blueprintAvatarURL(row.HomeDir, row.Skill, d.drawnFor(row.HomeDir, id, row.Skill, blueprints)) + "&baba=" + url.QueryEscape(id)
		row.URL = d.babaURL(row.Skill, id)
		row.StudioURL = d.studioBabaURL(ctx, row.HomeDir, id)
		byID[id] = row
	}
	d.addressBabas(ctx, byID, inFolder)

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

	if unborn {
		go d.bearUnborn()
	}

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
func (d *Voss) babaHomeDir(ctx context.Context, babaID string) string {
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
		dir = d.saves.Find(ctx, babaID)
	}
	if dir == "" {
		return ""
	}
	return absCleanPath(dir)
}

// babaURL is where a baba's own page lives. Each baba has an origin of its own.
func (d *Voss) babaURL(skill, babaID string) string {
	return fmt.Sprintf("http://%s.%s.localhost:%d/", skill, babaID, d.Port())
}

// studioURL links to a place inside a home. A folder that is not registered has no address, so it links to the voss's own page.
func (d *Voss) studioURL(ctx context.Context, homeDir, place string) string {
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

func (d *Voss) studioBabaURL(ctx context.Context, homeDir, babaID string) string {
	return d.studioURL(ctx, homeDir, "/babas/"+url.PathEscape(babaID))
}
