// Integration tests for the voss: Studio, the pages of babas, the VM, live reload, WebSockets, settings, health, and homes that stay apart.
package voss

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/adapters/vm"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func intPtr(v int) *int    { return &v }
func boolPtr(v bool) *bool { return &v }

func writeFile(t *testing.T, path string, data []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", filepath.Dir(path), err)
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

func makeSkill(t *testing.T, homeDir, name string, manifest map[string]any, programJS string) string {
	t.Helper()
	skillDir := filepath.Join(homeDir, "skills", name)
	distDir := filepath.Join(skillDir, "dist")
	if err := os.MkdirAll(distDir, 0o755); err != nil {
		t.Fatalf("mkdir dist: %v", err)
	}
	rawManifest, err := json.Marshal(manifest)
	if err != nil {
		t.Fatalf("marshal manifest: %v", err)
	}
	writeFile(t, filepath.Join(skillDir, "blueprint.json"), rawManifest)
	writeFile(t, filepath.Join(skillDir, "blueprint.ts"), []byte(programJS))
	writeFile(t, filepath.Join(distDir, "blueprint.js"), []byte(programJS))
	writeFile(t, filepath.Join(distDir, "index.html"), []byte(fmt.Sprintf(`<!doctype html>
<html>
<head><meta charset="utf-8" /><title>%s</title></head>
<body><div id="app"></div></body>
</html>
`, name)))
	return skillDir
}

func startTestVoss(t *testing.T, opts Options) (*Voss, contracts.VossInfo) {
	t.Helper()
	if opts.DataDir == "" {
		opts.DataDir = t.TempDir()
	}
	if opts.Port == nil {
		opts.Port = intPtr(0)
	}
	if opts.VMRunner == nil {
		opts.VMRunner = vm.NewQuickJS()
	}
	d := New(opts)
	info, err := d.Start(context.Background())
	if err != nil {
		t.Fatalf("voss.Start: %v", err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = d.Stop(ctx)
	})
	return d, info
}

func doReq(t *testing.T, method, rawURL string, host string, headers map[string]string, body any) *http.Response {
	t.Helper()
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal request body: %v", err)
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, rawURL, reader)
	if err != nil {
		t.Fatalf("new request %s %s: %v", method, rawURL, err)
	}
	if host != "" {
		req.Host = host
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	client := &http.Client{
		Timeout: 10 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("http %s %s: %v", method, rawURL, err)
	}
	return resp
}

func readBodyString(t *testing.T, resp *http.Response) string {
	t.Helper()
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	return string(data)
}

func decodeBodyJSON[T any](t *testing.T, resp *http.Response) T {
	t.Helper()
	raw := readBodyString(t, resp)
	var out T
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		t.Fatalf("decode JSON (status=%d): %v\nbody=%s", resp.StatusCode, err, raw)
	}
	return out
}

func pollUntil(t *testing.T, timeout time.Duration, interval time.Duration, desc string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(interval)
	}
	t.Fatalf("timed out after %s waiting for: %s", timeout, desc)
}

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
  load(saved) { if (saved && typeof saved.count === "number") state.count = saved.count; },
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

	d, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})
	if info.Port <= 0 {
		t.Fatalf("expected port > 0, got %d", info.Port)
	}

	// Verify voss.json exists while running.
	readInfo, err := stores.ReadVossInfo(d.Paths())
	if err != nil || readInfo == nil || readInfo.Port != info.Port || readInfo.Token != info.Token {
		t.Fatalf("voss.json mismatch: got %+v err=%v", readInfo, err)
	}

	// 1. Multi-route Baba Studio SPA served on localhost.
	for _, route := range []string{"/", "/skills", "/audit", "/settings", "/babas/p-test"} {
		resp := doReq(t, http.MethodGet, fmt.Sprintf("%s%s", d.BaseURL(), route), fmt.Sprintf("localhost:%d", info.Port), nil, nil)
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
	jsResp := doReq(t, http.MethodGet, d.BaseURL()+"/__studio/main.js", fmt.Sprintf("localhost:%d", info.Port), nil, nil)
	if jsResp.StatusCode != 200 {
		t.Fatalf("main.js: expected 200, got %d", jsResp.StatusCode)
	}
	if !strings.Contains(jsResp.Header.Get("Content-Type"), "text/javascript") {
		t.Fatalf("main.js unexpected content-type: %q", jsResp.Header.Get("Content-Type"))
	}
	if jsBody := readBodyString(t, jsResp); len(jsBody) <= 1000 {
		t.Fatalf("main.js too small: %d bytes", len(jsBody))
	}

	cssResp := doReq(t, http.MethodGet, d.BaseURL()+"/__studio/styles.css", fmt.Sprintf("localhost:%d", info.Port), nil, nil)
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

	missingStudio := doReq(t, http.MethodGet, d.BaseURL()+"/__studio/missing.js", fmt.Sprintf("localhost:%d", info.Port), nil, nil)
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

	pwListResp := doReq(t, http.MethodGet, d.BaseURL()+"/__api/promptware", "", authHeaders, nil)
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

	pwDetailResp := doReq(t, http.MethodGet, d.BaseURL()+"/__api/promptware/probe", "", authHeaders, nil)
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
	indexResp := doReq(t, http.MethodGet, d.BaseURL()+"/", babaHost, nil, nil)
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

	wasmResp := doReq(t, http.MethodGet, d.BaseURL()+"/engine.wasm", babaHost, nil, nil)
	if wasmResp.StatusCode != 200 || wasmResp.Header.Get("Content-Type") != "application/wasm" {
		t.Fatalf("wasm asset: status=%d ct=%q", wasmResp.StatusCode, wasmResp.Header.Get("Content-Type"))
	}
	_ = wasmResp.Body.Close()

	missingAsset := doReq(t, http.MethodGet, d.BaseURL()+"/does-not-exist.js", babaHost, nil, nil)
	if missingAsset.StatusCode != 404 {
		t.Fatalf("missing baba asset: expected 404, got %d", missingAsset.StatusCode)
	}
	_ = missingAsset.Body.Close()

	// 4. Unauthenticated /__api/status returns 401; /__api/ping is unauthenticated.
	unauthResp := doReq(t, http.MethodGet, d.BaseURL()+"/__api/status", "", nil, nil)
	if unauthResp.StatusCode != 401 {
		t.Fatalf("unauth status: expected 401, got %d", unauthResp.StatusCode)
	}
	_ = unauthResp.Body.Close()

	pingResp := doReq(t, http.MethodGet, d.BaseURL()+"/__api/ping", "", nil, nil)
	if pingResp.StatusCode != 200 {
		t.Fatalf("ping: expected 200, got %d", pingResp.StatusCode)
	}
	pingBody := decodeBodyJSON[struct {
		OK      bool   `json:"ok"`
		BootID  string `json:"bootId"`
		Version string `json:"version"`
	}](t, pingResp)
	if !pingBody.OK || pingBody.BootID != d.BootID() || pingBody.Version != VossVersion {
		t.Fatalf("unexpected ping payload: %+v", pingBody)
	}

	// 5. Open a baba without a browser: it gets an id of its own and runs in a VM.
	ctx := context.Background()
	opened, err := d.OpenBaba(ctx, contracts.ApiOpenBabaRequest{
		Skill:   "probe",
		HomeDir: home,
	})
	if err != nil {
		t.Fatalf("OpenBaba: %v", err)
	}
	if !strings.HasPrefix(opened.BabaID, "probe-") || opened.Status != contracts.BabaAwake {
		t.Fatalf("unexpected OpenBaba result: %+v", opened)
	}
	if d.BabaStatus(opened.BabaID) != contracts.BabaAwake {
		t.Fatalf("expected it awake, got %s", d.BabaStatus(opened.BabaID))
	}

	viewRes, err := d.PerformView(ctx, contracts.ApiViewRequest{BabaID: opened.BabaID, Route: "/"})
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
	actRes, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "bump", Gen: 0})
	if err != nil {
		t.Fatalf("PerformAct: %v", err)
	}
	if !actRes.OK || actRes.Gen != 1 || actRes.Status != 200 {
		t.Fatalf("unexpected act result: %+v", actRes)
	}

	conflictRes, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "bump", Gen: 0})
	if err != nil {
		t.Fatalf("PerformAct conflict: %v", err)
	}
	if conflictRes.OK || conflictRes.Status != 409 || conflictRes.CurrentGen != 1 {
		t.Fatalf("expected 409 conflict, got %+v", conflictRes)
	}

	refusalRes, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "invalid", Gen: 1})
	if err != nil {
		t.Fatalf("PerformAct refusal: %v", err)
	}
	if refusalRes.OK || refusalRes.Status != 422 || refusalRes.Reason != "bad action" {
		t.Fatalf("expected 422 refusal, got %+v", refusalRes)
	}

	// 7. Edit dist/blueprint.js -> ReloadBaba restarts the VM with fresh code preserving count=1 & gen=1.
	writeFile(t, filepath.Join(skillDir, "dist", "blueprint.js"), []byte(makeSource("v2")))
	reloaded, err := d.ReloadBaba(ctx, opened.BabaID, contracts.ApiHomeRequest{})
	if err != nil {
		t.Fatalf("ReloadBaba: %v", err)
	}
	if !reloaded.OK || reloaded.Gen != 1 || reloaded.BundleSha256 == "" {
		t.Fatalf("unexpected ReloadBaba result: %+v", reloaded)
	}

	afterReload, err := d.PerformView(ctx, contracts.ApiViewRequest{BabaID: opened.BabaID, Route: "/", Full: true})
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

