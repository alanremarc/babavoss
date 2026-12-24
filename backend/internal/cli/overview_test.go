// Tests for `baba` alone, and for what `baba open` does with a browser.
package cli

import (
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestOverviewWithoutAVoss(t *testing.T) {
	env := &testVossEnv{dataDir: t.TempDir(), folder: "/work/shop"}
	code, out, errOut := env.runCLI()
	if code != 0 || errOut != "" || !strings.Contains(out, "No voss runs") || !strings.Contains(out, "`baba voss start`") || !strings.Contains(out, "/work/shop") {
		t.Fatalf("code=%d err=%q\n%s", code, errOut, out)
	}
	code, out, _ = env.runCLI("--json")
	var seen map[string]any
	if err := json.Unmarshal([]byte(out), &seen); err != nil || code != 0 || seen["voss"] != nil || seen["folder"] != "/work/shop" || len(seen["babas"].([]any)) != 0 {
		t.Fatalf("code=%d %v\n%s", code, err, out)
	}
	if left, _ := filepath.Glob(filepath.Join(env.dataDir, "*")); len(left) != 0 {
		t.Fatalf("it wrote %v", left)
	}
}

// overviewVoss answers what `baba` alone asks, and `baba open`.
func overviewVoss(t *testing.T, babas *[]contracts.ApiBabaSummary, tools *[]contracts.ApiToolSummary) *testVossEnv {
	var env *testVossEnv
	env = setupMockVoss(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.Method + " " + r.URL.Path {
		case "GET /__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true})
		case "GET /__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.VossRunModeTemporary, false))
		case "GET /__api/tools":
			writeJSONResp(w, http.StatusOK, contracts.ApiToolsResponse{Tools: *tools})
		case "GET /__api/babas":
			if r.URL.Query().Get("folder") != env.folder || r.URL.Query().Get("all") != "1" {
				t.Errorf("asked for %s", r.URL.RawQuery)
			}
			writeJSONResp(w, http.StatusOK, contracts.ApiBabasResponse{Notices: []contracts.BabaNotice{}, Babas: *babas})
		case "GET /__api/place":
			path := r.URL.Query().Get("path")
			writeJSONResp(w, http.StatusOK, contracts.ApiPlaceResponse{Kind: contracts.PlaceFolder, Path: path, Name: filepath.Base(path)})
		case "POST /__api/babas/bolu/open":
			writeJSONResp(w, http.StatusOK, contracts.ApiOpenBabaResponse{BabaID: "notes-1", Tool: "notes", Name: "Bolu", Status: contracts.BabaAwake, StudioURL: "http://localhost:7777/bolu"})
		default:
			writeJSONResp(w, http.StatusNotFound, map[string]any{"error": map[string]any{"message": "Baba not found"}})
		}
	})
	return env
}

func TestOverview(t *testing.T) {
	var babas []contracts.ApiBabaSummary
	var tools []contracts.ApiToolSummary
	env := overviewVoss(t, &babas, &tools)
	code, out, errOut := env.runCLI()
	if code != 0 || errOut != "" || !strings.Contains(out, "No baba runs.") || !strings.Contains(out, "No tool can start a baba in this folder.") {
		t.Fatalf("with nothing there: code=%d err=%q\n%s", code, errOut, out)
	}

	babas = []contracts.ApiBabaSummary{
		{BabaID: "notes-1", Name: "Q3 numbers", Address: "rocinante/q3-numbers", Tool: "notes", Title: "Plan", Status: contracts.BabaShown, Folder: env.folder},
		{BabaID: "notes-2", Name: "Bolu", Address: "rocinante/bolu", Tool: "notes", Status: contracts.BabaAsleep, Open: true, Waits: "There is no firmware at /x.", Folder: env.folder},
		{BabaID: "notes-3", Name: "Kiri", Address: "rocinante/kiri", Tool: "notes", Status: contracts.BabaAsleep, Folder: env.folder},
		{BabaID: "notes-4", Name: "Oru", Address: "rocinante/oru", Tool: "notes", Status: contracts.BabaAwake, Folder: "/elsewhere"},
		{BabaID: "notes-5", Name: "Zed", Address: "rocinante/zed", Tool: "notes", Status: contracts.BabaAsleep, Folder: "/elsewhere"},
	}
	tools = []contracts.ApiToolSummary{{Name: "notes", Description: "Keeps notes"}, {Name: "torn", Path: "/x/torn.js", Broken: "no form"}}
	code, out, _ = env.runCLI()
	want := "You are at the voss rocinante, in the folder " + env.folder + ".\n"
	if code != 0 || !strings.HasPrefix(out, want) || !strings.Contains(out, `
  q3-numbers  notes  [shown]  "Plan"
  Bolu  notes  [asleep]
      Waits. There is no firmware at /x.
  Oru  notes  [awake]  in /elsewhere
Asleep in this folder: 1. `) || !strings.Contains(out, "\n  notes — Keeps notes\nBroken: 1. ") || strings.Contains(out, "Zed") {
		t.Fatalf("code=%d\n%s", code, out)
	}
	for _, line := range howToAct {
		if !strings.Contains(out, "  "+line.Run+" ") {
			t.Errorf("it does not say how to %s", line.Does)
		}
	}

	_, out, _ = env.runCLI("--json")
	var seen overviewJSON
	if err := json.Unmarshal([]byte(out), &seen); err != nil || seen.Voss == nil || seen.Voss.Address != "rocinante" || len(seen.Babas) != 3 || seen.Asleep != 1 || len(seen.Tools) != 2 || len(seen.Commands) != len(howToAct) {
		t.Fatalf("%v\n%s", err, out)
	}
}

func TestOpenShowsABrowser(t *testing.T) {
	env := overviewVoss(t, nil, nil)
	shown := ""
	browser := Deps{OpenBrowser: func(url string) error { shown = url; return nil }}
	if code, out, errOut := env.runCLIWith(browser, "open"); code != 0 || !strings.HasSuffix(shown, "/?folder="+env.folder) || !strings.Contains(out, shown) || strings.Contains(out, "no browser") {
		t.Fatalf("open: code=%d err=%q showed %q\n%s", code, errOut, shown, out)
	}
	if code, out, errOut := env.runCLIWith(browser, "open", "bolu", "--json"); code != 0 || shown != "http://localhost:7777/bolu" || !strings.Contains(out, `"opened": true`) || !strings.Contains(out, `"babaId": "notes-1"`) {
		t.Fatalf("open bolu: code=%d err=%q showed %q\n%s", code, errOut, shown, out)
	}

	none := Deps{OpenBrowser: func(string) error { return errors.New("this session has no display") }}
	if code, out, _ := env.runCLIWith(none, "open", "bolu"); code != 0 || !strings.Contains(out, "http://localhost:7777/bolu") || !strings.Contains(out, "no browser opened (this session has no display)") {
		t.Fatalf("without a browser: code=%d\n%s", code, out)
	}
	shown = ""
	if code, _, errOut := env.runCLIWith(browser, "open", "nobody"); code == 0 || shown != "" || !strings.Contains(errOut, "not found") {
		t.Fatalf("nobody: code=%d err=%q showed %q", code, errOut, shown)
	}
}
