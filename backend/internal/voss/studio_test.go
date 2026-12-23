// Tests the page of Studio and that it only hears of its own home.
package voss

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/adapters/vm"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func TestServeStudioHydratesTheHomeInTheURL(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	v, _ := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})

	ctx := context.Background()
	added, err := v.addHome(ctx, contracts.ApiAddHomeRequest{Path: home, Name: "shell-ws"})
	if err != nil {
		t.Fatalf("AddHome: %v", err)
	}

	ocean := contracts.ThemeOcean
	dark := contracts.AppearanceDark
	if _, err := v.changeSettings(ctx, added.Path, settingsChange{
		Layer: contracts.LayerLocal,
		StudioSettingsPatch: contracts.StudioSettingsPatch{
			Theme: &ocean,
			Mode:  &dark,
		},
	}); err != nil {
		t.Fatalf("UpdateSettings local: %v", err)
	}

	req, err := http.NewRequest(http.MethodGet, baseURL(v)+"/"+added.Slug+"/settings", nil)
	if err != nil {
		t.Fatalf("NewRequest: %v", err)
	}

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("GET /settings: %v", err)
	}
	body := readBodyString(t, resp)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET /settings status=%d body=%s", resp.StatusCode, body)
	}

	const marker = "window.__STUDIO__ = "
	idx := strings.Index(body, marker)
	if idx < 0 {
		t.Fatalf("missing bootstrap marker in HTML")
	}
	rest := body[idx+len(marker):]
	endIdx := strings.Index(rest, ";\n")
	if endIdx < 0 {
		t.Fatalf("missing bootstrap JSON terminator")
	}

	var parsed struct {
		Settings contracts.StudioSettings `json:"settings"`
		Initial  struct {
			HomeSlug        string                             `json:"homeSlug"`
			Homes           []contracts.ApiHomeSummary         `json:"homes"`
			LayeredSettings *contracts.LayeredSettingsSnapshot `json:"layeredSettings"`
		} `json:"initial"`
	}
	if err := json.Unmarshal([]byte(rest[:endIdx]), &parsed); err != nil {
		t.Fatalf("unmarshal bootstrap JSON: %v", err)
	}
	if parsed.Settings.Theme != contracts.ThemeOcean || parsed.Settings.Mode != contracts.AppearanceDark {
		t.Fatalf("expected ocean/dark effective settings, got theme=%q mode=%q", parsed.Settings.Theme, parsed.Settings.Mode)
	}
	if parsed.Initial.HomeSlug != added.Slug {
		t.Fatalf("expected initial.homeSlug=%q, got %q", added.Slug, parsed.Initial.HomeSlug)
	}
	if len(parsed.Initial.Homes) != 1 {
		t.Fatalf("expected only the shell's own home in the initial state, got %d", len(parsed.Initial.Homes))
	}
	if parsed.Initial.LayeredSettings == nil || parsed.Initial.LayeredSettings.Origins[contracts.SettingKeyTheme] != contracts.OriginLocal {
		t.Fatalf("expected local origin for theme, got %+v", parsed.Initial.LayeredSettings)
	}
}

