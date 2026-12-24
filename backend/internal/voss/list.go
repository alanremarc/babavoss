// Lists: the babas and the tools there are, and the links to babas.
package voss

import (
	"cmp"
	"context"
	"fmt"
	"net/url"
	"sort"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// listTools lists the tools a baba of a folder can use.
func (v *Voss) listTools(ctx context.Context, folder string, scope contracts.SkillScope) (contracts.ApiToolsResponse, error) {
	discovered, err := v.tools.Discover(ctx, folder)
	if err != nil {
		return contracts.ApiToolsResponse{}, err
	}
	tools := make([]contracts.ApiToolSummary, 0, len(discovered))
	for _, tool := range discovered {
		if (scope == contracts.ScopePerson && tool.Source != contracts.ToolSourceGlobal) ||
			(scope == contracts.ScopeFolder && tool.Source != contracts.ToolSourceFolder) {
			continue
		}
		summary := contracts.ApiToolSummary{
			Name:         tool.Name,
			Description:  tool.About.Description,
			Version:      tool.Version,
			VersionLabel: tool.About.Version,
			Path:         tool.File,
			Source:       tool.Source,
			HasUI:        tool.HasUI,
			HasSettings:  tool.About.Settings && tool.HasUI,
			Broken:       tool.Broken,
			Avatar:       firmwareAvatarURL(folder, tool.Name, tool.Avatar),
		}
		if tool.About.Paths != nil {
			summary.Paths = *tool.About.Paths
		}
		tools = append(tools, summary)
	}
	return contracts.ApiToolsResponse{Tools: tools}, nil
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

	avatars, files := make(map[string]string), make(map[string]string) // by baba
	byID := make(map[string]contracts.ApiBabaSummary)
	inFolder := make(map[string]contracts.ApiBabaSummary, len(stored))
	for _, baba := range stored {
		row := contracts.ApiBabaSummary{
			BabaID:        baba.BabaID,
			Status:        contracts.BabaAsleep,
			Route:         "/",
			Saved:         baba.Save.Changed(),
			CanUndo:       baba.CanUndo,
			RunsElsewhere: runsElsewhere(baba.Claim),
		}
		if saved := baba.Save; saved != nil {
			row.Tool, row.Folder, row.Name, row.Title, row.Change = saved.Tool, saved.Folder, saved.Name, saved.Title, saved.Change
			row.Gen, row.UpdatedAt = saved.Gen, saved.SavedAt
			avatars[baba.BabaID], files[baba.BabaID] = saved.Avatar, saved.Firmware
		}
		inFolder[baba.BabaID] = row
		if row.Saved && includeAsleep {
			byID[baba.BabaID] = row
		}
	}

	for _, open := range v.open.all() {
		row, hasFolder := inFolder[open.BabaID]
		if !hasFolder {
			row = contracts.ApiBabaSummary{BabaID: open.BabaID, Status: contracts.BabaAsleep, Route: "/"}
		}
		row.Tool, row.Folder, row.Open = open.Tool, cmp.Or(row.Folder, open.Folder), true
		row.Title, row.Name = cmp.Or(row.Title, open.Title), cmp.Or(row.Name, open.Name)
		row.UpdatedAt = cmp.Or(row.UpdatedAt, open.OpenedAt)
		avatars[open.BabaID] = cmp.Or(avatars[open.BabaID], open.Avatar)
		files[open.BabaID] = cmp.Or(files[open.BabaID], open.Firmware)
		inFolder[open.BabaID] = row
		if includeAsleep {
			byID[open.BabaID] = row
		}
	}

	for _, info := range v.babas.List(false) {
		row := inFolder[info.BabaID]
		row.BabaID, row.Tool, row.Folder = info.BabaID, info.Tool, info.Folder
		row.Status, row.Gen, row.Route, row.UpdatedAt = info.Status, info.Gen, info.Route, info.UpdatedAt
		row.Saved = row.Saved || info.Gen > 0
		if baba := v.liveBaba(info.BabaID); baba != nil {
			known := baba.facts()
			row.Name, row.Change, row.Title = known.name, known.change, cmp.Or(known.title, row.Title)
			avatars[info.BabaID], files[info.BabaID] = known.avatar, known.firmware
		}
		byID[info.BabaID] = row
	}

	type reading struct {
		tool *contracts.DiscoveredTool
		err  error
	}
	readings := make(map[string]reading) // many babas share a file
	babas := make([]contracts.ApiBabaSummary, 0, len(byID))
	for id, row := range byID {
		row.Avatar = babaAvatarURL(id, avatars[id])
		at, read := readings[files[id]]
		if !read {
			at.tool, at.err = v.firmwareAt(ctx, row.Folder, files[id])
			readings[files[id]] = at
		}
		drawn := ""
		if at.tool != nil {
			drawn = at.tool.Avatar
		}
		row.FirmwareAvatar = firmwareAvatarURL(row.Folder, row.Tool, drawn) + "&baba=" + url.QueryEscape(id)
		if row.Status == contracts.BabaAsleep && !row.RunsElsewhere {
			row.Waits = waitsNow(v.liveBaba(id), at.tool, at.err)
		}
		row.URL, row.StudioURL = v.babaURL(row.Tool, id), v.studioURL(id, row.Name)
		row.Address = core.JoinAddress(v.address(), addressPart(id, row.Name))
		babas = append(babas, row)
	}
	sort.Slice(babas, func(i, j int) bool {
		if babas[i].UpdatedAt != babas[j].UpdatedAt {
			return babas[i].UpdatedAt > babas[j].UpdatedAt
		}
		return babas[i].BabaID < babas[j].BabaID
	})

	notices := v.babas.PeekNotices
	if drainNotices {
		notices = v.babas.DrainNotices
	}
	return contracts.ApiBabasResponse{Notices: notices(), Babas: babas}, nil
}

// babaURL is where a baba's own page lives. Each baba has an origin of its own.
func (v *Voss) babaURL(tool, babaID string) string {
	return fmt.Sprintf("http://%s.%s.localhost:%d/", tool, babaID, v.port())
}