func TestSkillWatcherAutoReloadAndPromptwareSSE(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	makeSrc := func(tag string) string {
		return fmt.Sprintf(`let n = 0;
window.__baba = {
  view: (route) => ({ route, title: "Live %s", facts: { tag: "%s", n }, actions: [{ name: "inc", description: "Inc" }] }),
  act: (h) => { if (h !== "inc") return { ok: false, status: 422, reason: "no" }; n += 1; return { ok: true }; },
  dump: () => ({ n }),
  load: (s) => { if (s && typeof s.n === "number") n = s.n; },
};
`, tag, tag)
	}

	skillDir := makeSkill(t, home, "live", map[string]any{
		"schemaVersion": 1,
		"name":          "live",
		"version":       "0.1.0",
		"description":   "Live reload skill",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, makeSrc("rev1"))
	writeFile(t, filepath.Join(skillDir, "SKILL.md"), []byte("---\nname: live\ndescription: Live v1\n---\n# Live\n"))

	d, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(true),
	})

	ctx := context.Background()
	opened, err := d.OpenBaba(ctx, contracts.ApiOpenBabaRequest{
		Skill:   "live",
		HomeDir: home,
	})
	if err != nil {
		t.Fatalf("OpenBaba: %v", err)
	}
	if opened.Status != contracts.BabaAwake {
		t.Fatalf("expected it awake, got %s", opened.Status)
	}

	acted, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "inc", Gen: 0})
	if err != nil || !acted.OK {
		t.Fatalf("PerformAct failed: %+v err=%v", acted, err)
	}

	// Subscribe to SSE /__api/events using ?token= query param to observe baba_reloaded and skills_changed.
	sseCtx, sseCancel := context.WithCancel(context.Background())
	defer sseCancel()

	sseReq, err := http.NewRequestWithContext(
		sseCtx,
		http.MethodGet,
		fmt.Sprintf("%s/__api/events?token=%s", d.BaseURL(), url.QueryEscape(info.Token)),
		nil,
	)
	if err != nil {
		t.Fatalf("sse request: %v", err)
	}
	sseResp, err := http.DefaultClient.Do(sseReq)
	if err != nil {
		t.Fatalf("sse connect: %v", err)
	}
	defer sseResp.Body.Close()
	if sseResp.StatusCode != 200 {
		t.Fatalf("sse status = %d", sseResp.StatusCode)
	}

	var sseMu sync.Mutex
	var sseEvents []contracts.StudioEvent
	go func() {
		scanner := bufio.NewScanner(sseResp.Body)
		for scanner.Scan() {
			line := scanner.Text()
			if strings.HasPrefix(line, "data: ") {
				var ev contracts.StudioEvent
				if json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &ev) == nil {
					sseMu.Lock()
					sseEvents = append(sseEvents, ev)
					sseMu.Unlock()
				}
			}
		}
	}()

	// Modify dist/blueprint.js on disk -> SkillWatcher should auto-reload preserving n=1 and emit baba_reloaded.
	writeFile(t, filepath.Join(skillDir, "dist", "blueprint.js"), []byte(makeSrc("rev2")))

	var preservedN float64 = -1
	pollUntil(t, 6*time.Second, 50*time.Millisecond, "rev2 loaded with n=1", func() bool {
		res, viewErr := d.PerformView(ctx, contracts.ApiViewRequest{BabaID: opened.BabaID, Route: "/", Full: true})
		if viewErr != nil || res.Result.View == nil {
			return false
		}
		if res.Result.View.Facts["tag"] == "rev2" {
			if nVal, ok := res.Result.View.Facts["n"].(float64); ok {
				preservedN = nVal
			}
			return true
		}
		return false
	})
	if preservedN != 1 {
		t.Fatalf("expected preserved n=1 after watcher reload, got %v", preservedN)
	}

	pollUntil(t, 3*time.Second, 25*time.Millisecond, "baba_reloaded SSE event", func() bool {
		sseMu.Lock()
		defer sseMu.Unlock()
		for _, ev := range sseEvents {
			if ev.Type == contracts.StudioEventBabaReloaded {
				return true
			}
		}
		return false
	})

	// Modify SKILL.md -> SkillWatcher should emit skills_changed SSE.
	writeFile(t, filepath.Join(skillDir, "SKILL.md"), []byte("---\nname: live\ndescription: Live v2\n---\n# Live Updated\n"))
	pollUntil(t, 3*time.Second, 25*time.Millisecond, "skills_changed SSE event", func() bool {
		sseMu.Lock()
		defer sseMu.Unlock()
		for _, ev := range sseEvents {
			if ev.Type == contracts.StudioEventSkillsChanged {
				return true
			}
		}
		return false
	})
}

func TestSettingsPersistenceHTMLInjectionAndWSAppearancePush(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	makeSkill(t, home, "themed", map[string]any{
		"schemaVersion": 1,
		"name":          "themed",
		"version":       "0.1.0",
		"description":   "Themed skill",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, `window.__baba = { view: (r) => ({ route: r, title: "Themed", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} };`)

	d, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})

	// Fetch baba HTML to obtain launch token and verify applyAppearance shim.
	babaResp := doReq(t, http.MethodGet, d.BaseURL()+"/", fmt.Sprintf("themed.p-th1.localhost:%d", info.Port), nil, nil)
	if babaResp.StatusCode != 200 {
		t.Fatalf("baba html: expected 200, got %d", babaResp.StatusCode)
	}
	launchToken := babaResp.Header.Get("X-Baba-Token")
	if launchToken == "" {
		t.Fatalf("missing X-Baba-Token")
	}
	html := readBodyString(t, babaResp)
	if !strings.Contains(html, "applyAppearance") {
		t.Fatalf("expected applyAppearance in injected bootstrap")
	}

	// Connect a screen.
	wsCtx, wsCancel := context.WithCancel(context.Background())
	defer wsCancel()
	wsURL := fmt.Sprintf("ws://127.0.0.1:%d/__baba/rpc?token=%s&skill=themed&babaId=p-th1", info.Port, url.QueryEscape(launchToken))
	conn, _, err := websocket.Dial(wsCtx, wsURL, nil)
	if err != nil {
		t.Fatalf("ws dial: %v", err)
	}
	defer conn.Close(websocket.StatusNormalClosure, "test done")

	type wsMsg struct {
		Type     string                    `json:"type"`
		Settings *contracts.StudioSettings `json:"settings,omitempty"`
	}
	var msgMu sync.Mutex
	var received []wsMsg

	go func() {
		for {
			_, raw, readErr := conn.Read(wsCtx)
			if readErr != nil {
				return
			}
			var m wsMsg
			if json.Unmarshal(raw, &m) == nil {
				msgMu.Lock()
				received = append(received, m)
				msgMu.Unlock()
			}
		}
	}()

	pollUntil(t, 10*time.Second, 15*time.Millisecond, "the tab to be a screen", func() bool {
		msgMu.Lock()
		defer msgMu.Unlock()
		for _, m := range received {
			if m.Type == "screen" {
				return true
			}
		}
		return false
	})

	authHeaders := map[string]string{"Authorization": "Bearer " + info.Token}

	// PATCH /__api/settings -> persists and broadcasts appearance_push.
	patchResp := doReq(t, http.MethodPatch, d.BaseURL()+"/__api/settings", "", authHeaders, map[string]any{
		"mode":  "dark",
		"theme": "ocean",
		"hue":   235,
		"tint":  22,
		"vivid": 72,
		"side":  "right",
	})
	if patchResp.StatusCode != 200 {
		t.Fatalf("PATCH /__api/settings: status=%d body=%s", patchResp.StatusCode, readBodyString(t, patchResp))
	}
	_ = patchResp.Body.Close()

	var oceanPush *contracts.StudioSettings
	pollUntil(t, 3*time.Second, 15*time.Millisecond, "appearance_push ocean", func() bool {
		msgMu.Lock()
		defer msgMu.Unlock()
		for _, m := range received {
			if m.Type == "appearance_push" && m.Settings != nil && m.Settings.Theme == contracts.ThemeOcean {
				cp := *m.Settings
				oceanPush = &cp
				return true
			}
		}
		return false
	})
	if oceanPush.Mode != contracts.AppearanceDark || oceanPush.Hue != 235 {
		t.Fatalf("unexpected appearance_push settings: %+v", oceanPush)
	}

	// Subsequent HTML serve injects updated theme before first paint.
	nextResp := doReq(t, http.MethodGet, d.BaseURL()+"/", fmt.Sprintf("themed.p-th2.localhost:%d", info.Port), nil, nil)
	nextHTML := readBodyString(t, nextResp)
	if !strings.Contains(nextHTML, `"theme":"ocean"`) || !strings.Contains(nextHTML, `"side":"right"`) {
		t.Fatalf("next HTML missing persisted theme settings")
	}

	// POST /__api/settings/preview pushes live appearance_push without writing settings.json.
	previewResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/settings/preview", "", authHeaders, map[string]any{
		"theme": "dynamic",
		"hue":   145,
		"vivid": 80,
	})
	if previewResp.StatusCode != 200 {
		t.Fatalf("POST /__api/settings/preview: status=%d", previewResp.StatusCode)
	}
	_ = previewResp.Body.Close()

	pollUntil(t, 2*time.Second, 15*time.Millisecond, "appearance_push preview hue=145", func() bool {
		msgMu.Lock()
		defer msgMu.Unlock()
		for _, m := range received {
			if m.Type == "appearance_push" && m.Settings != nil && m.Settings.Hue == 145 {
				return true
			}
		}
		return false
	})

	persisted, err := d.GetSettings(context.Background(), "")
	if err != nil {
		t.Fatalf("GetSettings: %v", err)
	}
	if persisted.Theme != contracts.ThemeOcean || persisted.Hue != 235 {
		t.Fatalf("preview mutated persisted settings: %+v", persisted)
	}
}

