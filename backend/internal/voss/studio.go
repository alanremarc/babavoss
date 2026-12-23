// Baba Studio: the voss serves its page, filled with what the address asks for, and tells apart who asks for what.
package voss

import (
	"cmp"
	"fmt"
	"net/http"
	"slices"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
	"github.com/alanremarc/babavoss/backend/internal/salience"
	"github.com/alanremarc/babavoss/backend/internal/voss/studioembed"
)

const studioFiles = "/__studio/"

// handler is everything the voss serves: the API, the connections of screens, Studio, and the origins of babas.
func (v *Voss) handler() http.Handler {
	api := v.api()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := core.ParseHostHeader(r.Host)
		switch {
		case strings.HasPrefix(r.URL.Path, apiPath):
			api.ServeHTTP(w, r)
		case r.URL.Path == "/__baba/rpc":
			v.serveConnection(w, r, host)
		case host.Kind == core.HostRouteBaba:
			v.serveOrigin(w, r, host.Skill, host.BabaID)
		case host.Kind != core.HostRouteStudio:
			http.Error(w, fmt.Sprintf("Invalid Host header: %s", host.Host), http.StatusBadRequest)
		case strings.HasPrefix(r.URL.Path, avatarPath):
			v.serveAvatar(w, r)
		case strings.HasPrefix(r.URL.Path, studioFiles):
			serveStudioFile(w, strings.TrimPrefix(r.URL.Path, studioFiles))
		default:
			v.serveStudio(w, r)
		}
	})
}

func serveStudioFile(w http.ResponseWriter, name string) {
	data, contentType, cacheControl, ok := studioembed.ServeAsset(name)
	if !ok {
		http.Error(w, fmt.Sprintf("Studio asset not found: %s", name), http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", cacheControl)
	_, _ = w.Write(data)
}

// studioStart is what a page of Studio starts with: one home when HomeSlug is set, the voss's own sheet otherwise.
type studioStart struct {
	HomeSlug        string                             `json:"homeSlug,omitempty"`
	UnknownHome     string                             `json:"unknownHome,omitempty"`
	Homes           []contracts.ApiHomeSummary         `json:"homes"`
	Skills          []contracts.ApiSkillSummary        `json:"skills"`
	Babas           []contracts.ApiBabaSummary         `json:"babas"`
	Calls           []contracts.HeldCall               `json:"calls"`
	Status          *contracts.ApiStatusResponse       `json:"status,omitempty"`
	LayeredSettings *contracts.LayeredSettingsSnapshot `json:"layeredSettings,omitempty"`
	Promptware      *salience.SkillsView               `json:"promptware,omitempty"`
}

// serveStudio serves Studio's page. The first part of the path alone decides which home it shows.
func (v *Voss) serveStudio(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	slug, _, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/"), "/")
	homes, _ := v.listHomes(ctx, "")

	start := studioStart{Calls: v.held.all()}
	homeDir := ""
	if i := slices.IndexFunc(homes.Homes, func(home contracts.ApiHomeSummary) bool { return home.Slug == slug }); i >= 0 {
		homeDir = v.abs(homes.Homes[i].Path)
		start.HomeSlug = slug
		start.Homes = homes.Homes[i : i+1]
		babas, _ := v.listBabas(ctx, true, false)
		start.Babas = v.babasIn(babas.Babas, homeDir)
		skills, _ := v.listSkills(ctx, homeDir, contracts.ScopeHome)
		start.Skills = skills.Skills
		if status, err := v.statusNow(ctx); err == nil {
			start.Status = &status
		}
		promptware := v.promptware.List(homeDir, contracts.ScopeHome)
		start.Promptware = &promptware
	} else {
		start.UnknownHome = slug
		start.Homes = homes.Homes
		start.Skills = []contracts.ApiSkillSummary{}
		start.Babas = []contracts.ApiBabaSummary{}
		if awake, err := v.listBabas(ctx, false, false); err == nil {
			start.Babas = awake.Babas
		}
	}

	settings := contracts.DefaultStudioSettings
	if layered, err := v.layeredSettings(ctx, homeDir); err == nil {
		settings = layered.Effective
		start.LayeredSettings = &layered
	}
	html := studioembed.RenderStudioHTML(studioembed.RenderOptions{
		Port:        v.port(),
		Token:       v.token,
		BootID:      v.bootID,
		VossName:    v.name(),
		VossAddress: v.address(),
		Version:     vossVersion,
		Settings:    settings,
		Initial:     start,
	})
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write([]byte(html))
}

// name is what the person calls this voss: the machine's name.
func (v *Voss) name() string {
	return cmp.Or(v.machine.Name(), "This computer")
}

// address is this voss as the address of a baba writes it.
func (v *Voss) address() string {
	return cmp.Or(core.AddressWord(v.name()), "voss")
}