func TestStudioTabSeesOnlyItsHome(t *testing.T) {
	dataDir, homeA, homeB := t.TempDir(), t.TempDir(), t.TempDir()
	for dir, name := range map[string]string{homeA: "alpha", homeB: "beta"} {
		makeSkill(t, dir, name, scopeJS(name))
	}
	v, info := startTestVoss(t, Options{
		DataDir: dataDir, Port: intPtr(0), DefaultHomeDir: homeA,
		WatchSkills: boolPtr(false), VMRunner: vm.NewQuickJS(),
	})
	ctx := context.Background()
	a, err := v.addHome(ctx, contracts.ApiAddHomeRequest{Path: homeA, Name: "shop"})
	if err != nil {
		t.Fatal(err)
	}
	b, err := v.addHome(ctx, contracts.ApiAddHomeRequest{Path: homeB, Name: "money"})
	if err != nil {
		t.Fatal(err)
	}
	babaA, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "alpha", HomeDir: homeA})
	if err != nil {
		t.Fatal(err)
	}
	babaB, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "beta", HomeDir: homeB})
	if err != nil {
		t.Fatal(err)
	}
	if want := fmt.Sprintf("http://localhost:%d/%s/%s", info.Port, a.Slug, core.AddressWord(babaA.Name)); babaA.Name == "" || babaA.StudioURL != want {
		t.Fatalf("baba link = %q, want %q", babaA.StudioURL, want)
	}

	type initialState struct {
		HomeSlug    string                     `json:"homeSlug"`
		UnknownHome string                     `json:"unknownHome"`
		Homes       []contracts.ApiHomeSummary `json:"homes"`
		Babas       []contracts.ApiBabaSummary `json:"babas"`
	}
	load := func(path string) initialState {
		t.Helper()
		body := readBodyString(t, doReq(t, http.MethodGet, baseURL(v)+path, "", nil, nil))
		_, rest, _ := strings.Cut(body, "window.__STUDIO__ = ")
		raw, _, _ := strings.Cut(rest, ";\n")
		var parsed struct {
			Initial initialState `json:"initial"`
		}
		if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
			t.Fatalf("bootstrap of %s: %v", path, err)
		}
		return parsed.Initial
	}

	if byName := load("/" + b.Slug + "/" + core.AddressWord(babaB.Name)); byName.HomeSlug != b.Slug || len(byName.Babas) != 1 || byName.Babas[0].StudioURL != babaB.StudioURL {
		t.Fatalf("a link by name does not lead into its home: %+v", byName)
	}
	tab := load("/" + b.Slug + "/babas/" + babaB.BabaID)
	if tab.HomeSlug != b.Slug || len(tab.Homes) != 1 || len(tab.Babas) != 1 || tab.Babas[0].BabaID != babaB.BabaID {
		t.Fatalf("the tab of a home shows more than its home: %+v", tab)
	}
	// The voss's own page shows every home, and the babas awake in each.
	if voss := load("/"); voss.HomeSlug != "" || voss.UnknownHome != "" || len(voss.Homes) != 2 || len(voss.Babas) != 2 {
		t.Fatalf("unexpected page of the voss: %+v", voss)
	}
	for _, path := range []string{"/typo", "/babas/" + babaA.BabaID} {
		if got := load(path); got.HomeSlug != "" || got.UnknownHome != strings.Split(path, "/")[1] {
			t.Fatalf("%s fell back to a home: %+v", path, got)
		}
	}

	headers := map[string]string{"Authorization": "Bearer " + info.Token}
	listed := decodeBodyJSON[contracts.ApiBabasResponse](t, doReq(t, http.MethodGet, baseURL(v)+"/__api/babas?all=1&peek=1&home="+a.Slug, "", headers, nil))
	if len(listed.Babas) != 1 || listed.Babas[0].BabaID != babaA.BabaID {
		t.Fatalf("baba list of shop: %+v", listed.Babas)
	}
	missing := doReq(t, http.MethodGet, baseURL(v)+"/__api/babas?home=typo", "", headers, nil)
	_ = missing.Body.Close()
	if missing.StatusCode != http.StatusNotFound {
		t.Fatalf("unknown home: status=%d, want 404", missing.StatusCode)
	}

	inA, everywhere := v.studio.add(homeA), v.studio.add("")
	defer v.studio.remove(inA)
	defer v.studio.remove(everywhere)
	v.tell(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaB.BabaID})
	v.tell(contracts.StudioEventSkillsChanged, map[string]any{"skill": "alpha"})
	if first := <-inA; first.Type != contracts.StudioEventSkillsChanged {
		t.Fatalf("shop heard about money: %+v", first)
	}
	if first := <-everywhere; first.Type != contracts.StudioEventBabasChanged {
		t.Fatalf("the page of the voss missed an event: %+v", first)
	}
}
