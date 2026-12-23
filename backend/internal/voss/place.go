// A path as a place: what a person's typed path leads to, a folder or a firmware file.
package voss

import (
	"context"
	"net/http"
	"path/filepath"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// placeAt answers only for a folder that exists, and for a file that describes itself as firmware. It keeps nothing: the
// folder becomes a home, and the file counts as given, when the person picks it.
func (v *Voss) placeAt(ctx context.Context, typed, homeDir string) (contracts.ApiPlaceResponse, error) {
	typed = strings.TrimSpace(typed)
	if !strings.HasPrefix(typed, "/") && typed != "~" && !strings.HasPrefix(typed, "~/") {
		return contracts.ApiPlaceResponse{}, refuse(http.StatusBadRequest, contracts.E_INVALID_REQUEST, "give a path that starts with / or ~, not %q", typed)
	}
	path := v.files.ExpandUser(typed)
	place := contracts.ApiPlaceResponse{Path: path, DisplayPath: core.ShortenHomePath(path, v.files.UserHome())}

	if v.files.IsDir(path) {
		git := v.inspectGit(path)
		place.Kind, place.Name = contracts.PlaceFolder, core.HomeName(path)
		place.IsWorktree, place.Branch, place.RepoRoot = git.IsWorktree, git.Branch, git.RepoRoot
		if home, err := v.homes.GetByPath(ctx, path); err == nil && home != nil {
			place.Name, place.Slug = home.Name, home.Slug
		}
		return place, nil
	}

	// A person types a path letter by letter, so only what a build can have written is read and run.
	if filepath.Ext(path) != ".js" {
		return contracts.ApiPlaceResponse{}, notFound("no folder and no firmware file at %s", place.DisplayPath)
	}
	skill, err := v.readGiven(ctx, homeDir, path)
	if err != nil {
		return contracts.ApiPlaceResponse{}, err
	}
	place.Kind, place.Name = contracts.PlaceFirmware, skill.Name
	place.Description, place.HasUI = skill.About.Description, skill.HasUI
	return place, nil
}
