// The API routes about homes: which there are, the folders that could be one, and the skills in them.
package voss

import (
	"net/http"
	"path/filepath"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (v *Voss) apiListHomes(r *http.Request) (any, error) {
	homeDir, err := v.onlyHome(r)
	if err != nil {
		return nil, err
	}
	return v.listHomes(r.Context(), homeDir)
}

func (v *Voss) apiAddHome(r *http.Request) (any, error) {
	body, _, err := decode[contracts.ApiAddHomeRequest](v, r)
	if err != nil {
		return nil, err
	}
	return v.addHome(r.Context(), body)
}

func (v *Voss) apiRemoveHome(r *http.Request) (any, error) {
	slug := r.PathValue("slug")
	removed, err := v.homes.Remove(r.Context(), slug)
	if err != nil {
		return nil, err
	}
	if !removed {
		return nil, notFound(`home "%s" not found`, slug)
	}
	v.tell(contracts.StudioEventHomesChanged, map[string]any{"slug": slug})
	return map[string]any{"ok": true, "slug": slug}, nil
}

func (v *Voss) apiDiscoverFolders(r *http.Request) (any, error) {
	var roots []string
	if v.defaultHomeDir != "" {
		roots = append(roots, v.defaultHomeDir)
	}
	homes, _ := v.homes.List(r.Context())
	for _, home := range homes {
		roots = append(roots, filepath.Dir(home.Path))
	}
	return v.folders.Discover(roots), nil
}

func (v *Voss) apiBrowseFolder(r *http.Request) (any, error) {
	return v.folders.Browse(r.URL.Query().Get("path")), nil
}

func (v *Voss) apiPickFolder(r *http.Request) (any, error) {
	if err := needsPerson(r, "Opening a native OS folder picker requires explicit user interaction"); err != nil {
		return nil, err
	}
	body, _, _ := decode[struct {
		StartDir string `json:"startDir"`
	}](v, r)
	return v.folders.Pick(r.Context(), body.StartDir), nil
}

func skillScope(r *http.Request) contracts.SkillScope {
	switch scope := contracts.SkillScope(r.URL.Query().Get("scope")); scope {
	case contracts.ScopeHome, contracts.ScopePerson:
		return scope
	default:
		return contracts.ScopeAll
	}
}

func (v *Voss) apiListSkills(r *http.Request) (any, error) {
	return v.listSkills(r.Context(), v.homeAsked(r), skillScope(r))
}

func (v *Voss) apiListPromptware(r *http.Request) (any, error) {
	return v.promptware.List(v.homeAsked(r), skillScope(r)), nil
}

func (v *Voss) apiPromptware(r *http.Request) (any, error) {
	slug := r.PathValue("slug")
	detail := v.promptware.Detail(v.homeAsked(r), slug, skillScope(r))
	if detail == nil {
		return nil, notFound(`skill "%s" not found`, slug)
	}
	return detail, nil
}
