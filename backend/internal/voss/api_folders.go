// The API routes about folders: which there are, what a typed path leads to, and the tools a baba of one can use.
package voss

import (
	"net/http"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (v *Voss) apiListFolders(r *http.Request) (any, error) {
	return v.listFolders(r.Context(), v.folderFromQuery(r))
}

func (v *Voss) apiPlace(r *http.Request) (any, error) {
	return v.placeAt(r.Context(), r.URL.Query().Get("path"), v.folderFromQuery(r))
}

func toolScope(r *http.Request) contracts.SkillScope {
	switch scope := contracts.SkillScope(r.URL.Query().Get("scope")); scope {
	case contracts.ScopeFolder, contracts.ScopePerson:
		return scope
	default:
		return contracts.ScopeAll
	}
}

func (v *Voss) apiListTools(r *http.Request) (any, error) {
	return v.listTools(r.Context(), v.folderOrDefault(v.folderFromQuery(r)), toolScope(r))
}

func (v *Voss) apiListPromptware(r *http.Request) (any, error) {
	return v.promptware.List(v.folderOrDefault(v.folderFromQuery(r)), toolScope(r)), nil
}

func (v *Voss) apiPromptware(r *http.Request) (any, error) {
	slug := r.PathValue("slug")
	detail := v.promptware.Detail(v.folderOrDefault(v.folderFromQuery(r)), slug, toolScope(r))
	if detail == nil {
		return nil, notFound(`tool "%s" not found`, slug)
	}
	return detail, nil
}
