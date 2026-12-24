// Tests the page of Studio: what it starts with, and that it hears of every baba.
package voss

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

type studioPage struct {
	Settings contracts.StudioSettings `json:"settings"`
	Initial  studioStart              `json:"initial"`
}

func loadStudio(t *testing.T, v *Voss, path string) studioPage {
	t.Helper()
	res := doReq(t, http.MethodGet, baseURL(v)+path, "", nil, nil)
	_, rest, _ := strings.Cut(readBodyString(t, res), "window.__STUDIO__ = ")
	raw, _, _ := strings.Cut(rest, ";\n")
	var page studioPage
	if err := json.Unmarshal([]byte(raw), &page); err != nil || res.StatusCode != http.StatusOK {
		t.Fatalf("GET %s = %d, %v", path, res.StatusCode, err)
	}
	return page
}

func TestStudioStartsWithTheSettings(t *testing.T) {
	v, _ := startTestVoss(t, Options{DefaultHomeDir: t.TempDir(), WatchSkills: boolPtr(false)})
	ocean, dark := contracts.ThemeOcean, contracts.AppearanceDark
	if _, err := v.changeSettings(t.Context(), settingsChange{
		StudioSettingsPatch: contracts.StudioSettingsPatch{Theme: &ocean, Mode: &dark},
	}); err != nil {
		t.Fatal(err)
	}
	page := loadStudio(t, v, "/-/settings")
	if page.Settings.Theme != ocean || page.Settings.Mode != dark {
		t.Fatalf("settings = %+v", page.Settings)
	}
	if set := page.Initial.Settings; set == nil || set.Set.Theme == nil || *set.Set.Theme != ocean || set.Set.Side != nil {
		t.Fatalf("expected the theme and not the side as set by the person, got %+v", set)
	}
}

func TestStudioShowsEveryBabaAndTheSkillsOfOneFolder(t *testing.T) {
	dirs := map[string]string{"alpha": t.TempDir(), "beta": t.TempDir()}
	v, info := startTestVoss(t, Options{DefaultHomeDir: dirs["alpha"], WatchSkills: boolPtr(false)})
	opened := map[string]contracts.ApiOpenBabaResponse{}
	for name, dir := range dirs {
		makeSkill(t, dir, name, scopeJS(name))
		baba, err := v.openBaba(t.Context(), contracts.ApiOpenBabaRequest{Skill: name, HomeDir: dir})
		if err != nil {
			t.Fatal(err)
		}
		if want := fmt.Sprintf("http://localhost:%d/%s", info.Port, core.AddressWord(baba.Name)); baba.Name == "" || baba.StudioURL != want {
			t.Fatalf("baba link = %q, want %q", baba.StudioURL, want)
		}
		opened[name] = baba
	}

	beta := opened["beta"]
	for path, folder := range map[string]string{
		"/" + core.AddressWord(beta.Name):                  "beta",
		"/" + beta.BabaID:                                  "beta",
		"/?folder=" + url.QueryEscape(dirs["alpha"]):       "alpha",
		"/-/audit?folder=" + url.QueryEscape(dirs["beta"]): "beta",
		"/":        "",
		"/-/audit": "",
		"/nobody":  "",
	} {
		got := loadStudio(t, v, path).Initial
		if got.HomeDir != dirs[folder] || len(got.Babas) != 2 || len(got.Folders) != 2 {
			t.Errorf("%s starts with %+v", path, got)
		}
		if (folder == "") != (len(got.Skills) == 0) || (folder != "" && got.Skills[0].Name != folder) {
			t.Errorf("%s starts with the skills %+v", path, got.Skills)
		}
	}
	// A folder no baba points at is there while somebody looks at it.
	empty := t.TempDir()
	if got := loadStudio(t, v, "/?folder="+url.QueryEscape(empty)).Initial; got.HomeDir != empty || len(got.Folders) != 3 {
		t.Errorf("the page of an empty folder starts with %+v", got.Folders)
	}

	events := v.studio.add()
	defer v.studio.remove(events)
	v.tellBabaChanged(beta.BabaID)
	if first := <-events; first.Type != contracts.StudioEventBabasChanged {
		t.Fatalf("Studio heard %+v", first)
	}
}
