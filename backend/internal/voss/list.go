// Lists: the babas and the skills there are, and the links to babas.
package voss

import (
	"cmp"
	"context"
	"fmt"
	"net/url"
	"path"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// listSkills lists the skills a home can use.
func (v *Voss) listSkills(ctx context.Context, homeDir string, scope contracts.SkillScope) (contracts.ApiSkillsResponse, error) {
	discovered, err := v.skills.Discover(ctx, homeDir)
	if err != nil {
		return contracts.ApiSkillsResponse{}, err
	}
	skills := make([]contracts.ApiSkillSummary, 0, len(discovered))
	for _, skill := range discovered {
		if (scope == contracts.ScopePerson && skill.Source != contracts.SkillSourceGlobal) ||
			(scope == contracts.ScopeHome && skill.Source != contracts.SkillSourceHome) {
			continue
		}
		summary := contracts.ApiSkillSummary{
			Name:         skill.Name,
			Description:  skill.About.Description,
			Version:      skill.Version,
			VersionLabel: skill.About.Version,
			Path:         skill.File,
			Source:       skill.Source,
			HasUI:        skill.HasUI,
			HasSettings:  skill.About.Settings && skill.HasUI,
			Broken:       skill.Broken,
			Avatar:       blueprintAvatarURL(homeDir, skill.Name, skill.Avatar),
		}
		if skill.About.Paths != nil {
			summary.Paths = *skill.About.Paths
		}
		skills = append(skills, summary)
	}
	return contracts.ApiSkillsResponse{Skills: skills}, nil
}

// listBabas lists the babas that are awake, and the sleeping ones when asked, with what an agent has not been told yet.
func (v *Voss) listBabas(ctx context.Context, includeAsleep, drainNotices bool) (contracts.ApiBabasResponse, error) {
	stored, err := v.saves.List(ctx)
	if err != nil {
		return contracts.ApiBabasResponse{}, err
	}
	lives := make(map[contracts.RuntimeClaim]bool) // one answer per voss is enough for a list
	runsElsewhere := func(claim *contracts.RuntimeClaim) bool {
		if claim == nil || *claim == v.ownClaim() {
			return false
		}
		if _, asked := lives[*claim]; !asked {
			lives[*claim] = v.vossLives(*claim)
		}
		return lives[*claim]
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
		if saved := baba.Save; saved != nil {
			row.Skill, row.Name, row.Title, row.Change = saved.Skill, saved.Name, saved.Title, saved.Change
			row.Gen, row.UpdatedAt = saved.Gen, saved.SavedAt
			avatars[baba.BabaID] = saved.Avatar
			unborn = unborn || v.unborn(baba)
		}
		inFolder[baba.BabaID] = row
		if row.Saved && includeAsleep {
			byID[baba.BabaID] = row
		}
	}

	for _, open := range v.open.all() {
		row, hasFolder := inFolder[open.BabaID]
		if !hasFolder {
			row = contracts.ApiBabaSummary{BabaID: open.BabaID, HomeDir: open.HomeDir, Status: contracts.BabaAsleep, Route: "/"}
		}
		row.Skill, row.Open = open.Skill, true
		row.Title, row.Name = cmp.Or(row.Title, open.Title), cmp.Or(row.Name, open.Name)
		row.UpdatedAt = cmp.Or(row.UpdatedAt, open.OpenedAt)
		avatars[open.BabaID] = cmp.Or(avatars[open.BabaID], open.Avatar)
		inFolder[open.BabaID] = row
		if includeAsleep {
			byID[open.BabaID] = row
		}
	}

	for _, info := range v.babas.List(false) {
		row := inFolder[info.BabaID]
		row.BabaID, row.Skill, row.HomeDir = info.BabaID, info.Skill, info.HomeDir
		row.Status, row.Gen, row.Route, row.UpdatedAt = info.Status, info.Gen, info.Route, info.UpdatedAt
		row.Saved = row.Saved || info.Gen > 0
		if baba := v.liveBaba(info.BabaID); baba != nil {
			known := baba.facts()
			row.Name, row.Change, row.Title = known.name, known.change, cmp.Or(known.title, row.Title)
			avatars[info.BabaID] = known.avatar
		}
		byID[info.BabaID] = row
	}

	blueprints := v.blueprintAvatars(ctx)
	for id, row := range byID {
		row.Avatar = babaAvatarURL(id, avatars[id])
		row.BlueprintAvatar = blueprintAvatarURL(row.HomeDir, row.Skill, v.drawnFor(row.HomeDir, id, row.Skill, blueprints)) + "&baba=" + url.QueryEscape(id)
		row.URL = v.babaURL(row.Skill, id)
		byID[id] = row
	}
	v.addressBabas(ctx, byID, inFolder)

	babas := make([]contracts.ApiBabaSummary, 0, len(byID))
	for _, row := range byID {
		row.StudioURL = v.studioBabaURL(ctx, row)
		babas = append(babas, row)
	}
	sort.Slice(babas, func(i, j int) bool {
		if babas[i].UpdatedAt != babas[j].UpdatedAt {
			return babas[i].UpdatedAt > babas[j].UpdatedAt
		}
		return babas[i].BabaID < babas[j].BabaID
	})

	if unborn {
		go v.bearUnborn()
	}

	notices := v.babas.PeekNotices
	if drainNotices {
		notices = v.babas.DrainNotices
	}
	return contracts.ApiBabasResponse{Notices: notices(), Babas: babas}, nil
}

// babasIn keeps the babas of one home, or all of them when homeDir is empty.
func (v *Voss) babasIn(babas []contracts.ApiBabaSummary, homeDir string) []contracts.ApiBabaSummary {
	if homeDir == "" {
		return babas
	}
	own := make([]contracts.ApiBabaSummary, 0, len(babas))
	for _, baba := range babas {
		if v.abs(baba.HomeDir) == homeDir {
			own = append(own, baba)
		}
	}
	return own
}

// babaHomeDir finds the home a baba belongs to, or "" when no record of the baba is left.
func (v *Voss) babaHomeDir(ctx context.Context, babaID string) string {
	dir := ""
	if baba := v.liveBaba(babaID); baba != nil {
		dir = baba.facts().homeDir
	}
	if dir == "" {
		open, _ := v.open.get(babaID)
		dir = open.HomeDir
	}
	if dir == "" {
		dir = v.saves.Find(ctx, babaID)
	}
	return v.abs(dir)
}

// babaURL is where a baba's own page lives. Each baba has an origin of its own.
func (v *Voss) babaURL(skill, babaID string) string {
	return fmt.Sprintf("http://%s.%s.localhost:%d/", skill, babaID, v.port())
}

// studioURL links to a place inside a home. A folder that is not registered has no address, so it links to the voss's own page.
func (v *Voss) studioURL(ctx context.Context, homeDir, place string) string {
	base := fmt.Sprintf("http://localhost:%d/", v.port())
	if strings.TrimSpace(homeDir) == "" {
		return base
	}
	home, err := v.homes.GetByPath(ctx, v.abs(homeDir))
	if err != nil || home == nil {
		return base
	}
	return base + url.PathEscape(home.Slug) + place
}

// studioBabaURL links to a baba by its name, as its address writes it. A baba whose address needs its id, or whose name is
// a page of Studio, is linked by its id.
func (v *Voss) studioBabaURL(ctx context.Context, baba contracts.ApiBabaSummary) string {
	word := path.Base(baba.Address)
	if baba.Address == "" || word == baba.BabaID || core.IsStudioPage(word) {
		return v.studioURL(ctx, baba.HomeDir, "/babas/"+url.PathEscape(baba.BabaID))
	}
	return v.studioURL(ctx, baba.HomeDir, "/"+url.PathEscape(word))
}