type fakeServiceManager struct {
	mu        sync.Mutex
	installed bool
}

func (f *fakeServiceManager) statusLocked() contracts.ServiceStatus {
	return contracts.ServiceStatus{
		Supported:      true,
		Platform:       "linux",
		Manager:        contracts.ServiceManagerSystemd,
		Installed:      f.installed,
		Active:         f.installed,
		UnitFile:       "/tmp/babavoss.service",
		InstallCommand: "baba service install",
		RemoveCommand:  "baba service remove",
	}
}

func (f *fakeServiceManager) Inspect(_ context.Context) (contracts.ServiceStatus, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.statusLocked(), nil
}

func (f *fakeServiceManager) Install(_ context.Context) (contracts.ServiceInstallResult, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.installed = true
	return contracts.ServiceInstallResult{
		UnitFile: "/tmp/babavoss.service",
		Service:  f.statusLocked(),
	}, nil
}

func (f *fakeServiceManager) Remove(_ context.Context) (contracts.ServiceRemoveResult, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.installed = false
	return contracts.ServiceRemoveResult{
		UnitFile: "/tmp/babavoss.service",
		Service:  f.statusLocked(),
	}, nil
}

func (f *fakeServiceManager) Restart(_ context.Context) error {
	return nil
}

func TestHealthServiceConsentAndRestart(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()
	svc := &fakeServiceManager{}
	var restarted atomic.Bool

	d, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
		RunMode:        contracts.VossRunModeTemporary,
		ServiceManager: svc,
		OnRestart: func() {
			restarted.Store(true)
		},
	})

	auth := map[string]string{"Authorization": "Bearer " + info.Token}
	statusResp := doReq(t, http.MethodGet, d.BaseURL()+"/__api/status", "", auth, nil)
	if statusResp.StatusCode != 200 {
		t.Fatalf("/__api/status: status=%d", statusResp.StatusCode)
	}
	status := decodeBodyJSON[contracts.ApiStatusResponse](t, statusResp)
	if status.Mode != contracts.VossRunModeTemporary ||
		status.Service.Installed ||
		status.Service.Manager != contracts.ServiceManagerSystemd ||
		status.VM != "qjs" ||
		status.Health.Status != "healthy" ||
		status.Health.RSSBytes <= 0 ||
		status.Health.HeapUsedBytes <= 0 {
		t.Fatalf("unexpected /__api/status: %+v", status)
	}

	// Without consent header -> 403.
	deniedInstall := doReq(t, http.MethodPost, d.BaseURL()+"/__api/service/install", "", auth, nil)
	if deniedInstall.StatusCode != 403 {
		t.Fatalf("install without consent: expected 403, got %d", deniedInstall.StatusCode)
	}
	_ = deniedInstall.Body.Close()

	deniedPick := doReq(t, http.MethodPost, d.BaseURL()+"/__api/fs/pick", "", auth, nil)
	if deniedPick.StatusCode != 403 {
		t.Fatalf("fs/pick without consent: expected 403, got %d", deniedPick.StatusCode)
	}
	_ = deniedPick.Body.Close()

	// With consent header -> installs and removes cleanly.
	consentHeaders := map[string]string{
		"Authorization":  "Bearer " + info.Token,
		"X-Baba-Consent": "user-confirmed",
	}
	okInstall := doReq(t, http.MethodPost, d.BaseURL()+"/__api/service/install", "", consentHeaders, nil)
	if okInstall.StatusCode != 200 {
		t.Fatalf("install with consent: status=%d body=%s", okInstall.StatusCode, readBodyString(t, okInstall))
	}
	_ = okInstall.Body.Close()
	if !svc.installed {
		t.Fatalf("expected fake service manager to be installed")
	}

	okRemove := doReq(t, http.MethodPost, d.BaseURL()+"/__api/service/remove", "", consentHeaders, nil)
	if okRemove.StatusCode != 200 {
		t.Fatalf("remove with consent: status=%d", okRemove.StatusCode)
	}
	_ = okRemove.Body.Close()
	if svc.installed {
		t.Fatalf("expected fake service manager to be removed")
	}

	// POST /__api/restart triggers OnRestart callback.
	restartResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/restart", "", auth, nil)
	if restartResp.StatusCode != 200 {
		t.Fatalf("restart: status=%d", restartResp.StatusCode)
	}
	_ = restartResp.Body.Close()

	pollUntil(t, 2*time.Second, 15*time.Millisecond, "OnRestart invoked", func() bool {
		return restarted.Load()
	})
}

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
	}, `window.__baba = { view: (r) => ({ route: r, title: "A", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} };`)
	writeFile(t, filepath.Join(skillADir, "SKILL.md"), []byte("---\nname: alpha\ndescription: Alpha promptware\n---\n# Alpha\n"))

	skillBDir := makeSkill(t, homeB, "beta", map[string]any{
		"schemaVersion": 1,
		"name":          "beta",
		"version":       "0.1.0",
		"description":   "Beta skill",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, `window.__baba = { view: (r) => ({ route: r, title: "B", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} };`)
	writeFile(t, filepath.Join(skillBDir, "SKILL.md"), []byte("---\nname: beta\ndescription: Beta promptware\n---\n# Beta\n"))

	d, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: homeA,
		WatchSkills:    boolPtr(false),
	})

	headers := map[string]string{"Authorization": "Bearer " + info.Token}

	addAResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/homes", "", headers, map[string]any{"path": homeA, "name": "repo-alpha"})
	addA := decodeBodyJSON[contracts.ApiHomeSummary](t, addAResp)
	addBResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/homes", "", headers, map[string]any{"path": homeB, "name": "repo-beta"})
	addB := decodeBodyJSON[contracts.ApiHomeSummary](t, addBResp)

	if addA.SkillCount != 1 || addB.SkillCount != 1 {
		t.Fatalf("expected skillCount=1 for both homes, got A=%d B=%d", addA.SkillCount, addB.SkillCount)
	}

	// /__api/skills?home=<slug> isolates each home's skills.
	skillsA := decodeBodyJSON[contracts.ApiSkillsResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/skills?home="+url.QueryEscape(addA.Slug), "", headers, nil))
	skillsB := decodeBodyJSON[contracts.ApiSkillsResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/skills?home="+url.QueryEscape(addB.Slug), "", headers, nil))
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
	}](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/promptware?home="+url.QueryEscape(addB.Slug)+"&scope=home", "", headers, nil))
	if len(promptB.Skills) != 1 || promptB.Skills[0].Slug != "beta" || promptB.Skills[0].UserHome {
		t.Fatalf("unexpected home promptware for B: %+v", promptB.Skills)
	}

	promptHome := decodeBodyJSON[struct {
		Skills []struct {
			Slug     string `json:"slug"`
			UserHome bool   `json:"userHome"`
		} `json:"skills"`
	}](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/promptware?scope=person", "", headers, nil))
	for _, s := range promptHome.Skills {
		if !s.UserHome || s.Slug == "beta" {
			t.Fatalf("unexpected non-home or home skill in the person's scope: %+v", s)
		}
	}

	// /<slug>/skills serves the shell of that home.
	spaResp := doReq(t, http.MethodGet, fmt.Sprintf("%s/%s/skills", d.BaseURL(), url.PathEscape(addB.Slug)), fmt.Sprintf("localhost:%d", info.Port), nil, nil)
	if spaResp.StatusCode != 200 || !strings.Contains(readBodyString(t, spaResp), "__STUDIO__") {
		t.Fatalf("expected Studio SPA on /%s/skills", addB.Slug)
	}

	// DELETE /__api/homes/<slug> removes home cleanly.
	delProj := doReq(t, http.MethodDelete, d.BaseURL()+"/__api/homes/"+url.PathEscape(addB.Slug), "", headers, nil)
	if delProj.StatusCode != 200 {
		t.Fatalf("DELETE home: status=%d", delProj.StatusCode)
	}
	_ = delProj.Body.Close()

	listAfter := decodeBodyJSON[contracts.ApiHomesResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/homes", "", headers, nil))
	for _, p := range listAfter.Homes {
		if p.Slug == addB.Slug {
			t.Fatalf("deleted home %s still listed", addB.Slug)
		}
	}

	// Open + act + close + DELETE /__api/babas/<babaId> removes the baba for good.
	ctx := context.Background()
	opened, err := d.OpenBaba(ctx, contracts.ApiOpenBabaRequest{
		Skill:   "alpha",
		HomeDir: homeA,
	})
	if err != nil || !strings.HasPrefix(opened.BabaID, "alpha-") {
		t.Fatalf("OpenBaba: %+v err=%v", opened, err)
	}
	if _, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "noop", Gen: 0}); err != nil {
		t.Fatalf("PerformAct: %v", err)
	}
	if _, err := d.CloseBaba(ctx, opened.BabaID, contracts.ApiHomeRequest{}); err != nil {
		t.Fatalf("CloseBaba: %v", err)
	}
	babasBefore, err := d.ListBabas(ctx, true, false)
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

	delBaba := doReq(t, http.MethodDelete, d.BaseURL()+"/__api/babas/"+opened.BabaID, "", headers, nil)
	if delBaba.StatusCode != 200 {
		t.Fatalf("DELETE /__api/babas/%s: status=%d", opened.BabaID, delBaba.StatusCode)
	}
	_ = delBaba.Body.Close()

	babasAfter, err := d.ListBabas(ctx, true, false)
	if err != nil {
		t.Fatalf("ListBabas after delete: %v", err)
	}
	for _, p := range babasAfter.Babas {
		if p.BabaID == opened.BabaID {
			t.Fatalf("deleted baba %s still present in ListBabas", opened.BabaID)
		}
	}
}

