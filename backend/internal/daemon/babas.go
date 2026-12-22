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
			Avatar:       blueprintAvatarURL(homeDir, skill.Name, skill.Avatar),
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

	stored, err := d.saves.List(ctx)
	if err != nil {
		return contracts.ApiBabasResponse{}, err
	}
	elsewhere := make(map[contracts.RuntimeClaim]bool) // one answer per host is enough for a list
	runsElsewhere := func(claim *contracts.RuntimeClaim) bool {
		if claim == nil || *claim == d.ownClaim() {
			return false
		}
		alive, asked := elsewhere[*claim]
		if !asked {
			alive = hostLives(*claim)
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
			Runtime:       contracts.BabaRuntimeClosed,
			Route:         "/",
			HasSave:       baba.Save.Changed(),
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
		if row.HasSave && includeClosed {
			byID[baba.BabaID] = row
		}
	}

	for _, rec := range d.snapshotOpenBabas() {
		row, hasFolder := inFolder[rec.BabaID]
		if !hasFolder {
			row = contracts.ApiBabaSummary{BabaID: rec.BabaID, HomeDir: rec.HomeDir, Runtime: contracts.BabaRuntimeClosed, Route: "/"}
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
		if includeClosed {
			byID[rec.BabaID] = row
		}
	}

	for _, snap := range d.babas.List(false) {
		row := inFolder[snap.BabaID]
		row.BabaID, row.Skill, row.HomeDir = snap.BabaID, snap.Skill, snap.HomeDir
		row.Runtime, row.Gen, row.Route, row.UpdatedAt = snap.Runtime, snap.Gen, snap.Route, snap.UpdatedAt
		row.HasSave = row.HasSave || snap.Gen > 0
		if slot := d.getSlot(snap.BabaID); slot != nil {
			row.Name, row.Change = slot.getName(), slot.getChange()
			avatars[snap.BabaID] = slot.getAvatar()
			if title := slot.getTitle(); title != "" {
				row.Title = title
			}
		}
		byID[snap.BabaID] = row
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
		dir = d.saves.Find(ctx, babaID)
	}
	if dir == "" {
		return ""
	}
	return absCleanPath(dir)
}

// babaURL is where a baba's own page lives. Each baba has an origin of its own.
func (d *Daemon) babaURL(skill, babaID string) string {
	return fmt.Sprintf("http://%s.%s.localhost:%d/", skill, babaID, d.Port())
}

// studioURL links to a place inside a home. A folder that is not registered has no address, so it links to the voss's own page.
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
