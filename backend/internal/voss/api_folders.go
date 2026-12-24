// The API routes about folders: which there are, what a typed path leads to, and the skills a baba of one can use.
package voss

import (
	"net/http"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (v *Voss) apiListFolders(r *http.Request) (any, error) {
	return v.listFolders(r.Context(), v.homeFromQuery(r))
}

func (v *Voss) apiPlace(r *http.Request) (any, error) {
	return v.placeAt(r.Context(), r.URL.Query().Get("path"), v.homeFromQuery(r))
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
	return v.listSkills(r.Context(), v.homeOrDefault(v.homeFromQuery(r)), skillScope(r))
}

func (v *Voss) apiListPromptware(r *http.Request) (any, error) {
	return v.promptware.List(v.homeOrDefault(v.homeFromQuery(r)), skillScope(r)), nil
}

func (v *Voss) apiPromptware(r *http.Request) (any, error) {
	slug := r.PathValue("slug")
	detail := v.promptware.Detail(v.homeOrDefault(v.homeFromQuery(r)), slug, skillScope(r))
	if detail == nil {
		return nil, notFound(`skill "%s" not found`, slug)
	}
	return detail, nil
}