func TestPingBootIDRotationAndStopCleanup(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	d1 := New(Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
		VMRunner:       vm.NewQuickJS(),
	})
	info1, err := d1.Start(context.Background())
	if err != nil {
		t.Fatalf("d1.Start: %v", err)
	}
	ping1 := decodeBodyJSON[struct {
		OK     bool   `json:"ok"`
		BootID string `json:"bootId"`
	}](t, doReq(t, http.MethodGet, d1.BaseURL()+"/__api/ping", "", nil, nil))
	if !ping1.OK || ping1.BootID == "" {
		t.Fatalf("unexpected ping1: %+v", ping1)
	}

	if err := d1.Stop(context.Background()); err != nil {
		t.Fatalf("d1.Stop: %v", err)
	}

	// voss.json must be removed after Stop.
	if gone, err := stores.ReadVossInfo(d1.Paths()); err != nil || gone != nil {
		t.Fatalf("expected voss.json removed after Stop, got %+v err=%v", gone, err)
	}

	// Second voss boot generates a distinct bootId.
	d2, info2 := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})
	ping2 := decodeBodyJSON[struct {
		OK     bool   `json:"ok"`
		BootID string `json:"bootId"`
	}](t, doReq(t, http.MethodGet, d2.BaseURL()+"/__api/ping", "", nil, nil))
	if !ping2.OK || ping2.BootID == "" || ping2.BootID == ping1.BootID {
		t.Fatalf("expected distinct bootId on restart: boot1=%q boot2=%q (ports %d, %d)", ping1.BootID, ping2.BootID, info1.Port, info2.Port)
	}
}

