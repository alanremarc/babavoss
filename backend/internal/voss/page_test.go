// Tests what the origin of a baba serves, and that pages leave nothing behind.
package voss

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestStudioOriginsVMSandboxAndLiveReload(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	makeSource := func(versionLabel string) string {
		return fmt.Sprintf(`let state = { count: 0 };
const sandboxReport = {
  pageGlobals: Object.keys(globalThis).filter((key) => /^__baba|^__BABA/.test(key)).sort().join(" "),
  bunType: typeof Bun,
  processType: typeof process,
  globalBunType: typeof globalThis.Bun,
  stdType: typeof std,
  osType: typeof os,
};
window.__baba = {
  form: "test/1",
  view(route) {
    return {
      route,
      title: "Probe %s",
      facts: { count: state.count, version: "%s", sandbox: sandboxReport },
      actions: [{ name: "bump", description: "Increment count" }],
    };
  },
  act(action) {
    if (action !== "bump") return { ok: false, status: 422, reason: "bad action" };
    state.count += 1;
    return { ok: true, summary: "bumped" };
  },
  dump() { return { count: state.count }; },
  boot(found) { const saved = found?.body; if (saved && typeof saved.count === "number") state.count = saved.count; },
};
`, versionLabel, versionLabel)
	}

	skillDir := makeSkill(t, home, "probe", map[string]any{
		"schemaVersion": 1,
		"name":          "probe",
		"version":       "0.1.0",
		"description":   "Sandbox probe skill",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
		"coopCoep":      true,
	}, makeSource("v1"))
	writeFile(t, filepath.Join(skillDir, "dist", "engine.wasm"), []byte{0x00, 0x61, 0x73, 0x6d})

	v, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})
	if info.Port <= 0 {
		t.Fatalf("expected port > 0, got %d", info.Port)
	}

	// Verify voss.json exists while running.
	readInfo, err := stores.NewFileVossStore(stores.ResolveDataDir(v.dataDir)).Running()
	if err != nil || readInfo == nil || readInfo.Port != info.Port || readInfo.Token != info.Token {
		t.Fatalf("voss.json mismatch: got %+v err=%v", readInfo, err)
	}

	// 1. Multi-route Baba Studio SPA served on localhost.
	for _, route := range []string{"/", "/skills", "/audit", "/settings", "/babas/p-test"} {
		resp := doReq(t, http.MethodGet, fmt.Sprintf("%s%s", baseURL(v), route), fmt.Sprintf("localhost:%d", info.Port), nil, nil)
		if resp.StatusCode != 200 {
			t.Fatalf("route %s: expected 200, got %d", route, resp.StatusCode)
		}
		html := readBodyString(t, resp)
		for _, want := range []string{"babavoss", "__STUDIO__", "/__studio/main.js", "/__studio/styles.css"} {
			if !strings.Contains(html, want) {
				t.Fatalf("route %s missing %q", route, want)
			}
		}
	}

	// 1b. Embedded Studio assets under /__studio/.
	jsResp := doReq(t, http.MethodGet, baseURL(v)+"/__studio/main.js", fmt.Sprintf("localhost:%d", info.Port), nil, nil)
	if jsResp.StatusCode != 200 {
		t.Fatalf("main.js: expected 200, got %d", jsResp.StatusCode)
	}
	if !strings.Contains(jsResp.Header.Get("Content-Type"), "text/javascript") {
		t.Fatalf("main.js unexpected content-type: %q", jsResp.Header.Get("Content-Type"))
	}
	if jsBody := readBodyString(t, jsResp); len(jsBody) <= 1000 {
		t.Fatalf("main.js too small: %d bytes", len(jsBody))
	}

	cssResp := doReq(t, http.MethodGet, baseURL(v)+"/__studio/styles.css", fmt.Sprintf("localhost:%d", info.Port), nil, nil)
	if cssResp.StatusCode != 200 {
		t.Fatalf("styles.css: expected 200, got %d", cssResp.StatusCode)
	}
	if !strings.Contains(cssResp.Header.Get("Content-Type"), "text/css") {
		t.Fatalf("styles.css unexpected content-type: %q", cssResp.Header.Get("Content-Type"))
	}
	cssBody := readBodyString(t, cssResp)
	if !strings.Contains(cssBody, "--theme-hue") || !strings.Contains(cssBody, "--background") {
		t.Fatalf("styles.css missing expected OKLCH tokens")
	}

	missingStudio := doReq(t, http.MethodGet, baseURL(v)+"/__studio/missing.js", fmt.Sprintf("localhost:%d", info.Port), nil, nil)
	if missingStudio.StatusCode != 404 {
		t.Fatalf("missing studio asset: expected 404, got %d", missingStudio.StatusCode)
	}
	_ = missingStudio.Body.Close()

	// 1c. Promptware Salience GFM microscope API.
	writeFile(t, filepath.Join(skillDir, "SKILL.md"), []byte(`---
name: probe
description: Sandbox probe promptware.
---

# Probe

> Check sandbox invariants live.

## Sandbox Rules

> Keep every program completely isolated.

- **Attend — zero Bun globals:** the VM exposes no globals of the machine.
- **Mute — implicit access:** everything goes through host calls.
`))
	authHeaders := map[string]string{"Authorization": "Bearer " + info.Token}

	pwListResp := doReq(t, http.MethodGet, baseURL(v)+"/__api/promptware", "", authHeaders, nil)
	if pwListResp.StatusCode != 200 {
		t.Fatalf("promptware list: expected 200, got %d", pwListResp.StatusCode)
	}
	pwList := decodeBodyJSON[struct {
		Skills []struct {
			Slug         string `json:"slug"`
			HasBlueprint bool   `json:"hasBlueprint"`
			Counts       struct {
				Attend int `json:"attend"`
				Mute   int `json:"mute"`
			} `json:"counts"`
		} `json:"skills"`
	}](t, pwListResp)

	foundProbe := false
	for _, s := range pwList.Skills {
		if s.Slug == "probe" {
			foundProbe = true
			if !s.HasBlueprint {
				t.Fatalf("expected probe.hasBlueprint == true")
			}
			if s.Counts.Attend+s.Counts.Mute < 2 {
				t.Fatalf("expected attend+mute >= 2, got %+v", s.Counts)
			}
		}
	}
	if !foundProbe {
		t.Fatalf("probe skill not found in promptware list: %+v", pwList.Skills)
	}

	pwDetailResp := doReq(t, http.MethodGet, baseURL(v)+"/__api/promptware/probe", "", authHeaders, nil)
	if pwDetailResp.StatusCode != 200 {
		t.Fatalf("promptware detail: expected 200, got %d", pwDetailResp.StatusCode)
	}
	pwDetail := decodeBodyJSON[struct {
		Slug     string `json:"slug"`
		Framings []any  `json:"framings"`
		Files    []struct {
			File string `json:"file"`
		} `json:"files"`
	}](t, pwDetailResp)
	if pwDetail.Slug != "probe" || len(pwDetail.Framings) < 1 || len(pwDetail.Files) < 1 || pwDetail.Files[0].File != "SKILL.md" {
		t.Fatalf("unexpected promptware detail: %+v", pwDetail)
	}

	// 3. Skill subdomain asset serving + bootstrap injection + CSP + COOP/COEP + WASM MIME + real 404.
	babaHost := fmt.Sprintf("probe.p-test.localhost:%d", info.Port)
	indexResp := doReq(t, http.MethodGet, baseURL(v)+"/", babaHost, nil, nil)
	if indexResp.StatusCode != 200 {
		t.Fatalf("baba index: expected 200, got %d", indexResp.StatusCode)
	}
	wantCSP := fmt.Sprintf("frame-ancestors http://localhost:%d", info.Port)
	if csp := indexResp.Header.Get("Content-Security-Policy"); !strings.Contains(csp, wantCSP) {
		t.Fatalf("CSP = %q, want substring %q", csp, wantCSP)
	}
	if coop := indexResp.Header.Get("Cross-Origin-Opener-Policy"); coop != "same-origin" {
		t.Fatalf("COOP = %q, want same-origin", coop)
	}
	if coep := indexResp.Header.Get("Cross-Origin-Embedder-Policy"); coep != "require-corp" {
		t.Fatalf("COEP = %q, want require-corp", coep)
	}
	if indexResp.Header.Get("X-Baba-Token") == "" {
		t.Fatalf("missing X-Baba-Token header")
	}
	indexHTML := readBodyString(t, indexResp)
	if !strings.Contains(indexHTML, "__BABA_ID") {
		t.Fatalf("baba HTML missing injected __BABA_ID")
	}
	if strings.Contains(indexHTML, "__STUDIO__") {
		t.Fatalf("baba HTML should not contain Studio bootstrap")
	}

	wasmResp := doReq(t, http.MethodGet, baseURL(v)+"/engine.wasm", babaHost, nil, nil)
	if wasmResp.StatusCode != 200 || wasmResp.Header.Get("Content-Type") != "application/wasm" {
		t.Fatalf("wasm asset: status=%d ct=%q", wasmResp.StatusCode, wasmResp.Header.Get("Content-Type"))
	}
	_ = wasmResp.Body.Close()

	missingAsset := doReq(t, http.MethodGet, baseURL(v)+"/does-not-exist.js", babaHost, nil, nil)
	if missingAsset.StatusCode != 404 {
		t.Fatalf("missing baba asset: expected 404, got %d", missingAsset.StatusCode)
	}
	_ = missingAsset.Body.Close()

	// 4. Unauthenticated /__api/status returns 401; /__api/ping is unauthenticated.
	unauthResp := doReq(t, http.MethodGet, baseURL(v)+"/__api/status", "", nil, nil)
	if unauthResp.StatusCode != 401 {
		t.Fatalf("unauth status: expected 401, got %d", unauthResp.StatusCode)
	}
	_ = unauthResp.Body.Close()

	pingResp := doReq(t, http.MethodGet, baseURL(v)+"/__api/ping", "", nil, nil)
	if pingResp.StatusCode != 200 {
		t.Fatalf("ping: expected 200, got %d", pingResp.StatusCode)
	}
	pingBody := decodeBodyJSON[struct {
		OK      bool   `json:"ok"`
		BootID  string `json:"bootId"`
		Version string `json:"version"`
	}](t, pingResp)
	if !pingBody.OK || pingBody.BootID != v.bootID || pingBody.Version != vossVersion {
		t.Fatalf("unexpected ping payload: %+v", pingBody)
	}

	// 5. Open a baba without a browser: it gets an id of its own and runs in a VM.
	ctx := context.Background()
	opened, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{
		Skill:   "probe",
		HomeDir: home,
	})
	if err != nil {
		t.Fatalf("OpenBaba: %v", err)
	}
	if !strings.HasPrefix(opened.BabaID, "probe-") || opened.Status != contracts.BabaAwake {
		t.Fatalf("unexpected OpenBaba result: %+v", opened)
	}
	if v.status(opened.BabaID) != contracts.BabaAwake {
		t.Fatalf("expected it awake, got %s", v.status(opened.BabaID))
	}

	viewRes, err := v.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: opened.BabaID, Route: "/"})
	if err != nil {
		t.Fatalf("PerformView: %v", err)
	}
	if viewRes.Result.Kind != contracts.ViewReadKindFull || viewRes.Result.View == nil {
		t.Fatalf("expected full view, got %+v", viewRes.Result)
	}
	if viewRes.Result.View.Facts["version"] != "v1" {
		t.Fatalf("expected version=v1, got %v", viewRes.Result.View.Facts["version"])
	}
	sandboxMap, ok := viewRes.Result.View.Facts["sandbox"].(map[string]any)
	if !ok {
		t.Fatalf("expected sandbox map, got %T", viewRes.Result.View.Facts["sandbox"])
	}
	if sandboxMap["pageGlobals"] != "__BABA_ID __BABA_SKILL __baba __babaHost" ||
		sandboxMap["bunType"] != "undefined" ||
		sandboxMap["processType"] != "undefined" ||
		sandboxMap["globalBunType"] != "undefined" ||
		sandboxMap["stdType"] != "undefined" ||
		sandboxMap["osType"] != "undefined" {
		t.Fatalf("unexpected sandbox isolation report: %+v", sandboxMap)
	}

	// 6. Mutate state (gen 0 -> 1), verify 409 conflict & 422 refusal.
	actRes, err := v.actForAgent(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "bump", Gen: 0})
	if err != nil {
		t.Fatalf("PerformAct: %v", err)
	}
	if !actRes.OK || actRes.Gen != 1 || actRes.Status != 200 {
		t.Fatalf("unexpected act result: %+v", actRes)
	}

	conflictRes, err := v.actForAgent(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "bump", Gen: 0})
	if err != nil {
		t.Fatalf("PerformAct conflict: %v", err)
	}
	if conflictRes.OK || conflictRes.Status != 409 || conflictRes.CurrentGen != 1 {
		t.Fatalf("expected 409 conflict, got %+v", conflictRes)
	}

	refusalRes, err := v.actForAgent(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "invalid", Gen: 1})
	if err != nil {
		t.Fatalf("PerformAct refusal: %v", err)
	}
	if refusalRes.OK || refusalRes.Status != 422 || refusalRes.Reason != "bad action" {
		t.Fatalf("expected 422 refusal, got %+v", refusalRes)
	}

	// 7. Edit dist/blueprint.js -> ReloadBaba restarts the VM with fresh code preserving count=1 & gen=1.
	writeFile(t, filepath.Join(skillDir, "dist", "blueprint.js"), []byte(makeSource("v2")))
	reloaded, err := v.reloadBaba(ctx, opened.BabaID, "")
	if err != nil {
		t.Fatalf("ReloadBaba: %v", err)
	}
	if !reloaded.OK || reloaded.Gen != 1 || reloaded.BundleSha256 == "" {
		t.Fatalf("unexpected ReloadBaba result: %+v", reloaded)
	}

	afterReload, err := v.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: opened.BabaID, Route: "/", Full: true})
	if err != nil {
		t.Fatalf("PerformView after reload: %v", err)
	}
	if afterReload.Result.Kind != contracts.ViewReadKindFull || afterReload.Result.View == nil {
		t.Fatalf("expected full view after reload, got %+v", afterReload.Result)
	}
	if afterReload.Result.View.Facts["version"] != "v2" {
		t.Fatalf("expected version=v2 after reload, got %v", afterReload.Result.View.Facts["version"])
	}
	if afterReload.Result.View.Facts["count"] != float64(1) {
		t.Fatalf("expected count=1 preserved after reload, got %v", afterReload.Result.View.Facts["count"])
	}
	if afterReload.Result.Gen != 1 {
		t.Fatalf("expected gen=1 preserved after reload, got %d", afterReload.Result.Gen)
	}
}

