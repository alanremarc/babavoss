// Tests several homes on one voss.
package voss

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestMultiHomeIsolationAndBabaDelete(t *testing.T) {
	dataDir := t.TempDir()
	homeA := t.TempDir()
	homeB := t.TempDir()

	skillADir := makeSkill(t, homeA, "alpha", map[string]any{
		"schemaVersion": 1,
		"name":          "alpha",
		"version":       "0.1.0",
		"description":   "Alpha skill",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, `window.__baba = { form: "test/1", view: (r) => ({ route: r, title: "A", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => ({}), boot: () => {} };`)
	writeFile(t, filepath.Join(skillADir, "SKILL.md"), []byte("---\nname: alpha\ndescription: Alpha promptware\n---\n# Alpha\n"))

	skillBDir := makeSkill(t, homeB, "beta", map[string]any{
		"schemaVersion": 1,
		"name":          "beta",
		"version":       "0.1.0",
		"description":   "Beta skill",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, `window.__baba = { form: "test/1", view: (r) => ({ route: r, title: "B", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => ({}), boot: () => {} };`)
	writeFile(t, filepath.Join(skillBDir, "SKILL.md"), []byte("---\nname: beta\ndescription: Beta promptware\n---\n# Beta\n"))

	v, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: homeA,
		WatchSkills:    boolPtr(false),
	})

	headers := map[string]string{"Authorization": "Bearer " + info.Token}

	addAResp := doReq(t, http.MethodPost, baseURL(v)+"/__api/homes", "", headers, map[string]any{"path": homeA, "name": "repo-alpha"})
	addA := decodeBodyJSON[contracts.ApiHomeSummary](t, addAResp)
	addBResp := doReq(t, http.MethodPost, baseURL(v)+"/__api/homes", "", headers, map[string]any{"path": homeB, "name": "repo-beta"})
	addB := decodeBodyJSON[contracts.ApiHomeSummary](t, addBResp)

	if addA.SkillCount != 1 || addB.SkillCount != 1 {
		t.Fatalf("expected skillCount=1 for both homes, got A=%d B=%d", addA.SkillCount, addB.SkillCount)
	}

	// /__api/skills?home=<slug> isolates each home's skills.
	skillsA := decodeBodyJSON[contracts.ApiSkillsResponse](t, doReq(t, http.MethodGet, baseURL(v)+"/__api/skills?home="+url.QueryEscape(addA.Slug), "", headers, nil))
	skillsB := decodeBodyJSON[contracts.ApiSkillsResponse](t, doReq(t, http.MethodGet, baseURL(v)+"/__api/skills?home="+url.QueryEscape(addB.Slug), "", headers, nil))
	if len(skillsA.Skills) != 1 || skillsA.Skills[0].Name != "alpha" {
		t.Fatalf("expected only alpha in homeA, got %+v", skillsA.Skills)
	}
	if len(skillsB.Skills) != 1 || skillsB.Skills[0].Name != "beta" {
		t.Fatalf("expected only beta in homeB, got %+v", skillsB.Skills)
	}

	// /__api/promptware?home=<slug>&scope=home lists only what the home itself has.
	promptB := decodeBodyJSON[struct {
		Skills []struct {
			Slug     string `json:"slug"`
			UserHome bool   `json:"userHome"`
		} `json:"skills"`
	}](t, doReq(t, http.MethodGet, baseURL(v)+"/__api/promptware?home="+url.QueryEscape(addB.Slug)+"&scope=home", "", headers, nil))
	if len(promptB.Skills) != 1 || promptB.Skills[0].Slug != "beta" || promptB.Skills[0].UserHome {
		t.Fatalf("unexpected home promptware for B: %+v", promptB.Skills)
	}

	promptHome := decodeBodyJSON[struct {
		Skills []struct {
			Slug     string `json:"slug"`
			UserHome bool   `json:"userHome"`
		} `json:"skills"`
	}](t, doReq(t, http.MethodGet, baseURL(v)+"/__api/promptware?scope=person", "", headers, nil))
	for _, s := range promptHome.Skills {
		if !s.UserHome || s.Slug == "beta" {
			t.Fatalf("unexpected non-home or home skill in the person's scope: %+v", s)
		}
	}

	// /<slug>/skills serves the shell of that home.
	spaResp := doReq(t, http.MethodGet, fmt.Sprintf("%s/%s/skills", baseURL(v), url.PathEscape(addB.Slug)), fmt.Sprintf("localhost:%d", info.Port), nil, nil)
	if spaResp.StatusCode != 200 || !strings.Contains(readBodyString(t, spaResp), "__STUDIO__") {
		t.Fatalf("expected Studio SPA on /%s/skills", addB.Slug)
	}

	// DELETE /__api/homes/<slug> removes home cleanly.
	delProj := doReq(t, http.MethodDelete, baseURL(v)+"/__api/homes/"+url.PathEscape(addB.Slug), "", headers, nil)
	if delProj.StatusCode != 200 {
		t.Fatalf("DELETE home: status=%d", delProj.StatusCode)
	}
	_ = delProj.Body.Close()

	listAfter := decodeBodyJSON[contracts.ApiHomesResponse](t, doReq(t, http.MethodGet, baseURL(v)+"/__api/homes", "", headers, nil))
	for _, p := range listAfter.Homes {
		if p.Slug == addB.Slug {
			t.Fatalf("deleted home %s still listed", addB.Slug)
		}
	}

	// Open + act + close + DELETE /__api/babas/<babaId> removes the baba for good.
	ctx := context.Background()
	opened, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{
		Skill:   "alpha",
		HomeDir: homeA,
	})
	if err != nil || !strings.HasPrefix(opened.BabaID, "alpha-") {
		t.Fatalf("OpenBaba: %+v err=%v", opened, err)
	}
	if _, err := v.actForAgent(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "noop", Gen: 0}); err != nil {
		t.Fatalf("PerformAct: %v", err)
	}
	if _, err := v.closeBaba(ctx, opened.BabaID, ""); err != nil {
		t.Fatalf("CloseBaba: %v", err)
	}
	babasBefore, err := v.listBabas(ctx, true, false)
	if err != nil {
		t.Fatalf("ListBabas: %v", err)
	}
	foundBefore := false
	for _, p := range babasBefore.Babas {
		if p.BabaID == opened.BabaID {
			foundBefore = true
		}
	}
	if !foundBefore {
		t.Fatalf("expected the sleeping saved baba %s in ListBabas(all=true)", opened.BabaID)
	}

	delBaba := doReq(t, http.MethodDelete, baseURL(v)+"/__api/babas/"+opened.BabaID, "", headers, nil)
	if delBaba.StatusCode != 200 {
		t.Fatalf("DELETE /__api/babas/%s: status=%d", opened.BabaID, delBaba.StatusCode)
	}
	_ = delBaba.Body.Close()

	babasAfter, err := v.listBabas(ctx, true, false)
	if err != nil {
		t.Fatalf("ListBabas after delete: %v", err)
	}
	for _, p := range babasAfter.Babas {
		if p.BabaID == opened.BabaID {
			t.Fatalf("deleted baba %s still present in ListBabas", opened.BabaID)
		}
	}
}