func TestControlPlaneHTTPBatchAuditAndTraversal(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	makeSkill(t, home, "vault", map[string]any{
		"schemaVersion": 1,
		"name":          "vault",
		"version":       "0.1.0",
		"description":   "Vault skill with fs.read",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
		"paths":         map[string]any{"read": []string{"$BABA_HOME/**"}},
	}, `let items = [];
window.__baba = {
  view: (route) => ({ route, title: "Vault", facts: { count: items.length }, actions: [{ name: "add", description: "Add item" }] }),
  act: (h, p) => {
    if (h !== "add") return { ok: false, status: 422, reason: "unknown action" };
    items.push(p || "x");
    return { ok: true, summary: "added" };
  },
  dump: () => ({ items }),
  load: (s) => { if (s && Array.isArray(s.items)) items = s.items.slice(); },
};`)

	d, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})
	auth := map[string]string{"Authorization": "Bearer " + info.Token}

	// Path traversal on *.localhost must never leak blueprint.json outside dist/.
	travResp := doReq(t, http.MethodGet, d.BaseURL()+"/%2e%2e/blueprint.json", fmt.Sprintf("vault.p-sec.localhost:%d", info.Port), nil, nil)
	if travResp.StatusCode != 403 && travResp.StatusCode != 404 {
		t.Fatalf("path traversal: expected 403/404, got %d body=%s", travResp.StatusCode, readBodyString(t, travResp))
	}
	_ = travResp.Body.Close()

	// Over HTTP: open -> batch -> act with an old gen (409).
	openResp := decodeBodyJSON[contracts.ApiOpenBabaResponse](t, doReq(t, http.MethodPost, d.BaseURL()+"/__api/babas", "", auth, map[string]any{
		"skill":   "vault",
		"homeDir": home,
	}))
	if !strings.HasPrefix(openResp.BabaID, "vault-") || openResp.Status != contracts.BabaAwake {
		t.Fatalf("unexpected answer to open: %+v", openResp)
	}

	batchResp := decodeBodyJSON[contracts.ApiBatchResponse](t, doReq(t, http.MethodPost, d.BaseURL()+"/__api/batch", "", auth, map[string]any{
		"steps": []map[string]any{
			{"kind": "view", "babaId": openResp.BabaID, "route": "/"},
			{"kind": "act", "babaId": openResp.BabaID, "action": "add", "payload": "one"},
			{"kind": "act", "babaId": openResp.BabaID, "action": "add", "payload": "two"},
		},
	}))
	if !batchResp.OK || len(batchResp.Results) != 3 || batchResp.Results[2].Gen == nil || *batchResp.Results[2].Gen != 2 {
		t.Fatalf("unexpected /__api/batch: %+v", batchResp)
	}

	conflictHTTP := doReq(t, http.MethodPost, d.BaseURL()+"/__api/act", "", auth, map[string]any{
		"babaId": openResp.BabaID,
		"action": "add",
		"gen":    0,
	})
	if conflictHTTP.StatusCode != 409 {
		t.Fatalf("expected HTTP 409 on stale gen, got %d", conflictHTTP.StatusCode)
	}
	_ = conflictHTTP.Body.Close()

	// Audit + diagnose + audit settings.
	auditResp := decodeBodyJSON[contracts.ApiAuditResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/audit?babaId="+openResp.BabaID, "", auth, nil))
	if len(auditResp.Events) == 0 || auditResp.Report.TotalEvents != len(auditResp.Events) {
		t.Fatalf("unexpected /__api/audit: %+v", auditResp)
	}
	diagResp := decodeBodyJSON[contracts.ApiDiagnoseResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/diagnose?babaId="+openResp.BabaID, "", auth, nil))
	if diagResp.BabaID != openResp.BabaID || diagResp.Report.TotalEvents != len(auditResp.Events) {
		t.Fatalf("unexpected /__api/diagnose: %+v", diagResp)
	}

	auditPatch := decodeBodyJSON[contracts.LayeredAuditSettings](t, doReq(t, http.MethodPatch, d.BaseURL()+"/__api/audit/settings", "", auth, map[string]any{
		"enabled": false,
	}))
	if auditPatch.Effective.Enabled {
		t.Fatalf("expected audit enabled=false after PATCH")
	}

	// fs/browse + fs/discover.
	browseResp := doReq(t, http.MethodGet, d.BaseURL()+"/__api/fs/browse?path="+url.QueryEscape(home), "", auth, nil)
	if browseResp.StatusCode != 200 {
		t.Fatalf("fs/browse: status=%d", browseResp.StatusCode)
	}
	_ = browseResp.Body.Close()

	// POST /__api/shutdown gracefully stops voss.
	shutResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/shutdown", "", auth, nil)
	if shutResp.StatusCode != 200 {
		t.Fatalf("shutdown: status=%d", shutResp.StatusCode)
	}
	_ = readBodyString(t, shutResp)

	select {
	case <-d.Done():
	case <-time.After(5 * time.Second):
		t.Fatalf("voss did not stop after POST /__api/shutdown")
	}
}

type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func TestUnbuiltSkillAndClosingAStuckVM(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()
	var logs syncBuffer

	// Unbuilt .ts skill without dist/
	tsSkillDir := filepath.Join(home, "skills", "unbuilt")
	if err := os.MkdirAll(tsSkillDir, 0o755); err != nil {
		t.Fatalf("mkdir unbuilt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(tsSkillDir, "blueprint.json"), []byte(`{
		"schemaVersion": 1,
		"name": "unbuilt",
		"version": "0.1.0",
		"description": "Unbuilt TS skill",
		"entry": "./blueprint.ts",
		"dist": "./dist"
	}`), 0o600); err != nil {
		t.Fatalf("write blueprint.json: %v", err)
	}
	if err := os.WriteFile(filepath.Join(tsSkillDir, "blueprint.ts"), []byte("const x: number = 1\n"), 0o600); err != nil {
		t.Fatalf("write blueprint.ts: %v", err)
	}

	// A program that never returns
	loopDist := filepath.Join(home, "skills", "loopy", "dist")
	if err := os.MkdirAll(loopDist, 0o755); err != nil {
		t.Fatalf("mkdir loopy dist: %v", err)
	}
	if err := os.WriteFile(filepath.Join(home, "skills", "loopy", "blueprint.json"), []byte(`{
		"schemaVersion": 1,
		"name": "loopy",
		"version": "0.1.0",
		"description": "Loop skill",
		"entry": "./blueprint.ts",
		"dist": "./dist"
	}`), 0o600); err != nil {
		t.Fatalf("write loopy blueprint.json: %v", err)
	}
	if err := os.WriteFile(filepath.Join(loopDist, "blueprint.js"), []byte(`
window.__baba = {
  view() { return { title: "Loopy", facts: {}, actions: [{ name: "spin", description: "spin" }] }; },
  act(h) { if (h === "spin") { while (true) {} } return { ok: true }; },
  dump() { return {}; },
  load() {}
};
`), 0o600); err != nil {
		t.Fatalf("write loopy blueprint.js: %v", err)
	}

	d, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
		VMRunner:       vm.NewQuickJS(vm.WithExecTimeout(8 * time.Second)),
		LogWriter:      &logs,
	})
	auth := map[string]string{"Authorization": "Bearer " + info.Token}

	// 1. Browser GET / on unbuilt skill returns 503 explaining dist/ needs building.
	babaResp := doReq(t, http.MethodGet, d.BaseURL()+"/", fmt.Sprintf("unbuilt.p-u1.localhost:%d", info.Port), nil, nil)
	babaBody := readBodyString(t, babaResp)
	if babaResp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 on unbuilt skill browser GET /, got %d body=%s", babaResp.StatusCode, babaBody)
	}
	if !strings.Contains(babaBody, "has not built dist/ yet") {
		t.Fatalf("expected helpful build message on 503, got %q", babaBody)
	}

	// 2. Opening an unbuilt skill returns clear error and logs to LogWriter.
	openBadResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/babas", "", auth, map[string]any{
		"skill":  "unbuilt",
		"babaId": "p-u2",
	})
	openBadBody := readBodyString(t, openBadResp)
	if openBadResp.StatusCode != http.StatusInternalServerError || !strings.Contains(openBadBody, "has not built dist/blueprint.js yet") {
		t.Fatalf("expected 500 with dist/blueprint.js message, got %d body=%s", openBadResp.StatusCode, openBadBody)
	}
	if !strings.Contains(logs.String(), "[voss]") || !strings.Contains(logs.String(), "has not built dist/blueprint.js yet") {
		t.Fatalf("expected structured voss error log in LogWriter, got:\n%s", logs.String())
	}

	// 3. CloseBaba unblocks and tears down a wedged infinite-loop VM cleanly without deadlocking.
	openLoopResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/babas", "", auth, map[string]any{
		"skill": "loopy",
	})
	if openLoopResp.StatusCode != http.StatusOK {
		t.Fatalf("open loopy: status=%d body=%s", openLoopResp.StatusCode, readBodyString(t, openLoopResp))
	}
	openLoop := decodeBodyJSON[contracts.ApiOpenBabaResponse](t, openLoopResp)

	actDone := make(chan int, 1)
	go func() {
		resp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/act", "", auth, map[string]any{
			"babaId": openLoop.BabaID,
			"action": "spin",
			"gen":    0,
		})
		_ = resp.Body.Close()
		actDone <- resp.StatusCode
	}()

	pollUntil(t, 5*time.Second, 5*time.Millisecond, "the action to run", func() bool {
		return d.getSlot(openLoop.BabaID).hasOps()
	})

	closeStart := time.Now()
	closeResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/babas/"+openLoop.BabaID+"/close", "", auth, nil)
	closeBody := readBodyString(t, closeResp)
	if closeResp.StatusCode != http.StatusOK {
		t.Fatalf("close wedged baba: status=%d body=%s", closeResp.StatusCode, closeBody)
	}
	if elapsed := time.Since(closeStart); elapsed > 4*time.Second {
		t.Fatalf("CloseBaba took too long on wedged VM: %s", elapsed)
	}

	select {
	case actStatus := <-actDone:
		if actStatus != http.StatusInternalServerError {
			t.Fatalf("expected wedged /__api/act to unblock with 500, got %d", actStatus)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("in-flight /__api/act did not unblock after CloseBaba")
	}
}

func TestServeStudioHydratesTheHomeInTheURL(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	d, _ := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})

	ctx := context.Background()
	added, err := d.AddHome(ctx, contracts.ApiAddHomeRequest{Path: home, Name: "shell-ws"})
	if err != nil {
		t.Fatalf("AddHome: %v", err)
	}

	ocean := contracts.ThemeOcean
	dark := contracts.AppearanceDark
	if _, err := d.UpdateSettings(ctx, SettingsUpdateRequest{
		Layer: contracts.LayerLocal,
		Home:  added.Slug,
		StudioSettingsPatch: contracts.StudioSettingsPatch{
			Theme: &ocean,
			Mode:  &dark,
		},
	}); err != nil {
		t.Fatalf("UpdateSettings local: %v", err)
	}

	req, err := http.NewRequest(http.MethodGet, d.BaseURL()+"/"+added.Slug+"/settings", nil)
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
		makeSkill(t, dir, name, map[string]any{
			"schemaVersion": 1, "name": name, "version": "0.1.0", "description": name,
			"entry": "./blueprint.ts", "dist": "./dist",
		}, scopeProgramJS)
	}
	d, info := startTestVoss(t, Options{
		DataDir: dataDir, Port: intPtr(0), DefaultHomeDir: homeA,
		WatchSkills: boolPtr(false), VMRunner: vm.NewQuickJS(),
	})
	ctx := context.Background()
	a, err := d.AddHome(ctx, contracts.ApiAddHomeRequest{Path: homeA, Name: "shop"})
	if err != nil {
		t.Fatal(err)
	}
	b, err := d.AddHome(ctx, contracts.ApiAddHomeRequest{Path: homeB, Name: "money"})
	if err != nil {
		t.Fatal(err)
	}
	babaA, err := d.OpenBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "alpha", HomeDir: homeA})
	if err != nil {
		t.Fatal(err)
	}
	babaB, err := d.OpenBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "beta", HomeDir: homeB})
	if err != nil {
		t.Fatal(err)
	}
	if want := fmt.Sprintf("http://localhost:%d/%s/babas/%s", info.Port, a.Slug, babaA.BabaID); babaA.StudioURL != want {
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
		body := readBodyString(t, doReq(t, http.MethodGet, d.BaseURL()+path, "", nil, nil))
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
	listed := decodeBodyJSON[contracts.ApiBabasResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/babas?all=1&peek=1&home="+a.Slug, "", headers, nil))
	if len(listed.Babas) != 1 || listed.Babas[0].BabaID != babaA.BabaID {
		t.Fatalf("baba list of shop: %+v", listed.Babas)
	}
	missing := doReq(t, http.MethodGet, d.BaseURL()+"/__api/babas?home=typo", "", headers, nil)
	_ = missing.Body.Close()
	if missing.StatusCode != http.StatusNotFound {
		t.Fatalf("unknown home: status=%d, want 404", missing.StatusCode)
	}

	inA, everywhere := d.addSSEListener(absCleanPath(homeA)), d.addSSEListener("")
	defer d.removeSSEListener(inA)
	defer d.removeSSEListener(everywhere)
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": babaB.BabaID})
	d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": "alpha"})
	if first := <-inA; first.Type != contracts.StudioEventSkillsChanged {
		t.Fatalf("shop heard about money: %+v", first)
	}
	if first := <-everywhere; first.Type != contracts.StudioEventBabasChanged {
		t.Fatalf("the page of the voss missed an event: %+v", first)
	}
}

const scopeProgramJS = `
let n = 0
window.__baba = {
  view: () => ({ route: "/", title: "Scope", facts: { n }, actions: [{ name: "peek", description: "quiet" }] }),
  act: (name) => { n += 1; return { ok: true, quiet: name === "peek" } },
  dump: () => ({ n }),
  load: (s) => { n = s && s.n || 0 }
}`

func TestStopSavesQuietState(t *testing.T) {
	dataDir, home := t.TempDir(), t.TempDir()
	makeSkill(t, home, "alpha", map[string]any{
		"schemaVersion": 1, "name": "alpha", "version": "0.1.0", "description": "alpha",
		"entry": "./blueprint.ts", "dist": "./dist",
	}, scopeProgramJS)
	d, _ := startTestVoss(t, Options{
		DataDir: dataDir, Port: intPtr(0), DefaultHomeDir: home,
		WatchSkills: boolPtr(false), VMRunner: vm.NewQuickJS(),
	})
	ctx := context.Background()
	opened, err := d.OpenBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "alpha", HomeDir: home})
	if err != nil {
		t.Fatal(err)
	}
	for gen, action := range []string{"add", "peek"} {
		if _, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: action, Gen: gen}); err != nil {
			t.Fatal(err)
		}
	}
	if err := d.Stop(ctx); err != nil {
		t.Fatal(err)
	}
	saved, err := d.saves.Load(ctx, opened.BabaID)
	if err != nil || saved == nil || saved.Gen != 1 || fmt.Sprint(saved.State) != "map[n:2]" {
		t.Fatalf("quiet state was not saved: %+v err=%v", saved, err)
	}
}

func TestMultiInstanceBabasResetAndUndo(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	makeSkill(t, home, "tally", map[string]any{
		"schemaVersion": 1,
		"name":          "tally",
		"version":       "0.1.0",
		"description":   "Multi-instance tally test",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, `let n = 0;
window.__baba = {
  view: (route) => ({ route, title: "Tally " + n, facts: { n }, actions: [{ name: "inc", description: "Increment" }] }),
  act: (h) => {
    if (h !== "inc") return { ok: false, status: 422, reason: "bad" };
    n += 1;
    return { ok: true };
  },
  dump: () => ({ n }),
  load: (s) => { if (s && typeof s.n === "number") n = s.n; },
};`)

	d, _ := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})

	ctx := context.Background()

	// Open twice without explicit ID -> makes two babas
	open1, err := d.OpenBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: home})
	if err != nil || !strings.HasPrefix(open1.BabaID, "tally-") || open1.Resumed {
		t.Fatalf("open1 = (%+v, %v), want fresh tally-* babaId", open1, err)
	}
	open2, err := d.OpenBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: home})
	if err != nil || !strings.HasPrefix(open2.BabaID, "tally-") || open2.BabaID == open1.BabaID || open2.Resumed {
		t.Fatalf("open2 = (%+v, %v), want second distinct tally-* babaId", open2, err)
	}

	// Explicit BabaID returns to that baba
	resumed, err := d.OpenBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", BabaID: open1.BabaID, HomeDir: home})
	if err != nil || resumed.BabaID != open1.BabaID || !resumed.Resumed {
		t.Fatalf("expected resumed open1, got (%+v, %v)", resumed, err)
	}

	// Bare skill name is refused with the babas it could mean
	if _, err := d.PerformView(ctx, contracts.ApiViewRequest{BabaID: "tally", Route: "/", HomeDir: home}); err == nil || !strings.Contains(err.Error(), "skill name") || !strings.Contains(err.Error(), open1.BabaID) || !strings.Contains(err.Error(), open2.BabaID) {
		t.Fatalf("expected bare skill rejection listing both babas, got %v", err)
	}

	// Change the first baba; the second stays at n=0
	v1, err := d.PerformView(ctx, contracts.ApiViewRequest{BabaID: open1.BabaID, Route: "/", HomeDir: home})
	if err != nil || v1.BabaID != open1.BabaID || v1.Result.View.Facts["n"] != float64(0) {
		t.Fatalf("first view failed: (%+v, %v)", v1, err)
	}
	batchRes := d.PerformBatch(ctx, contracts.ApiBatchRequest{
		HomeDir: home,
		Steps: []contracts.ApiBatchStep{
			{Kind: "act", BabaID: open1.BabaID, Action: "inc"},
			{Kind: "act", BabaID: open1.BabaID, Action: "inc"},
		},
	})
	if !batchRes.OK || len(batchRes.Results) != 2 || *batchRes.Results[1].Gen != 2 {
		t.Fatalf("first batch failed: %+v", batchRes)
	}

	// Take the first baba to n=3, gen=3 then reset -> keeps n=3, advances gen=4, resets n=0; the second stays untouched
	if _, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: open1.BabaID, Action: "inc", Gen: 2, HomeDir: home}); err != nil {
		t.Fatalf("PerformAct inc to 3: %v", err)
	}
	resetRes, err := d.ResetBaba(ctx, open1.BabaID, contracts.ApiHomeRequest{HomeDir: home})
	if err != nil || !resetRes.OK || resetRes.Gen != 4 || !resetRes.CanUndo {
		t.Fatalf("ResetBaba failed: (%+v, %v)", resetRes, err)
	}

	// Stale gen=3 after reset must yield 409 Conflict
	staleAfterReset, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: open1.BabaID, Action: "inc", Gen: 3, HomeDir: home})
	if err != nil || staleAfterReset.Status != 409 || staleAfterReset.CurrentGen != 4 {
		t.Fatalf("expected 409 with currentGen=4 after reset, got (%+v, %v)", staleAfterReset, err)
	}

	vClean, err := d.PerformView(ctx, contracts.ApiViewRequest{BabaID: open1.BabaID, Route: "/", Full: true, HomeDir: home})
	if err != nil || vClean.Result.View.Facts["n"] != float64(0) {
		t.Fatalf("expected n=0 after reset, got (%+v, %v)", vClean, err)
	}
	second, err := d.PerformView(ctx, contracts.ApiViewRequest{BabaID: open2.BabaID, Route: "/", Full: true, HomeDir: home})
	if err != nil || second.Result.View.Facts["n"] != float64(0) || second.Result.Gen != 0 {
		t.Fatalf("expected the second baba untouched at gen=0,n=0, got (%+v, %v)", second, err)
	}

	value := func(gen int, n float64, when string) {
		t.Helper()
		v, err := d.PerformView(ctx, contracts.ApiViewRequest{BabaID: open1.BabaID, Route: "/", Full: true, HomeDir: home})
		if err != nil || v.Result.View.Facts["n"] != n || v.Result.Gen != gen {
			t.Fatalf("%s: want n=%v at gen %d, got (%+v, %v)", when, n, gen, v.Result, err)
		}
	}
	reset := func() contracts.ApiResetBabaResponse {
		t.Helper()
		res, err := d.ResetBaba(ctx, open1.BabaID, contracts.ApiHomeRequest{HomeDir: home})
		if err != nil {
			t.Fatalf("ResetBaba: %v", err)
		}
		return res
	}
	undo := func() contracts.ApiUndoResetResponse {
		t.Helper()
		res, err := d.UndoReset(ctx, open1.BabaID, contracts.ApiHomeRequest{HomeDir: home})
		if err != nil {
			t.Fatalf("UndoReset: %v", err)
		}
		return res
	}

	// More resets with nothing done in between must not lose what the first one kept
	reset()
	if again := reset(); again.Gen != 6 || !again.CanUndo {
		t.Fatalf("third reset = %+v, want gen 6 and an undo", again)
	}
	if res := undo(); res.CanUndo {
		t.Fatalf("undo = %+v, want nothing left to undo", res)
	}
	value(8, 3, "after undo")
	if _, err := d.UndoReset(ctx, open1.BabaID, contracts.ApiHomeRequest{HomeDir: home}); err == nil || !strings.Contains(err.Error(), "no reset to undo") {
		t.Fatalf("expected an undo with nothing kept to be refused, got %v", err)
	}

	// Work done after a reset takes the place of what the undo brings back
	afterReset := reset()
	if _, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: open1.BabaID, Action: "inc", Gen: afterReset.Gen, HomeDir: home}); err != nil {
		t.Fatalf("PerformAct after reset: %v", err)
	}
	back := undo()
	if !back.CanUndo {
		t.Fatalf("undo = %+v, want the newer work kept", back)
	}
	value(back.Gen, 3, "after undo over newer work")
	newer := undo()
	value(newer.Gen, 1, "after undoing the undo")

	// A reset right after an undo keeps the work it clears, and deleting the baba clears what was kept
	reset()
	last := undo()
	value(last.Gen, 1, "after reset and undo of undone work")
	reset()
	undo()

	reset()
	if _, err := d.DeleteBaba(ctx, open1.BabaID); err != nil {
		t.Fatalf("DeleteBaba: %v", err)
	}
	if kept, err := d.saves.LoadReset(ctx, open1.BabaID); err != nil || kept != nil {
		t.Fatalf("expected no kept state after delete, got (%+v, %v)", kept, err)
	}
}

// The gen a reset moved to must outlive the voss, or an agent could act on a state it has not seen.
func TestUndoResetAfterVossRestart(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()
	makeSkill(t, home, "tally", map[string]any{
		"schemaVersion": 1, "name": "tally", "version": "0.1.0", "description": "t", "entry": "./blueprint.ts", "dist": "./dist",
	}, `let n = 0;
window.__baba = {
  view: (route) => ({ route, title: "Tally", facts: { n }, actions: [{ name: "inc", description: "Increment" }] }),
  act: () => { n += 1; return { ok: true }; },
  dump: () => ({ n }),
  load: (s) => { if (s && typeof s.n === "number") n = s.n; },
};`)
	opts := Options{DataDir: dataDir, Port: intPtr(0), DefaultHomeDir: home, WatchSkills: boolPtr(false)}
	ctx := context.Background()

	first, _ := startTestVoss(t, opts)
	opened, err := first.OpenBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: home})
	if err != nil {
		t.Fatalf("OpenBaba: %v", err)
	}
	for gen := range 2 {
		if _, err := first.PerformAct(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "inc", Gen: gen, HomeDir: home}); err != nil {
			t.Fatalf("PerformAct: %v", err)
		}
	}
	if res, err := first.ResetBaba(ctx, opened.BabaID, contracts.ApiHomeRequest{HomeDir: home}); err != nil || res.Gen != 3 {
		t.Fatalf("ResetBaba = (%+v, %v), want gen 3", res, err)
	}
	if err := first.Stop(ctx); err != nil {
		t.Fatalf("Stop: %v", err)
	}

	second, _ := startTestVoss(t, opts)
	if again, err := second.ResetBaba(ctx, opened.BabaID, contracts.ApiHomeRequest{HomeDir: home}); err != nil || !again.CanUndo || again.Gen != 4 {
		t.Fatalf("reset after restart = (%+v, %v), want gen 4 and an undo", again, err)
	}
	if _, err := second.UndoReset(ctx, opened.BabaID, contracts.ApiHomeRequest{HomeDir: home}); err != nil {
		t.Fatalf("UndoReset after restart: %v", err)
	}
	view, err := second.PerformView(ctx, contracts.ApiViewRequest{BabaID: opened.BabaID, Route: "/", Full: true, HomeDir: home})
	if err != nil || view.Result.View.Facts["n"] != float64(2) {
		t.Fatalf("expected n=2 back after the restart, got (%+v, %v)", view.Result, err)
	}
}

func TestSkillAuditFilterAndSettingsViewWS(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	alphaDir := makeSkill(t, home, "alpha", map[string]any{
		"schemaVersion": 1,
		"name":          "alpha",
		"version":       "0.1.0",
		"description":   "Alpha skill with settings",
		"entry":         "./blueprint.ts",
		"ui":            "./ui/index.tsx",
		"settings":      true,
		"dist":          "./dist",
	}, `window.__baba = { view: (r) => ({ route: r, title: "Alpha", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} };`)
	writeFile(t, filepath.Join(alphaDir, "ui", "index.tsx"), []byte("// stub ui\n"))

	makeSkill(t, home, "beta", map[string]any{
		"schemaVersion": 1,
		"name":          "beta",
		"version":       "0.1.0",
		"description":   "Beta skill without settings",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, `window.__baba = { view: (r) => ({ route: r, title: "Beta", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} };`)

	d, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})

	ctx := context.Background()
	auth := map[string]string{"Authorization": "Bearer " + info.Token}

	added, err := d.AddHome(ctx, contracts.ApiAddHomeRequest{Path: home, Name: "facets"})
	if err != nil {
		t.Fatalf("AddHome: %v", err)
	}

	// Verify hasSettings flag in /__api/skills
	skillsResp := decodeBodyJSON[contracts.ApiSkillsResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/skills?scope=home&home="+url.QueryEscape(added.Slug), "", auth, nil))
	var alphaHasSettings, betaHasSettings bool
	for _, s := range skillsResp.Skills {
		if s.Name == "alpha" {
			alphaHasSettings = s.HasSettings
		}
		if s.Name == "beta" {
			betaHasSettings = s.HasSettings
		}
	}
	if !alphaHasSettings || betaHasSettings {
		t.Fatalf("expected alpha.hasSettings=true and beta.hasSettings=false, got alpha=%v beta=%v", alphaHasSettings, betaHasSettings)
	}

	// Verify /__api/audit?skill=alpha filters out beta events
	if err := d.appendAudit(ctx, contracts.AuditEvent{
		TS: nowISO(), BabaID: "alpha-1111", Skill: "alpha", Actor: contracts.AuditActorAgent,
		HomeDir: home, Scope: "home", Kind: contracts.AuditKindView, Route: "/", Gen: 0,
	}); err != nil {
		t.Fatalf("appendAudit alpha: %v", err)
	}
	if err := d.appendAudit(ctx, contracts.AuditEvent{
		TS: nowISO(), BabaID: "beta-2222", Skill: "beta", Actor: contracts.AuditActorAgent,
		HomeDir: home, Scope: "home", Kind: contracts.AuditKindView, Route: "/", Gen: 0,
	}); err != nil {
		t.Fatalf("appendAudit beta: %v", err)
	}
	auditResp := decodeBodyJSON[contracts.ApiAuditResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/audit?scope=home&home="+url.QueryEscape(added.Slug)+"&skill=alpha", "", auth, nil))
	if auditResp.Skill != "alpha" || len(auditResp.Events) != 1 || auditResp.Events[0].Skill != "alpha" {
		t.Fatalf("expected 1 alpha event in filtered audit, got %+v", auditResp)
	}

	person, err := d.UpdateSkillSettings(ctx, "alpha", home, contracts.ScreenToVoss{
		Layer: contracts.LayerPerson, Values: map[string]any{"defaultBase": "main", "expandTrace": false},
	})
	if err != nil {
		t.Fatalf("UpdateSkillSettings: %v", err)
	}
	if person.Effective["defaultBase"] != "main" || person.Origins["defaultBase"] != contracts.OriginPerson {
		t.Fatalf("unexpected settings of the person: %+v", person)
	}

	// Serve settings iframe — must NOT create a baba slot or save file
	settingsHost := fmt.Sprintf("alpha.baba-settings.localhost:%d", info.Port)
	settingsHTMLResp := doReq(t, http.MethodGet, d.BaseURL()+"/?__page=settings&__home="+url.QueryEscape(added.Slug), settingsHost, nil, nil)
	settingsToken := settingsHTMLResp.Header.Get("X-Baba-Token")
	settingsHTML := readBodyString(t, settingsHTMLResp)
	if settingsHTMLResp.StatusCode != http.StatusOK || settingsToken == "" {
		t.Fatalf("settings HTML failed: status=%d token=%q", settingsHTMLResp.StatusCode, settingsToken)
	}
	if !strings.Contains(settingsHTML, `"page":"settings"`) {
		t.Fatalf("expected the page script to say settings in HTML")
	}
	if d.getSlot("baba-settings") != nil {
		t.Fatalf("settings page must not register a baba slot")
	}
	if saved, _ := d.saves.Load(ctx, "baba-settings"); saved != nil {
		t.Fatalf("settings page must not create a save file")
	}

	// Connect a screen of a baba and a settings page
	tabHost := fmt.Sprintf("alpha.alpha-tab1.localhost:%d", info.Port)
	tabHTMLResp := doReq(t, http.MethodGet, d.BaseURL()+"/", tabHost, nil, nil)
	tabToken := tabHTMLResp.Header.Get("X-Baba-Token")
	_ = tabHTMLResp.Body.Close()

	wsCtx, wsCancel := context.WithCancel(context.Background())
	defer wsCancel()

	tabConn, _, err := websocket.Dial(wsCtx, fmt.Sprintf("ws://127.0.0.1:%d/__baba/rpc?token=%s&skill=alpha&babaId=alpha-tab1", info.Port, url.QueryEscape(tabToken)), nil)
	if err != nil {
		t.Fatalf("tab ws dial: %v", err)
	}
	defer tabConn.Close(websocket.StatusNormalClosure, "done")

	settingsConn, _, err := websocket.Dial(wsCtx, fmt.Sprintf("ws://127.0.0.1:%d/__baba/rpc?token=%s&skill=alpha&babaId=baba-settings", info.Port, url.QueryEscape(settingsToken)), nil)
	if err != nil {
		t.Fatalf("settings ws dial: %v", err)
	}
	defer settingsConn.Close(websocket.StatusNormalClosure, "done")

	type ssMsg struct {
		Type          string                                  `json:"type"`
		SkillSettings *contracts.LayeredSkillSettingsSnapshot `json:"skillSettings,omitempty"`
	}
	var mu sync.Mutex
	var tabMsgs []ssMsg
	go func() {
		for {
			_, raw, readErr := tabConn.Read(wsCtx)
			if readErr != nil {
				return
			}
			var m ssMsg
			if json.Unmarshal(raw, &m) == nil {
				mu.Lock()
				tabMsgs = append(tabMsgs, m)
				mu.Unlock()
			}
		}
	}()

	// Patch local layer over settings WS -> propagates skill_settings_push to the open screen
	if err := settingsConn.Write(wsCtx, websocket.MessageText, []byte(`{"type":"skill_settings_patch","id":"ss-1","layer":"local","values":{"expandTrace":true}}`)); err != nil {
		t.Fatalf("settings ws patch: %v", err)
	}
	var reply ssMsg
	for i := 0; i < 4; i++ {
		_, replyRaw, readErr := settingsConn.Read(wsCtx)
		if readErr != nil {
			t.Fatalf("settings ws read reply: %v", readErr)
		}
		var m ssMsg
		if err := json.Unmarshal(replyRaw, &m); err != nil {
			t.Fatalf("unmarshal settings ws reply: %v", err)
		}
		if m.Type == "skill_settings_result" {
			reply = m
			break
		}
	}
	if reply.Type != "skill_settings_result" || reply.SkillSettings == nil || reply.SkillSettings.Effective["expandTrace"] != true {
		t.Fatalf("unexpected settings ws reply: %+v", reply)
	}

	pollUntil(t, 3*time.Second, 15*time.Millisecond, "skill_settings_push expandTrace=true", func() bool {
		mu.Lock()
		defer mu.Unlock()
		for _, m := range tabMsgs {
			if m.Type == "skill_settings_push" && m.SkillSettings != nil && m.SkillSettings.Effective["expandTrace"] == true {
				return true
			}
		}
		return false
	})

	// Without the local layer the person's value counts again.
	afterReset, err := d.UpdateSkillSettings(ctx, "alpha", home, contracts.ScreenToVoss{Layer: contracts.LayerLocal, Reset: true})
	if err != nil {
		t.Fatalf("reset the local layer: %v", err)
	}
	if afterReset.Effective["expandTrace"] != false || afterReset.Origins["expandTrace"] != contracts.OriginPerson {
		t.Fatalf("expected the person's expandTrace=false back, got %+v", afterReset)
	}
}

func TestOpenBabasPersistAcrossVossRestart(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	makeSkill(t, home, "tally", map[string]any{
		"schemaVersion": 1,
		"name":          "tally",
		"version":       "0.1.0",
		"description":   "Restart persistence tally",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, `let n = 0;
window.__baba = {
  view: (route) => ({ route, title: "Tally " + n, facts: { n }, actions: [{ name: "inc", description: "Increment" }] }),
  act: (h) => {
    if (h !== "inc") return { ok: false, status: 422, reason: "bad action" };
    n += 1;
    return { ok: true, summary: "n=" + n };
  },
  dump: () => ({ n }),
  load: (s) => { if (s && typeof s.n === "number") n = s.n; },
};`)

	ctx := context.Background()
	d1 := New(Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})
	if _, err := d1.Start(ctx); err != nil {
		t.Fatalf("d1.Start: %v", err)
	}
	if _, err := d1.AddHome(ctx, contracts.ApiAddHomeRequest{Path: home}); err != nil {
		t.Fatalf("AddHome: %v", err)
	}

	// Open two babas: one changed (so it is saved) and one untouched (gen 0, no save file yet).
	t1, err := d1.OpenBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: home})
	if err != nil {
		t.Fatalf("OpenBaba t1: %v", err)
	}
	if _, err := d1.PerformAct(ctx, contracts.ApiActRequest{BabaID: t1.BabaID, Action: "inc", Gen: 0, HomeDir: home}); err != nil {
		t.Fatalf("PerformAct t1: %v", err)
	}
	t2, err := d1.OpenBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "tally", HomeDir: home})
	if err != nil {
		t.Fatalf("OpenBaba t2: %v", err)
	}

	if err := d1.Stop(ctx); err != nil {
		t.Fatalf("d1.Stop: %v", err)
	}

	// Restart voss on the same BABAVOSS_DATA.
	d2, _ := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})

	listed, err := d2.ListBabas(ctx, true, false)
	if err != nil {
		t.Fatalf("d2.ListBabas: %v", err)
	}
	byID := map[string]contracts.ApiBabaSummary{}
	for _, item := range listed.Babas {
		byID[item.BabaID] = item
	}
	r1, ok1 := byID[t1.BabaID]
	r2, ok2 := byID[t2.BabaID]
	if !ok1 || !r1.Open || r1.Gen != 1 || !r1.Saved {
		t.Fatalf("expected restored open saved t1, got ok=%v %+v", ok1, r1)
	}
	if !ok2 || !r2.Open || r2.Gen != 0 || r2.Saved {
		t.Fatalf("expected restored open unsaved t2, got ok=%v %+v", ok2, r2)
	}

	kept, err := d2.ListHomes(ctx)
	if err != nil {
		t.Fatalf("d2.ListHomes: %v", err)
	}
	foundProj := false
	for _, p := range kept.Homes {
		if p.Path == home {
			foundProj = true
			if p.OpenBabas != 2 {
				t.Fatalf("expected OpenBabas=2 after restart, got %d", p.OpenBabas)
			}
		}
	}
	if !foundProj {
		t.Fatalf("home %q not found in ListHomes", home)
	}

	// Explicitly closing both babas takes them off the list of open babas.
	if _, err := d2.CloseBaba(ctx, t1.BabaID, contracts.ApiHomeRequest{}); err != nil {
		t.Fatalf("CloseBaba t1: %v", err)
	}
	if _, err := d2.CloseBaba(ctx, t2.BabaID, contracts.ApiHomeRequest{}); err != nil {
		t.Fatalf("CloseBaba t2: %v", err)
	}
	afterClose, err := d2.ListBabas(ctx, true, false)
	if err != nil {
		t.Fatalf("d2.ListBabas after close: %v", err)
	}
	for _, item := range afterClose.Babas {
		if item.Open {
			t.Fatalf("expected no open babas after explicit close, found %+v", item)
		}
		if item.BabaID == t2.BabaID {
			t.Fatalf("expected the unchanged baba t2 to vanish, found %+v", item)
		}
	}
}