// served counts the pages the voss remembers.
func served(v *Voss) int {
	v.pages.mu.Lock()
	defer v.pages.mu.Unlock()
	return len(v.pages.entries)
}

func TestPagesThatAreGoneLeaveNothing(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	gone := func(what string) {
		t.Helper()
		pollUntil(t, 5*time.Second, 5*time.Millisecond, what, func() bool { return served(b.v) == 0 })
	}

	first, second := b.page(id), b.page(id)
	first.act(t, "inc")
	second.act(t, "inc")
	if n := served(b.v); n != 1 {
		t.Fatalf("%d pages are remembered for one baba", n)
	}
	_ = first.conn.CloseNow()
	_ = second.conn.CloseNow()
	gone("closed pages to be forgotten")

	res, _ := b.get(b.info, id, "/") // a page that never connects
	b.close(b.v, id)
	gone("the page of a sleeping baba to be forgotten")
	old := doReq(t, http.MethodGet, fmt.Sprintf("%s/__baba/rpc?token=%s&skill=counter&babaId=%s", baseURL(b.v), res.Header.Get("X-Baba-Token"), id), "", nil, nil)
	if _ = old.Body.Close(); old.StatusCode != http.StatusUnauthorized {
		t.Fatalf("the token of a page that is gone answers %d", old.StatusCode)
	}

	settings := func() { b.get(b.info, "baba-settings", "/?__page=settings&__homeDir="+url.QueryEscape(b.home)) }
	settings()
	settings()
	if n := served(b.v); n != 1 {
		t.Fatalf("%d pages are remembered for the settings of one skill", n)
	}
}
