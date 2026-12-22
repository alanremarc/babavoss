// Integration tests for Baba Studio Host Daemon: multi-route Studio SPA, *.localhost origins, QJS headless sandbox, SkillWatcher live reload, WS RPC, settings, permissions, health, and multi-project isolation.
package daemon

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

	"github.com/alanremarc/babavoss/backend/internal/adapters/headless"
	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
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

func makePackedSkill(t *testing.T, projectDir, name string, manifest map[string]any, surfaceJS string) string {
	t.Helper()
	skillDir := filepath.Join(projectDir, "skills", name)
	distDir := filepath.Join(skillDir, "dist")
	if err := os.MkdirAll(distDir, 0o755); err != nil {
		t.Fatalf("mkdir dist: %v", err)
	}
	rawManifest, err := json.Marshal(manifest)
	if err != nil {
		t.Fatalf("marshal manifest: %v", err)
	}
	writeFile(t, filepath.Join(skillDir, "surface.json"), rawManifest)
	writeFile(t, filepath.Join(skillDir, "surface.ts"), []byte(surfaceJS))
	writeFile(t, filepath.Join(distDir, "surface.js"), []byte(surfaceJS))
	writeFile(t, filepath.Join(distDir, "index.html"), []byte(fmt.Sprintf(`<!doctype html>
<html>
<head><meta charset="utf-8" /><title>%s</title></head>
<body><div id="app"></div><script type="module" src="/surface.js"></script></body>
</html>
`, name)))
	return skillDir
}

func startTestDaemon(t *testing.T, opts Options) (*Daemon, contracts.DaemonInfo) {
	t.Helper()
	if opts.Home == "" {
		opts.Home = t.TempDir()
	}
	if opts.Port == nil {
		opts.Port = intPtr(0)
	}
	if opts.HeadlessRuntime == nil {
		opts.HeadlessRuntime = headless.NewQjsRuntime()
	}
	d := New(opts)
	info, err := d.Start(context.Background())
	if err != nil {
		t.Fatalf("daemon.Start: %v", err)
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

func TestStudioOriginsHeadlessSandboxAndLiveReload(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()

	makeSource := func(versionLabel string) string {
		return fmt.Sprintf(`let state = { count: 0 };
const sandboxReport = {
  headless: Boolean(window.__SURFACE_HEADLESS),
  bunType: typeof Bun,
  processType: typeof process,
  globalBunType: typeof globalThis.Bun,
  stdType: typeof std,
  osType: typeof os,
};
window.__surface = {
  view(route) {
    return {
      route,
      title: "Probe %s",
      facts: { count: state.count, version: "%s", sandbox: sandboxReport },
      handles: [{ name: "bump", description: "Increment count" }],
    };
  },
  act(handle) {
    if (handle !== "bump") return { ok: false, status: 422, reason: "bad handle" };
    state.count += 1;
    return { ok: true, summary: "bumped" };
  },
  dump() { return { count: state.count }; },
  load(snap) { if (snap && typeof snap.count === "number") state.count = snap.count; },
};
`, versionLabel, versionLabel)
	}

	skillDir := makePackedSkill(t, project, "probe", map[string]any{
		"schemaVersion": 1,
		"name":          "probe",
		"version":       "0.1.0",
		"description":   "Sandbox probe skill",
		"entry":         "./surface.ts",
		"dist":          "./dist",
		"coopCoep":      true,
	}, makeSource("v1"))
	writeFile(t, filepath.Join(skillDir, "dist", "engine.wasm"), []byte{0x00, 0x61, 0x73, 0x6d})

	d, info := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})
	if info.Port <= 0 {
		t.Fatalf("expected port > 0, got %d", info.Port)
	}

	// Verify daemon.json exists while running.
	readInfo, err := stores.ReadDaemonInfo(d.Paths())
	if err != nil || readInfo == nil || readInfo.Port != info.Port || readInfo.Token != info.Token {
		t.Fatalf("daemon.json mismatch: got %+v err=%v", readInfo, err)
	}

	// 1. Multi-route Baba Studio SPA served on localhost.
	for _, route := range []string{"/", "/skills", "/audit", "/settings", "/tasks/p-test"} {
		resp := doReq(t, http.MethodGet, fmt.Sprintf("%s%s", d.BaseURL(), route), fmt.Sprintf("localhost:%d", info.Port), nil, nil)
		if resp.StatusCode != 200 {
			t.Fatalf("route %s: expected 200, got %d", route, resp.StatusCode)
		}
		html := readBodyString(t, resp)
		for _, want := range []string{"babavoss", "__BABASTUDIO__", "/__studio/main.js", "/__studio/styles.css"} {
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

> Keep every headless worker completely isolated.

- **Attend — zero Bun globals:** headless V8 exposes no host globals.
- **Mute — implicit host access:** every capability is gated.
`))
	authHeaders := map[string]string{"Authorization": "Bearer " + info.Token}

	pwListResp := doReq(t, http.MethodGet, d.BaseURL()+"/__api/promptware", "", authHeaders, nil)
	if pwListResp.StatusCode != 200 {
		t.Fatalf("promptware list: expected 200, got %d", pwListResp.StatusCode)
	}
	pwList := decodeBodyJSON[struct {
		Skills []struct {
			Slug    string `json:"slug"`
			HasBaba bool   `json:"hasBaba"`
			Counts  struct {
				Attend int `json:"attend"`
				Mute   int `json:"mute"`
			} `json:"counts"`
		} `json:"skills"`
	}](t, pwListResp)

	foundProbe := false
	for _, s := range pwList.Skills {
		if s.Slug == "probe" {
			foundProbe = true
			if !s.HasBaba {
				t.Fatalf("expected probe.hasBaba == true")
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

	// 2. Fallback /__open/<taskId>/<skill> redirect.
	redirResp := doReq(t, http.MethodGet, d.BaseURL()+"/__open/p-test/probe", "", nil, nil)
	if redirResp.StatusCode != 302 {
		t.Fatalf("/__open redirect: expected 302, got %d", redirResp.StatusCode)
	}
	wantLoc := fmt.Sprintf("http://probe.p-test.localhost:%d/", info.Port)
	if loc := redirResp.Header.Get("Location"); loc != wantLoc {
		t.Fatalf("redirect location = %q, want %q", loc, wantLoc)
	}
	_ = redirResp.Body.Close()

	// 3. Skill subdomain asset serving + bootstrap injection + CSP + COOP/COEP + WASM MIME + real 404.
	taskHost := fmt.Sprintf("probe.p-test.localhost:%d", info.Port)
	indexResp := doReq(t, http.MethodGet, d.BaseURL()+"/", taskHost, nil, nil)
	if indexResp.StatusCode != 200 {
		t.Fatalf("task index: expected 200, got %d", indexResp.StatusCode)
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
	if indexResp.Header.Get("X-Surface-Launch-Token") == "" {
		t.Fatalf("missing X-Surface-Launch-Token header")
	}
	indexHTML := readBodyString(t, indexResp)
	if !strings.Contains(indexHTML, "__SURFACE_TASK_ID") {
		t.Fatalf("task HTML missing injected __SURFACE_TASK_ID")
	}
	if strings.Contains(indexHTML, "__BABASTUDIO__") {
		t.Fatalf("task HTML should not contain Studio bootstrap")
	}

	wasmResp := doReq(t, http.MethodGet, d.BaseURL()+"/engine.wasm", taskHost, nil, nil)
	if wasmResp.StatusCode != 200 || wasmResp.Header.Get("Content-Type") != "application/wasm" {
		t.Fatalf("wasm asset: status=%d ct=%q", wasmResp.StatusCode, wasmResp.Header.Get("Content-Type"))
	}
	_ = wasmResp.Body.Close()

	missingAsset := doReq(t, http.MethodGet, d.BaseURL()+"/does-not-exist.js", taskHost, nil, nil)
	if missingAsset.StatusCode != 404 {
		t.Fatalf("missing task asset: expected 404, got %d", missingAsset.StatusCode)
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
	if !pingBody.OK || pingBody.BootID != d.BootID() || pingBody.Version != DaemonVersion {
		t.Fatalf("unexpected ping payload: %+v", pingBody)
	}

	// 5. Open headless task -> generated multi-instance taskId -> isolated QJS sandbox.
	ctx := context.Background()
	opened, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{
		Skill:      "probe",
		Headless:   true,
		ProjectDir: project,
	})
	if err != nil {
		t.Fatalf("OpenTask: %v", err)
	}
	if !strings.HasPrefix(opened.TaskID, "probe-") || opened.Runtime != contracts.TaskRuntimeHeadless {
		t.Fatalf("unexpected OpenTask result: %+v", opened)
	}
	if d.GetTaskRuntime(opened.TaskID) != contracts.TaskRuntimeHeadless {
		t.Fatalf("expected GetTaskRuntime=headless, got %s", d.GetTaskRuntime(opened.TaskID))
	}

	viewRes, err := d.PerformView(ctx, contracts.ApiViewRequest{TaskID: opened.TaskID, Route: "/"})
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
	if sandboxMap["headless"] != true ||
		sandboxMap["bunType"] != "undefined" ||
		sandboxMap["processType"] != "undefined" ||
		sandboxMap["globalBunType"] != "undefined" ||
		sandboxMap["stdType"] != "undefined" ||
		sandboxMap["osType"] != "undefined" {
		t.Fatalf("unexpected sandbox isolation report: %+v", sandboxMap)
	}

	// 6. Mutate state (gen 0 -> 1), verify 409 conflict & 422 refusal.
	actRes, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: opened.TaskID, Handle: "bump", Gen: 0})
	if err != nil {
		t.Fatalf("PerformAct: %v", err)
	}
	if !actRes.OK || actRes.Gen != 1 || actRes.Status != 200 {
		t.Fatalf("unexpected act result: %+v", actRes)
	}

	conflictRes, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: opened.TaskID, Handle: "bump", Gen: 0})
	if err != nil {
		t.Fatalf("PerformAct conflict: %v", err)
	}
	if conflictRes.OK || conflictRes.Status != 409 || conflictRes.CurrentGen != 1 {
		t.Fatalf("expected 409 conflict, got %+v", conflictRes)
	}

	refusalRes, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: opened.TaskID, Handle: "invalid", Gen: 1})
	if err != nil {
		t.Fatalf("PerformAct refusal: %v", err)
	}
	if refusalRes.OK || refusalRes.Status != 422 || refusalRes.Reason != "bad handle" {
		t.Fatalf("expected 422 refusal, got %+v", refusalRes)
	}

	// 7. Edit dist/surface.js -> ReloadTask restarts QJS VM with fresh code preserving count=1 & gen=1.
	writeFile(t, filepath.Join(skillDir, "dist", "surface.js"), []byte(makeSource("v2")))
	reloaded, err := d.ReloadTask(ctx, contracts.ApiReloadTaskRequest{TaskID: opened.TaskID})
	if err != nil {
		t.Fatalf("ReloadTask: %v", err)
	}
	if !reloaded.OK || reloaded.Gen != 1 || reloaded.BundleSha256 == "" {
		t.Fatalf("unexpected ReloadTask result: %+v", reloaded)
	}

	afterReload, err := d.PerformView(ctx, contracts.ApiViewRequest{TaskID: opened.TaskID, Route: "/", Full: true})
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
	home := t.TempDir()
	project := t.TempDir()

	makeSrc := func(tag string) string {
		return fmt.Sprintf(`let n = 0;
window.__surface = {
  view: (route) => ({ route, title: "Live %s", facts: { tag: "%s", n }, handles: [{ name: "inc", description: "Inc" }] }),
  act: (h) => { if (h !== "inc") return { ok: false, status: 422, reason: "no" }; n += 1; return { ok: true }; },
  dump: () => ({ n }),
  load: (s) => { if (s && typeof s.n === "number") n = s.n; },
};
`, tag, tag)
	}

	skillDir := makePackedSkill(t, project, "live", map[string]any{
		"schemaVersion": 1,
		"name":          "live",
		"version":       "0.1.0",
		"description":   "Live reload skill",
		"entry":         "./surface.ts",
		"dist":          "./dist",
	}, makeSrc("rev1"))
	writeFile(t, filepath.Join(skillDir, "SKILL.md"), []byte("---\nname: live\ndescription: Live v1\n---\n# Live\n"))

	d, info := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(true),
	})

	ctx := context.Background()
	opened, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{
		Skill:      "live",
		Headless:   true,
		ProjectDir: project,
	})
	if err != nil {
		t.Fatalf("OpenTask: %v", err)
	}
	if opened.Runtime != contracts.TaskRuntimeHeadless {
		t.Fatalf("expected headless runtime, got %s", opened.Runtime)
	}

	acted, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: opened.TaskID, Handle: "inc", Gen: 0})
	if err != nil || !acted.OK {
		t.Fatalf("PerformAct failed: %+v err=%v", acted, err)
	}

	// Subscribe to SSE /__api/events using ?token= query param to observe task_reloaded and skills_changed.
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

	// Modify dist/surface.js on disk -> SkillWatcher should auto-reload preserving n=1 and emit task_reloaded.
	writeFile(t, filepath.Join(skillDir, "dist", "surface.js"), []byte(makeSrc("rev2")))

	var preservedN float64 = -1
	pollUntil(t, 6*time.Second, 50*time.Millisecond, "rev2 loaded with n=1", func() bool {
		res, viewErr := d.PerformView(ctx, contracts.ApiViewRequest{TaskID: opened.TaskID, Route: "/", Full: true})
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

	pollUntil(t, 3*time.Second, 25*time.Millisecond, "task_reloaded SSE event", func() bool {
		sseMu.Lock()
		defer sseMu.Unlock()
		for _, ev := range sseEvents {
			if ev.Type == contracts.StudioEventTaskReloaded {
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
	home := t.TempDir()
	project := t.TempDir()

	makePackedSkill(t, project, "themed", map[string]any{
		"schemaVersion": 1,
		"name":          "themed",
		"version":       "0.1.0",
		"description":   "Themed skill",
		"entry":         "./surface.ts",
		"dist":          "./dist",
	}, `window.__surface = { view: (r) => ({ route: r, title: "Themed", facts: {}, handles: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} };`)

	d, info := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})

	// Fetch task HTML to obtain launch token and verify applyAppearance shim.
	taskResp := doReq(t, http.MethodGet, d.BaseURL()+"/", fmt.Sprintf("themed.p-th1.localhost:%d", info.Port), nil, nil)
	if taskResp.StatusCode != 200 {
		t.Fatalf("task html: expected 200, got %d", taskResp.StatusCode)
	}
	launchToken := taskResp.Header.Get("X-Surface-Launch-Token")
	if launchToken == "" {
		t.Fatalf("missing X-Surface-Launch-Token")
	}
	html := readBodyString(t, taskResp)
	if !strings.Contains(html, "applyAppearance") {
		t.Fatalf("expected applyAppearance in injected bootstrap")
	}

	// Connect browser WS client.
	wsCtx, wsCancel := context.WithCancel(context.Background())
	defer wsCancel()
	wsURL := fmt.Sprintf("ws://127.0.0.1:%d/__surface/rpc?token=%s&skill=themed&taskId=p-th1", info.Port, url.QueryEscape(launchToken))
	conn, _, err := websocket.Dial(wsCtx, wsURL, nil)
	if err != nil {
		t.Fatalf("ws dial: %v", err)
	}
	defer conn.Close(websocket.StatusNormalClosure, "test done")

	if err := conn.Write(wsCtx, websocket.MessageText, []byte(`{"type":"hello","role":"browser"}`)); err != nil {
		t.Fatalf("ws hello: %v", err)
	}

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

	pollUntil(t, 3*time.Second, 15*time.Millisecond, "lease_assigned", func() bool {
		msgMu.Lock()
		defer msgMu.Unlock()
		for _, m := range received {
			if m.Type == "lease_assigned" {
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
		UnitFile:       "/tmp/babastudio.service",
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
		UnitFile: "/tmp/babastudio.service",
		Service:  f.statusLocked(),
	}, nil
}

func (f *fakeServiceManager) Remove(_ context.Context) (contracts.ServiceRemoveResult, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.installed = false
	return contracts.ServiceRemoveResult{
		UnitFile: "/tmp/babastudio.service",
		Service:  f.statusLocked(),
	}, nil
}

func (f *fakeServiceManager) Restart(_ context.Context) error {
	return nil
}

func TestHealthServiceConsentAndRestart(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()
	svc := &fakeServiceManager{}
	var restarted atomic.Bool

	d, info := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
		RunMode:           contracts.HostRunModeEphemeral,
		ServiceManager:    svc,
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
	if status.Mode != contracts.HostRunModeEphemeral ||
		status.Service.Installed ||
		status.Service.Manager != contracts.ServiceManagerSystemd ||
		status.HeadlessBackend != "qjs" ||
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

func TestMultiProjectIsolationAndTaskDelete(t *testing.T) {
	home := t.TempDir()
	projA := t.TempDir()
	projB := t.TempDir()

	skillADir := makePackedSkill(t, projA, "alpha", map[string]any{
		"schemaVersion": 1,
		"name":          "alpha",
		"version":       "0.1.0",
		"description":   "Alpha skill",
		"entry":         "./surface.ts",
		"dist":          "./dist",
	}, `window.__surface = { view: (r) => ({ route: r, title: "A", facts: {}, handles: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} };`)
	writeFile(t, filepath.Join(skillADir, "SKILL.md"), []byte("---\nname: alpha\ndescription: Alpha promptware\n---\n# Alpha\n"))

	skillBDir := makePackedSkill(t, projB, "beta", map[string]any{
		"schemaVersion": 1,
		"name":          "beta",
		"version":       "0.1.0",
		"description":   "Beta skill",
		"entry":         "./surface.ts",
		"dist":          "./dist",
	}, `window.__surface = { view: (r) => ({ route: r, title: "B", facts: {}, handles: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} };`)
	writeFile(t, filepath.Join(skillBDir, "SKILL.md"), []byte("---\nname: beta\ndescription: Beta promptware\n---\n# Beta\n"))

	d, info := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: projA,
		WatchSkills:       boolPtr(false),
	})

	headers := map[string]string{"Authorization": "Bearer " + info.Token}

	addAResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/projects", "", headers, map[string]any{"path": projA, "name": "repo-alpha"})
	addA := decodeBodyJSON[contracts.ApiProjectSummary](t, addAResp)
	addBResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/projects", "", headers, map[string]any{"path": projB, "name": "repo-beta"})
	addB := decodeBodyJSON[contracts.ApiProjectSummary](t, addBResp)

	if addA.SkillCount != 1 || addB.SkillCount != 1 {
		t.Fatalf("expected skillCount=1 for both projects, got A=%d B=%d", addA.SkillCount, addB.SkillCount)
	}

	// /__api/skills?project=<slug> isolates each project's skills.
	skillsA := decodeBodyJSON[contracts.ApiSkillsResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/skills?project="+url.QueryEscape(addA.Slug), "", headers, nil))
	skillsB := decodeBodyJSON[contracts.ApiSkillsResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/skills?project="+url.QueryEscape(addB.Slug), "", headers, nil))
	if len(skillsA.Skills) != 1 || skillsA.Skills[0].Name != "alpha" {
		t.Fatalf("expected only alpha in projA, got %+v", skillsA.Skills)
	}
	if len(skillsB.Skills) != 1 || skillsB.Skills[0].Name != "beta" {
		t.Fatalf("expected only beta in projB, got %+v", skillsB.Skills)
	}

	// /__api/promptware?project=<slug>&scope=project isolates strictly project-level promptware.
	promptB := decodeBodyJSON[struct {
		Skills []struct {
			Slug string `json:"slug"`
			Home bool   `json:"home"`
		} `json:"skills"`
	}](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/promptware?project="+url.QueryEscape(addB.Slug)+"&scope=project", "", headers, nil))
	if len(promptB.Skills) != 1 || promptB.Skills[0].Slug != "beta" || promptB.Skills[0].Home {
		t.Fatalf("unexpected project promptware for B: %+v", promptB.Skills)
	}

	promptHome := decodeBodyJSON[struct {
		Skills []struct {
			Slug string `json:"slug"`
			Home bool   `json:"home"`
		} `json:"skills"`
	}](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/promptware?scope=home", "", headers, nil))
	for _, s := range promptHome.Skills {
		if !s.Home || s.Slug == "beta" {
			t.Fatalf("unexpected non-home or project skill in home scope: %+v", s)
		}
	}

	// /<slug>/skills serves the shell of that workspace.
	spaResp := doReq(t, http.MethodGet, fmt.Sprintf("%s/%s/skills", d.BaseURL(), url.PathEscape(addB.Slug)), fmt.Sprintf("localhost:%d", info.Port), nil, nil)
	if spaResp.StatusCode != 200 || !strings.Contains(readBodyString(t, spaResp), "__BABASTUDIO__") {
		t.Fatalf("expected Studio SPA on /%s/skills", addB.Slug)
	}

	// DELETE /__api/projects/<slug> removes project cleanly.
	delProj := doReq(t, http.MethodDelete, d.BaseURL()+"/__api/projects/"+url.PathEscape(addB.Slug), "", headers, nil)
	if delProj.StatusCode != 200 {
		t.Fatalf("DELETE project: status=%d", delProj.StatusCode)
	}
	_ = delProj.Body.Close()

	listAfter := decodeBodyJSON[contracts.ApiProjectsResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/projects", "", headers, nil))
	for _, p := range listAfter.Projects {
		if p.Slug == addB.Slug {
			t.Fatalf("deleted project %s still listed", addB.Slug)
		}
	}

	// Open + act + close + DELETE /__api/tasks/<taskId> permanently removes saved checkpoint.
	ctx := context.Background()
	opened, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{
		Skill:      "alpha",
		Headless:   true,
		ProjectDir: projA,
	})
	if err != nil || !strings.HasPrefix(opened.TaskID, "alpha-") {
		t.Fatalf("OpenTask: %+v err=%v", opened, err)
	}
	if _, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: opened.TaskID, Handle: "noop", Gen: 0}); err != nil {
		t.Fatalf("PerformAct: %v", err)
	}
	if _, err := d.CloseTask(ctx, contracts.ApiCloseTaskRequest{TaskID: opened.TaskID}); err != nil {
		t.Fatalf("CloseTask: %v", err)
	}
	tasksBefore, err := d.ListTasks(ctx, true, false)
	if err != nil {
		t.Fatalf("ListTasks: %v", err)
	}
	foundBefore := false
	for _, p := range tasksBefore.Tasks {
		if p.TaskID == opened.TaskID {
			foundBefore = true
		}
	}
	if !foundBefore {
		t.Fatalf("expected closed saved task %s in ListTasks(all=true)", opened.TaskID)
	}

	delTask := doReq(t, http.MethodDelete, d.BaseURL()+"/__api/tasks/"+opened.TaskID, "", headers, nil)
	if delTask.StatusCode != 200 {
		t.Fatalf("DELETE /__api/tasks/%s: status=%d", opened.TaskID, delTask.StatusCode)
	}
	_ = delTask.Body.Close()

	tasksAfter, err := d.ListTasks(ctx, true, false)
	if err != nil {
		t.Fatalf("ListTasks after delete: %v", err)
	}
	for _, p := range tasksAfter.Tasks {
		if p.TaskID == opened.TaskID {
			t.Fatalf("deleted task %s still present in ListTasks", opened.TaskID)
		}
	}
}

func TestPingBootIDRotationAndStopCleanup(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()

	d1 := New(Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
		HeadlessRuntime:   headless.NewQjsRuntime(),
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

	// daemon.json must be removed after Stop.
	if gone, err := stores.ReadDaemonInfo(d1.Paths()); err != nil || gone != nil {
		t.Fatalf("expected daemon.json removed after Stop, got %+v err=%v", gone, err)
	}

	// Second daemon boot generates a distinct bootId.
	d2, info2 := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})
	ping2 := decodeBodyJSON[struct {
		OK     bool   `json:"ok"`
		BootID string `json:"bootId"`
	}](t, doReq(t, http.MethodGet, d2.BaseURL()+"/__api/ping", "", nil, nil))
	if !ping2.OK || ping2.BootID == "" || ping2.BootID == ping1.BootID {
		t.Fatalf("expected distinct bootId on restart: boot1=%q boot2=%q (ports %d, %d)", ping1.BootID, ping2.BootID, info1.Port, info2.Port)
	}
}

func TestHeadlessToBrowserPromotionPreservesState(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()

	makePackedSkill(t, project, "counter", map[string]any{
		"schemaVersion": 1,
		"name":          "counter",
		"version":       "0.1.0",
		"description":   "Counter skill",
		"entry":         "./surface.ts",
		"dist":          "./dist",
	}, `let n = 0;
window.__surface = {
  view: (route) => ({ route, title: "Counter", facts: { n }, handles: [{ name: "inc", description: "Inc" }] }),
  act: (h) => { if (h !== "inc") return { ok: false, status: 422, reason: "bad" }; n += 1; return { ok: true }; },
  dump: () => ({ n }),
  load: (s) => { if (s && typeof s.n === "number") n = s.n; },
};`)

	d, info := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})

	ctx := context.Background()
	opened, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{
		Skill:      "counter",
		Headless:   true,
		ProjectDir: project,
	})
	if err != nil {
		t.Fatalf("OpenTask: %v", err)
	}
	promoID := opened.TaskID
	if _, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: promoID, Handle: "inc", Gen: 0}); err != nil {
		t.Fatalf("PerformAct 1: %v", err)
	}
	if _, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: promoID, Handle: "inc", Gen: 1}); err != nil {
		t.Fatalf("PerformAct 2: %v", err)
	}
	if d.GetTaskRuntime(promoID) != contracts.TaskRuntimeHeadless {
		t.Fatalf("expected headless before promotion, got %s", d.GetTaskRuntime(promoID))
	}

	// Open browser HTML to mint launch token and promote headless -> browser.
	taskResp := doReq(t, http.MethodGet, d.BaseURL()+"/", fmt.Sprintf("counter.%s.localhost:%d", promoID, info.Port), nil, nil)
	token := taskResp.Header.Get("X-Surface-Launch-Token")
	_ = taskResp.Body.Close()

	wsCtx, wsCancel := context.WithCancel(context.Background())
	defer wsCancel()
	wsURL := fmt.Sprintf("ws://127.0.0.1:%d/__surface/rpc?token=%s&skill=counter&taskId=%s", info.Port, url.QueryEscape(token), promoID)
	conn, _, err := websocket.Dial(wsCtx, wsURL, nil)
	if err != nil {
		t.Fatalf("ws dial: %v", err)
	}
	defer conn.Close(websocket.StatusNormalClosure, "done")

	if err := conn.Write(wsCtx, websocket.MessageText, []byte(`{"type":"hello","role":"browser"}`)); err != nil {
		t.Fatalf("ws hello: %v", err)
	}

	_, raw, err := conn.Read(wsCtx)
	if err != nil {
		t.Fatalf("ws read lease_assigned: %v", err)
	}
	var assigned struct {
		Type        string         `json:"type"`
		Role        string         `json:"role"`
		Gen         int            `json:"gen"`
		HasSnapshot bool           `json:"hasSnapshot"`
		Snapshot    map[string]any `json:"snapshot"`
	}
	if err := json.Unmarshal(raw, &assigned); err != nil {
		t.Fatalf("unmarshal lease_assigned: %v", err)
	}
	if assigned.Type != "lease_assigned" || assigned.Role != "leader" || assigned.Gen != 2 || !assigned.HasSnapshot || assigned.Snapshot["n"] != float64(2) {
		t.Fatalf("unexpected promotion frame: %+v", assigned)
	}
	if d.GetTaskRuntime(promoID) != contracts.TaskRuntimeBrowser {
		t.Fatalf("expected browser runtime after promotion, got %s", d.GetTaskRuntime(promoID))
	}
}

func TestControlPlaneHTTPBatchAuditAndTraversal(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()

	makePackedSkill(t, project, "vault", map[string]any{
		"schemaVersion": 1,
		"name":          "vault",
		"version":       "0.1.0",
		"description":   "Vault skill with fs.read",
		"entry":         "./surface.ts",
		"dist":          "./dist",
		"capabilities": map[string]any{
			"host.fs.read": map[string]any{"paths": []string{"$WORKSPACE/**"}},
		},
	}, `let items = [];
window.__surface = {
  view: (route) => ({ route, title: "Vault", facts: { count: items.length }, handles: [{ name: "add", description: "Add item" }] }),
  act: (h, p) => {
    if (h !== "add") return { ok: false, status: 422, reason: "unknown handle" };
    items.push(p || "x");
    return { ok: true, summary: "added" };
  },
  dump: () => ({ items }),
  load: (s) => { if (s && Array.isArray(s.items)) items = s.items.slice(); },
};`)

	d, info := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})
	auth := map[string]string{"Authorization": "Bearer " + info.Token}

	// Path traversal on *.localhost must never leak surface.json outside dist/.
	travResp := doReq(t, http.MethodGet, d.BaseURL()+"/%2e%2e/surface.json", fmt.Sprintf("vault.p-sec.localhost:%d", info.Port), nil, nil)
	if travResp.StatusCode != 403 && travResp.StatusCode != 404 {
		t.Fatalf("path traversal: expected 403/404, got %d body=%s", travResp.StatusCode, readBodyString(t, travResp))
	}
	_ = travResp.Body.Close()

	// HTTP /__api/open -> /__api/batch -> /__api/act (409) -> /__api/close.
	openResp := decodeBodyJSON[contracts.ApiOpenTaskResponse](t, doReq(t, http.MethodPost, d.BaseURL()+"/__api/open", "", auth, map[string]any{
		"skill":      "vault",
		"headless":   true,
		"projectDir": project,
	}))
	if !strings.HasPrefix(openResp.TaskID, "vault-") || openResp.Runtime != contracts.TaskRuntimeHeadless {
		t.Fatalf("unexpected /__api/open: %+v", openResp)
	}

	batchResp := decodeBodyJSON[contracts.ApiBatchResponse](t, doReq(t, http.MethodPost, d.BaseURL()+"/__api/batch", "", auth, map[string]any{
		"steps": []map[string]any{
			{"kind": "view", "taskId": openResp.TaskID, "route": "/"},
			{"kind": "act", "taskId": openResp.TaskID, "handle": "add", "payload": "one"},
			{"kind": "act", "taskId": openResp.TaskID, "handle": "add", "payload": "two"},
		},
	}))
	if !batchResp.OK || len(batchResp.Results) != 3 || batchResp.Results[2].Gen == nil || *batchResp.Results[2].Gen != 2 {
		t.Fatalf("unexpected /__api/batch: %+v", batchResp)
	}

	conflictHTTP := doReq(t, http.MethodPost, d.BaseURL()+"/__api/act", "", auth, map[string]any{
		"taskId": openResp.TaskID,
		"handle": "add",
		"gen":    0,
	})
	if conflictHTTP.StatusCode != 409 {
		t.Fatalf("expected HTTP 409 on stale gen, got %d", conflictHTTP.StatusCode)
	}
	_ = conflictHTTP.Body.Close()

	// Audit + diagnose + audit settings.
	auditResp := decodeBodyJSON[contracts.ApiAuditResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/audit?taskId="+openResp.TaskID, "", auth, nil))
	if len(auditResp.Events) == 0 || auditResp.Report.TotalEvents != len(auditResp.Events) {
		t.Fatalf("unexpected /__api/audit: %+v", auditResp)
	}
	diagResp := decodeBodyJSON[contracts.ApiDiagnoseResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/diagnose?taskId="+openResp.TaskID, "", auth, nil))
	if diagResp.TaskID != openResp.TaskID || diagResp.Report.TotalEvents != len(auditResp.Events) {
		t.Fatalf("unexpected /__api/diagnose: %+v", diagResp)
	}

	auditPatch := decodeBodyJSON[contracts.LayeredAuditSettings](t, doReq(t, http.MethodPatch, d.BaseURL()+"/__api/audit/settings", "", auth, map[string]any{
		"enabled": false,
	}))
	if auditPatch.Effective.Enabled {
		t.Fatalf("expected audit enabled=false after PATCH")
	}

	// fs/browse + fs/discover.
	browseResp := doReq(t, http.MethodGet, d.BaseURL()+"/__api/fs/browse?path="+url.QueryEscape(project), "", auth, nil)
	if browseResp.StatusCode != 200 {
		t.Fatalf("fs/browse: status=%d", browseResp.StatusCode)
	}
	_ = browseResp.Body.Close()

	// POST /__api/shutdown gracefully stops daemon.
	shutResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/shutdown", "", auth, nil)
	if shutResp.StatusCode != 200 {
		t.Fatalf("shutdown: status=%d", shutResp.StatusCode)
	}
	_ = readBodyString(t, shutResp)

	select {
	case <-d.Done():
	case <-time.After(5 * time.Second):
		t.Fatalf("daemon did not stop after POST /__api/shutdown")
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

func TestDaemonHardeningUnbuiltDev503AndCloseWedgedVM(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()
	var logs syncBuffer

	// Unbuilt .ts skill without dist/
	tsSkillDir := filepath.Join(project, "skills", "unbuilt")
	if err := os.MkdirAll(tsSkillDir, 0o755); err != nil {
		t.Fatalf("mkdir unbuilt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(tsSkillDir, "surface.json"), []byte(`{
		"schemaVersion": 1,
		"name": "unbuilt",
		"version": "0.1.0",
		"description": "Unbuilt TS skill",
		"entry": "./surface.ts",
		"dist": "./dist"
	}`), 0o600); err != nil {
		t.Fatalf("write surface.json: %v", err)
	}
	if err := os.WriteFile(filepath.Join(tsSkillDir, "surface.ts"), []byte("const x: number = 1\n"), 0o600); err != nil {
		t.Fatalf("write surface.ts: %v", err)
	}

	// Infinite loop packed skill
	loopDist := filepath.Join(project, "skills", "loopy", "dist")
	if err := os.MkdirAll(loopDist, 0o755); err != nil {
		t.Fatalf("mkdir loopy dist: %v", err)
	}
	if err := os.WriteFile(filepath.Join(project, "skills", "loopy", "surface.json"), []byte(`{
		"schemaVersion": 1,
		"name": "loopy",
		"version": "0.1.0",
		"description": "Loop skill",
		"entry": "./surface.ts",
		"dist": "./dist"
	}`), 0o600); err != nil {
		t.Fatalf("write loopy surface.json: %v", err)
	}
	if err := os.WriteFile(filepath.Join(loopDist, "surface.js"), []byte(`
window.__surface = {
  view() { return { title: "Loopy", facts: {}, handles: [{ name: "spin", description: "spin" }] }; },
  act(h) { if (h === "spin") { while (true) {} } return { ok: true }; },
  dump() { return {}; },
  load() {}
};
`), 0o600); err != nil {
		t.Fatalf("write loopy surface.js: %v", err)
	}

	d, info := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
		HeadlessRuntime:   headless.NewQjsRuntime(headless.WithExecTimeout(8 * time.Second)),
		LogWriter:         &logs,
	})
	auth := map[string]string{"Authorization": "Bearer " + info.Token}

	// 1. Browser GET / on unbuilt dev skill returns 503 explaining dist/ needs building.
	taskResp := doReq(t, http.MethodGet, d.BaseURL()+"/", fmt.Sprintf("unbuilt.p-u1.localhost:%d", info.Port), nil, nil)
	taskBody := readBodyString(t, taskResp)
	if taskResp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 on unbuilt dev skill browser GET /, got %d body=%s", taskResp.StatusCode, taskBody)
	}
	if !strings.Contains(taskBody, "has not built dist/ yet") {
		t.Fatalf("expected helpful build message on 503, got %q", taskBody)
	}

	// 2. Headless open of unbuilt .ts skill returns clear error and logs to LogWriter.
	openBadResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/open", "", auth, map[string]any{
		"skill":    "unbuilt",
		"headless": true,
		"taskId":   "p-u2",
	})
	openBadBody := readBodyString(t, openBadResp)
	if openBadResp.StatusCode != http.StatusInternalServerError || !strings.Contains(openBadBody, "has not built dist/surface.js yet") {
		t.Fatalf("expected 500 with dist/surface.js message, got %d body=%s", openBadResp.StatusCode, openBadBody)
	}
	if !strings.Contains(logs.String(), "[babastudio]") || !strings.Contains(logs.String(), "has not built dist/surface.js yet") {
		t.Fatalf("expected structured daemon error log in LogWriter, got:\n%s", logs.String())
	}

	// 3. CloseTask unblocks and tears down a wedged infinite-loop VM cleanly without deadlocking.
	openLoopResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/open", "", auth, map[string]any{
		"skill":    "loopy",
		"headless": true,
	})
	if openLoopResp.StatusCode != http.StatusOK {
		t.Fatalf("open loopy: status=%d body=%s", openLoopResp.StatusCode, readBodyString(t, openLoopResp))
	}
	openLoop := decodeBodyJSON[contracts.ApiOpenTaskResponse](t, openLoopResp)

	actDone := make(chan int, 1)
	go func() {
		resp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/act", "", auth, map[string]any{
			"taskId": openLoop.TaskID,
			"handle": "spin",
			"gen":    0,
		})
		_ = resp.Body.Close()
		actDone <- resp.StatusCode
	}()

	// Give /__api/act a moment to acquire slot.opSem and enter the JS infinite loop.
	time.Sleep(100 * time.Millisecond)

	closeStart := time.Now()
	closeResp := doReq(t, http.MethodPost, d.BaseURL()+"/__api/close", "", auth, map[string]any{
		"taskId": openLoop.TaskID,
	})
	closeBody := readBodyString(t, closeResp)
	if closeResp.StatusCode != http.StatusOK {
		t.Fatalf("close wedged task: status=%d body=%s", closeResp.StatusCode, closeBody)
	}
	if elapsed := time.Since(closeStart); elapsed > 4*time.Second {
		t.Fatalf("CloseTask took too long on wedged VM: %s", elapsed)
	}

	select {
	case actStatus := <-actDone:
		if actStatus != http.StatusInternalServerError {
			t.Fatalf("expected wedged /__api/act to unblock with 500, got %d", actStatus)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("in-flight /__api/act did not unblock after CloseTask")
	}
}

func TestServeStudioHydratesTheWorkspaceInTheURL(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()

	d, _ := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})

	ctx := context.Background()
	proj, err := d.AddProject(ctx, contracts.ApiAddProjectRequest{Path: project, Name: "shell-ws"})
	if err != nil {
		t.Fatalf("AddProject: %v", err)
	}

	ocean := contracts.ThemeOcean
	dark := contracts.AppearanceDark
	if _, err := d.UpdateSettings(ctx, SettingsUpdateRequest{
		Layer:   contracts.LayerLocal,
		Project: proj.Slug,
		StudioSettingsPatch: contracts.StudioSettingsPatch{
			Theme: &ocean,
			Mode:  &dark,
		},
	}); err != nil {
		t.Fatalf("UpdateSettings local: %v", err)
	}

	req, err := http.NewRequest(http.MethodGet, d.BaseURL()+"/"+proj.Slug+"/settings", nil)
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

	const marker = "window.__BABASTUDIO__ = "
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
			ProjectSlug     string                             `json:"projectSlug"`
			Projects        []contracts.ApiProjectSummary      `json:"projects"`
			LayeredSettings *contracts.LayeredSettingsSnapshot `json:"layeredSettings"`
		} `json:"initial"`
	}
	if err := json.Unmarshal([]byte(rest[:endIdx]), &parsed); err != nil {
		t.Fatalf("unmarshal bootstrap JSON: %v", err)
	}
	if parsed.Settings.Theme != contracts.ThemeOcean || parsed.Settings.Mode != contracts.AppearanceDark {
		t.Fatalf("expected ocean/dark effective settings, got theme=%q mode=%q", parsed.Settings.Theme, parsed.Settings.Mode)
	}
	if parsed.Initial.ProjectSlug != proj.Slug {
		t.Fatalf("expected initial.projectSlug=%q, got %q", proj.Slug, parsed.Initial.ProjectSlug)
	}
	if len(parsed.Initial.Projects) != 1 {
		t.Fatalf("expected only the shell's own project in initial snapshot, got %d", len(parsed.Initial.Projects))
	}
	if parsed.Initial.LayeredSettings == nil || parsed.Initial.LayeredSettings.Origins[contracts.SettingKeyTheme] != contracts.OriginLocal {
		t.Fatalf("expected local origin for theme, got %+v", parsed.Initial.LayeredSettings)
	}
}

func TestStudioTabSeesOnlyItsWorkspace(t *testing.T) {
	home, projA, projB := t.TempDir(), t.TempDir(), t.TempDir()
	for dir, name := range map[string]string{projA: "alpha", projB: "beta"} {
		makePackedSkill(t, dir, name, map[string]any{
			"schemaVersion": 1, "name": name, "version": "0.1.0", "description": name,
			"entry": "./surface.ts", "dist": "./dist", "capabilities": map[string]any{},
		}, scopeSurfaceJS)
	}
	d, info := startTestDaemon(t, Options{
		Home: home, Port: intPtr(0), DefaultProjectDir: projA,
		WatchSkills: boolPtr(false), HeadlessRuntime: headless.NewQjsRuntime(),
	})
	ctx := context.Background()
	a, err := d.AddProject(ctx, contracts.ApiAddProjectRequest{Path: projA, Name: "shop"})
	if err != nil {
		t.Fatal(err)
	}
	b, err := d.AddProject(ctx, contracts.ApiAddProjectRequest{Path: projB, Name: "money"})
	if err != nil {
		t.Fatal(err)
	}
	taskA, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{Skill: "alpha", Headless: true, ProjectDir: projA})
	if err != nil {
		t.Fatal(err)
	}
	taskB, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{Skill: "beta", Headless: true, ProjectDir: projB})
	if err != nil {
		t.Fatal(err)
	}
	if want := fmt.Sprintf("http://localhost:%d/%s/tasks/%s", info.Port, a.Slug, taskA.TaskID); taskA.StudioURL != want {
		t.Fatalf("task link = %q, want %q", taskA.StudioURL, want)
	}

	type initialState struct {
		ProjectSlug      string                        `json:"projectSlug"`
		UnknownWorkspace string                        `json:"unknownWorkspace"`
		Projects         []contracts.ApiProjectSummary `json:"projects"`
		Tasks            []contracts.ApiTaskSummary    `json:"tasks"`
	}
	load := func(path string) initialState {
		t.Helper()
		body := readBodyString(t, doReq(t, http.MethodGet, d.BaseURL()+path, "", nil, nil))
		_, rest, _ := strings.Cut(body, "window.__BABASTUDIO__ = ")
		raw, _, _ := strings.Cut(rest, ";\n")
		var parsed struct {
			Initial initialState `json:"initial"`
		}
		if err := json.Unmarshal([]byte(raw), &parsed); err != nil {
			t.Fatalf("bootstrap of %s: %v", path, err)
		}
		return parsed.Initial
	}

	shell := load("/" + b.Slug + "/tasks/" + taskB.TaskID)
	if shell.ProjectSlug != b.Slug || len(shell.Projects) != 1 || len(shell.Tasks) != 1 || shell.Tasks[0].TaskID != taskB.TaskID {
		t.Fatalf("shell shows more than its workspace: %+v", shell)
	}
	if picker := load("/"); picker.ProjectSlug != "" || picker.UnknownWorkspace != "" || len(picker.Projects) != 2 || len(picker.Tasks) != 0 {
		t.Fatalf("unexpected picker: %+v", picker)
	}
	for _, path := range []string{"/typo", "/tasks/" + taskA.TaskID} {
		if got := load(path); got.ProjectSlug != "" || got.UnknownWorkspace != strings.Split(path, "/")[1] {
			t.Fatalf("%s fell back to a workspace: %+v", path, got)
		}
	}

	headers := map[string]string{"Authorization": "Bearer " + info.Token}
	listed := decodeBodyJSON[contracts.ApiTasksResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/tasks?all=1&peek=1&project="+a.Slug, "", headers, nil))
	if len(listed.Tasks) != 1 || listed.Tasks[0].TaskID != taskA.TaskID {
		t.Fatalf("task list of shop: %+v", listed.Tasks)
	}
	missing := doReq(t, http.MethodGet, d.BaseURL()+"/__api/tasks?project=typo", "", headers, nil)
	_ = missing.Body.Close()
	if missing.StatusCode != http.StatusNotFound {
		t.Fatalf("unknown workspace: status=%d, want 404", missing.StatusCode)
	}

	inA, everywhere := d.addSSEListener(absCleanPath(projA)), d.addSSEListener("")
	defer d.removeSSEListener(inA)
	defer d.removeSSEListener(everywhere)
	d.emitStudioEvent(contracts.StudioEventTasksChanged, map[string]any{"taskId": taskB.TaskID})
	d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": "alpha"})
	if first := <-inA; first.Type != contracts.StudioEventSkillsChanged {
		t.Fatalf("shop heard about money: %+v", first)
	}
	if first := <-everywhere; first.Type != contracts.StudioEventTasksChanged {
		t.Fatalf("the picker missed an event: %+v", first)
	}
}

const scopeSurfaceJS = `
let n = 0
window.__surface = {
  view: () => ({ route: "/", title: "Scope", facts: { n }, handles: [{ name: "peek", description: "quiet" }] }),
  act: () => { n += 1; return { ok: true, quiet: true } },
  dump: () => ({ n }),
  load: (s) => { n = s && s.n || 0 }
}`

func TestSuspendWorkspaceSavesQuietStateAndKeepsTasksOpen(t *testing.T) {
	home, project := t.TempDir(), t.TempDir()
	makePackedSkill(t, project, "alpha", map[string]any{
		"schemaVersion": 1, "name": "alpha", "version": "0.1.0", "description": "alpha",
		"entry": "./surface.ts", "dist": "./dist", "capabilities": map[string]any{},
	}, scopeSurfaceJS)
	d, info := startTestDaemon(t, Options{
		Home: home, Port: intPtr(0), DefaultProjectDir: project,
		WatchSkills: boolPtr(false), HeadlessRuntime: headless.NewQjsRuntime(),
	})
	ctx := context.Background()
	proj, err := d.AddProject(ctx, contracts.ApiAddProjectRequest{Path: project, Name: "shop"})
	if err != nil {
		t.Fatal(err)
	}
	opened, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{Skill: "alpha", Headless: true, ProjectDir: project})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: opened.TaskID, Handle: "peek"}); err != nil {
		t.Fatal(err)
	}

	headers := map[string]string{"Authorization": "Bearer " + info.Token}
	res := decodeBodyJSON[contracts.ApiSuspendWorkspaceResponse](t, doReq(t, http.MethodPost, d.BaseURL()+"/__api/suspend", "", headers, map[string]any{"project": proj.Slug}))
	if !res.OK || res.Saved != 1 {
		t.Fatalf("suspend: %+v", res)
	}
	saved, err := d.saves.Load(ctx, opened.TaskID)
	if err != nil || saved == nil || saved.Gen != 0 || fmt.Sprint(saved.State) != "map[n:1]" {
		t.Fatalf("quiet state was not saved: %+v err=%v", saved, err)
	}
	if _, open := d.getOpenTask(opened.TaskID); !open {
		t.Fatal("suspending closed the task")
	}
}

func TestMultiInstanceTasksResetAndUndo(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()

	makePackedSkill(t, project, "tally", map[string]any{
		"schemaVersion": 1,
		"name":          "tally",
		"version":       "0.1.0",
		"description":   "Multi-instance tally test",
		"entry":         "./surface.ts",
		"dist":          "./dist",
	}, `let n = 0;
window.__surface = {
  view: (route) => ({ route, title: "Tally " + n, facts: { n }, handles: [{ name: "inc", description: "Increment" }] }),
  act: (h) => {
    if (h !== "inc") return { ok: false, status: 422, reason: "bad" };
    n += 1;
    return { ok: true };
  },
  dump: () => ({ n }),
  load: (s) => { if (s && typeof s.n === "number") n = s.n; },
};`)

	d, _ := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})

	ctx := context.Background()

	// Open twice without explicit ID -> creates two distinct tabs
	open1, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{Skill: "tally", Headless: true, ProjectDir: project})
	if err != nil || !strings.HasPrefix(open1.TaskID, "tally-") || open1.Resumed {
		t.Fatalf("open1 = (%+v, %v), want fresh tally-* taskId", open1, err)
	}
	open2, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{Skill: "tally", Headless: true, ProjectDir: project})
	if err != nil || !strings.HasPrefix(open2.TaskID, "tally-") || open2.TaskID == open1.TaskID || open2.Resumed {
		t.Fatalf("open2 = (%+v, %v), want second distinct tally-* taskId", open2, err)
	}

	// Explicit TaskID resumes existing tab
	resumed, err := d.OpenTask(ctx, contracts.ApiOpenTaskRequest{Skill: "tally", TaskID: open1.TaskID, Headless: true, ProjectDir: project})
	if err != nil || resumed.TaskID != open1.TaskID || !resumed.Resumed {
		t.Fatalf("expected resumed open1, got (%+v, %v)", resumed, err)
	}

	// Bare skill name must be rejected with available tabs listed
	if _, err := d.PerformView(ctx, contracts.ApiViewRequest{TaskID: "tally", Route: "/", ProjectDir: project}); err == nil || !strings.Contains(err.Error(), "skill name") || !strings.Contains(err.Error(), open1.TaskID) || !strings.Contains(err.Error(), open2.TaskID) {
		t.Fatalf("expected bare skill rejection listing both tabs, got %v", err)
	}

	// Mutate tab 1 independently; tab 2 remains at n=0
	v1, err := d.PerformView(ctx, contracts.ApiViewRequest{TaskID: open1.TaskID, Route: "/", ProjectDir: project})
	if err != nil || v1.TaskID != open1.TaskID || v1.Result.View.Facts["n"] != float64(0) {
		t.Fatalf("tab1 view failed: (%+v, %v)", v1, err)
	}
	batchRes := d.PerformBatch(ctx, contracts.ApiBatchRequest{
		ProjectDir: project,
		Steps: []contracts.ApiBatchStep{
			{Kind: "act", TaskID: open1.TaskID, Handle: "inc"},
			{Kind: "act", TaskID: open1.TaskID, Handle: "inc"},
		},
	})
	if !batchRes.OK || len(batchRes.Results) != 2 || *batchRes.Results[1].Gen != 2 {
		t.Fatalf("tab1 batch failed: %+v", batchRes)
	}

	// Advance tab 1 to n=3, gen=3 then reset -> keeps n=3, advances gen=4, resets n=0; tab 2 stays untouched
	if _, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: open1.TaskID, Handle: "inc", Gen: 2, ProjectDir: project}); err != nil {
		t.Fatalf("PerformAct inc to 3: %v", err)
	}
	resetRes, err := d.ResetTask(ctx, open1.TaskID, contracts.ApiResetTaskRequest{ProjectDir: project})
	if err != nil || !resetRes.OK || resetRes.Gen != 4 || !resetRes.CanUndo {
		t.Fatalf("ResetTask failed: (%+v, %v)", resetRes, err)
	}

	// Stale gen=3 after reset must yield 409 Conflict
	staleAfterReset, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: open1.TaskID, Handle: "inc", Gen: 3, ProjectDir: project})
	if err != nil || staleAfterReset.Status != 409 || staleAfterReset.CurrentGen != 4 {
		t.Fatalf("expected 409 with currentGen=4 after reset, got (%+v, %v)", staleAfterReset, err)
	}

	vClean, err := d.PerformView(ctx, contracts.ApiViewRequest{TaskID: open1.TaskID, Route: "/", Full: true, ProjectDir: project})
	if err != nil || vClean.Result.View.Facts["n"] != float64(0) {
		t.Fatalf("expected n=0 after reset, got (%+v, %v)", vClean, err)
	}
	vTab2, err := d.PerformView(ctx, contracts.ApiViewRequest{TaskID: open2.TaskID, Route: "/", Full: true, ProjectDir: project})
	if err != nil || vTab2.Result.View.Facts["n"] != float64(0) || vTab2.Result.Gen != 0 {
		t.Fatalf("expected tab2 untouched at gen=0,n=0, got (%+v, %v)", vTab2, err)
	}

	value := func(gen int, n float64, when string) {
		t.Helper()
		v, err := d.PerformView(ctx, contracts.ApiViewRequest{TaskID: open1.TaskID, Route: "/", Full: true, ProjectDir: project})
		if err != nil || v.Result.View.Facts["n"] != n || v.Result.Gen != gen {
			t.Fatalf("%s: want n=%v at gen %d, got (%+v, %v)", when, n, gen, v.Result, err)
		}
	}
	reset := func() contracts.ApiResetTaskResponse {
		t.Helper()
		res, err := d.ResetTask(ctx, open1.TaskID, contracts.ApiResetTaskRequest{ProjectDir: project})
		if err != nil {
			t.Fatalf("ResetTask: %v", err)
		}
		return res
	}
	undo := func() contracts.ApiUndoResetResponse {
		t.Helper()
		res, err := d.UndoReset(ctx, open1.TaskID, contracts.ApiUndoResetRequest{ProjectDir: project})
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
	if _, err := d.UndoReset(ctx, open1.TaskID, contracts.ApiUndoResetRequest{ProjectDir: project}); err == nil || !strings.Contains(err.Error(), "no reset to undo") {
		t.Fatalf("expected an undo with nothing kept to be refused, got %v", err)
	}

	// Work done after a reset takes the place of what the undo brings back
	afterReset := reset()
	if _, err := d.PerformAct(ctx, contracts.ApiActRequest{TaskID: open1.TaskID, Handle: "inc", Gen: afterReset.Gen, ProjectDir: project}); err != nil {
		t.Fatalf("PerformAct after reset: %v", err)
	}
	back := undo()
	if !back.CanUndo {
		t.Fatalf("undo = %+v, want the newer work kept", back)
	}
	value(back.Gen, 3, "after undo over newer work")
	newer := undo()
	value(newer.Gen, 1, "after undoing the undo")

	// A reset right after an undo keeps the work it clears, and deleting the task clears what was kept
	reset()
	last := undo()
	value(last.Gen, 1, "after reset and undo of undone work")
	reset()
	undo()

	// Verify handleStateFlush is suppressed while slot.reloading == true
	slot := d.getSlot(open1.TaskID)
	slot.mu.Lock()
	slot.reloading = true
	slot.mu.Unlock()
	d.handleStateFlush(wsSocketData{TaskID: open1.TaskID, Skill: "tally", ProjectDir: project}, json.RawMessage(`{"n":999}`))
	slot.mu.Lock()
	slot.reloading = false
	slot.mu.Unlock()
	savedNow, err := d.saves.Load(ctx, open1.TaskID)
	if err != nil || savedNow == nil {
		t.Fatalf("expected save envelope present, got (%+v, %v)", savedNow, err)
	}
	if m, ok := savedNow.State.(map[string]any); !ok || m["n"] != float64(1) {
		t.Fatalf("expected suppressed flush to keep n=1, got %+v", savedNow.State)
	}

	reset()
	if _, err := d.DeleteTask(ctx, open1.TaskID); err != nil {
		t.Fatalf("DeleteTask: %v", err)
	}
	if kept, err := d.resets.Load(ctx, open1.TaskID); err != nil || kept != nil {
		t.Fatalf("expected no kept state after delete, got (%+v, %v)", kept, err)
	}
}

// A reset task has no checkpoint, so a new daemon must take its generation from what the reset kept.
func TestUndoResetAfterDaemonRestart(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()
	makePackedSkill(t, project, "tally", map[string]any{
		"schemaVersion": 1, "name": "tally", "version": "0.1.0", "description": "t", "entry": "./surface.ts", "dist": "./dist",
	}, `let n = 0;
window.__surface = {
  view: (route) => ({ route, title: "Tally", facts: { n }, handles: [{ name: "inc", description: "Increment" }] }),
  act: () => { n += 1; return { ok: true }; },
  dump: () => ({ n }),
  load: (s) => { if (s && typeof s.n === "number") n = s.n; },
};`)
	opts := Options{Home: home, Port: intPtr(0), DefaultProjectDir: project, WatchSkills: boolPtr(false)}
	ctx := context.Background()

	first, _ := startTestDaemon(t, opts)
	opened, err := first.OpenTask(ctx, contracts.ApiOpenTaskRequest{Skill: "tally", Headless: true, ProjectDir: project})
	if err != nil {
		t.Fatalf("OpenTask: %v", err)
	}
	for gen := range 2 {
		if _, err := first.PerformAct(ctx, contracts.ApiActRequest{TaskID: opened.TaskID, Handle: "inc", Gen: gen, ProjectDir: project}); err != nil {
			t.Fatalf("PerformAct: %v", err)
		}
	}
	if res, err := first.ResetTask(ctx, opened.TaskID, contracts.ApiResetTaskRequest{ProjectDir: project}); err != nil || res.Gen != 3 {
		t.Fatalf("ResetTask = (%+v, %v), want gen 3", res, err)
	}
	if err := first.Stop(ctx); err != nil {
		t.Fatalf("Stop: %v", err)
	}

	second, _ := startTestDaemon(t, opts)
	if again, err := second.ResetTask(ctx, opened.TaskID, contracts.ApiResetTaskRequest{ProjectDir: project}); err != nil || !again.CanUndo || again.Gen != 4 {
		t.Fatalf("reset after restart = (%+v, %v), want gen 4 and an undo", again, err)
	}
	if _, err := second.UndoReset(ctx, opened.TaskID, contracts.ApiUndoResetRequest{ProjectDir: project}); err != nil {
		t.Fatalf("UndoReset after restart: %v", err)
	}
	view, err := second.PerformView(ctx, contracts.ApiViewRequest{TaskID: opened.TaskID, Route: "/", Full: true, ProjectDir: project})
	if err != nil || view.Result.View.Facts["n"] != float64(2) {
		t.Fatalf("expected n=2 back after the restart, got (%+v, %v)", view.Result, err)
	}
}

func TestSkillAuditFilterAndSettingsViewWS(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()

	alphaDir := makePackedSkill(t, project, "alpha", map[string]any{
		"schemaVersion": 1,
		"name":          "alpha",
		"version":       "0.1.0",
		"description":   "Alpha skill with settings",
		"entry":         "./surface.ts",
		"ui":            "./ui/index.tsx",
		"settings":      true,
		"dist":          "./dist",
	}, `window.__surface = { view: (r) => ({ route: r, title: "Alpha", facts: {}, handles: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} };`)
	writeFile(t, filepath.Join(alphaDir, "ui", "index.tsx"), []byte("// stub ui\n"))

	makePackedSkill(t, project, "beta", map[string]any{
		"schemaVersion": 1,
		"name":          "beta",
		"version":       "0.1.0",
		"description":   "Beta skill without settings",
		"entry":         "./surface.ts",
		"dist":          "./dist",
	}, `window.__surface = { view: (r) => ({ route: r, title: "Beta", facts: {}, handles: [] }), act: () => ({ ok: true }), dump: () => ({}), load: () => {} };`)

	d, info := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})

	ctx := context.Background()
	auth := map[string]string{"Authorization": "Bearer " + info.Token}

	proj, err := d.AddProject(ctx, contracts.ApiAddProjectRequest{Path: project, Name: "facets"})
	if err != nil {
		t.Fatalf("AddProject: %v", err)
	}

	// Verify hasSettings flag in /__api/skills
	skillsResp := decodeBodyJSON[contracts.ApiSkillsResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/skills?scope=project&project="+url.QueryEscape(proj.Slug), "", auth, nil))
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
		TS: nowISO(), TaskID: "alpha-1111", Skill: "alpha", Actor: contracts.AuditActorAgent,
		ProjectDir: project, Scope: "project", Kind: contracts.AuditKindView, Route: "/", Gen: 0,
	}); err != nil {
		t.Fatalf("appendAudit alpha: %v", err)
	}
	if err := d.appendAudit(ctx, contracts.AuditEvent{
		TS: nowISO(), TaskID: "beta-2222", Skill: "beta", Actor: contracts.AuditActorAgent,
		ProjectDir: project, Scope: "project", Kind: contracts.AuditKindView, Route: "/", Gen: 0,
	}); err != nil {
		t.Fatalf("appendAudit beta: %v", err)
	}
	auditResp := decodeBodyJSON[contracts.ApiAuditResponse](t, doReq(t, http.MethodGet, d.BaseURL()+"/__api/audit?scope=project&project="+url.QueryEscape(proj.Slug)+"&skill=alpha", "", auth, nil))
	if auditResp.Skill != "alpha" || len(auditResp.Events) != 1 || auditResp.Events[0].Skill != "alpha" {
		t.Fatalf("expected 1 alpha event in filtered audit, got %+v", auditResp)
	}

	// REST GET/PATCH/reset on /__api/skills/alpha/settings
	patched := decodeBodyJSON[contracts.LayeredSkillSettingsSnapshot](t, doReq(t, http.MethodPatch, d.BaseURL()+"/__api/skills/alpha/settings", "", auth, map[string]any{
		"layer":   "user",
		"project": proj.Slug,
		"values":  map[string]any{"defaultBase": "main", "expandTrace": false},
	}))
	if patched.Effective["defaultBase"] != "main" || patched.Origins["defaultBase"] != contracts.OriginUser {
		t.Fatalf("unexpected user skill settings snapshot: %+v", patched)
	}

	// Serve settings iframe — must NOT create a task slot or save file
	settingsHost := fmt.Sprintf("alpha.baba-settings.localhost:%d", info.Port)
	settingsHTMLResp := doReq(t, http.MethodGet, d.BaseURL()+"/?__view=settings&__project="+url.QueryEscape(proj.Slug), settingsHost, nil, nil)
	settingsToken := settingsHTMLResp.Header.Get("X-Surface-Launch-Token")
	settingsHTML := readBodyString(t, settingsHTMLResp)
	if settingsHTMLResp.StatusCode != http.StatusOK || settingsToken == "" {
		t.Fatalf("settings HTML failed: status=%d token=%q", settingsHTMLResp.StatusCode, settingsToken)
	}
	if !strings.Contains(settingsHTML, `"view":"settings"`) {
		t.Fatalf("expected bootstrap view=settings in HTML")
	}
	if d.getSlot("baba-settings") != nil {
		t.Fatalf("settings view must not register a task slot")
	}
	if saved, _ := d.saves.Load(ctx, "baba-settings"); saved != nil {
		t.Fatalf("settings view must not create a save file")
	}

	// Open a regular browser WS client on alpha tab and a settings WS client
	tabHost := fmt.Sprintf("alpha.alpha-tab1.localhost:%d", info.Port)
	tabHTMLResp := doReq(t, http.MethodGet, d.BaseURL()+"/", tabHost, nil, nil)
	tabToken := tabHTMLResp.Header.Get("X-Surface-Launch-Token")
	_ = tabHTMLResp.Body.Close()

	wsCtx, wsCancel := context.WithCancel(context.Background())
	defer wsCancel()

	tabConn, _, err := websocket.Dial(wsCtx, fmt.Sprintf("ws://127.0.0.1:%d/__surface/rpc?token=%s&skill=alpha&taskId=alpha-tab1", info.Port, url.QueryEscape(tabToken)), nil)
	if err != nil {
		t.Fatalf("tab ws dial: %v", err)
	}
	defer tabConn.Close(websocket.StatusNormalClosure, "done")
	if err := tabConn.Write(wsCtx, websocket.MessageText, []byte(`{"type":"hello","role":"browser"}`)); err != nil {
		t.Fatalf("tab ws hello: %v", err)
	}

	settingsConn, _, err := websocket.Dial(wsCtx, fmt.Sprintf("ws://127.0.0.1:%d/__surface/rpc?token=%s&skill=alpha&taskId=baba-settings", info.Port, url.QueryEscape(settingsToken)), nil)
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

	// Patch local layer over settings WS -> propagates skill_settings_push to open browser tab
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

	// Reset local layer via REST -> effective reverts to user value (false)
	afterReset := decodeBodyJSON[contracts.LayeredSkillSettingsSnapshot](t, doReq(t, http.MethodPatch, d.BaseURL()+"/__api/skills/alpha/settings", "", auth, map[string]any{
		"layer":   "local",
		"project": proj.Slug,
		"reset":   true,
	}))
	if afterReset.Effective["expandTrace"] != false || afterReset.Origins["expandTrace"] != contracts.OriginUser {
		t.Fatalf("expected expandTrace reset to user false, got %+v", afterReset)
	}
}

func TestOpenTasksPersistAcrossDaemonRestart(t *testing.T) {
	home := t.TempDir()
	project := t.TempDir()

	makePackedSkill(t, project, "tally", map[string]any{
		"schemaVersion": 1,
		"name":          "tally",
		"version":       "0.1.0",
		"description":   "Restart persistence tally",
		"entry":         "./surface.ts",
		"dist":          "./dist",
	}, `let n = 0;
window.__surface = {
  view: (route) => ({ route, title: "Tally " + n, facts: { n }, handles: [{ name: "inc", description: "Increment" }] }),
  act: (h) => {
    if (h !== "inc") return { ok: false, status: 422, reason: "bad handle" };
    n += 1;
    return { ok: true, summary: "n=" + n };
  },
  dump: () => ({ n }),
  load: (s) => { if (s && typeof s.n === "number") n = s.n; },
};`)

	ctx := context.Background()
	d1 := New(Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})
	if _, err := d1.Start(ctx); err != nil {
		t.Fatalf("d1.Start: %v", err)
	}
	if _, err := d1.AddProject(ctx, contracts.ApiAddProjectRequest{Path: project}); err != nil {
		t.Fatalf("AddProject: %v", err)
	}

	// Open two tasks: one mutated (saved checkpoint) and one untouched (gen 0, no save file yet).
	t1, err := d1.OpenTask(ctx, contracts.ApiOpenTaskRequest{Skill: "tally", Headless: true, ProjectDir: project})
	if err != nil {
		t.Fatalf("OpenTask t1: %v", err)
	}
	if _, err := d1.PerformAct(ctx, contracts.ApiActRequest{TaskID: t1.TaskID, Handle: "inc", Gen: 0, ProjectDir: project}); err != nil {
		t.Fatalf("PerformAct t1: %v", err)
	}
	t2, err := d1.OpenTask(ctx, contracts.ApiOpenTaskRequest{Skill: "tally", ProjectDir: project})
	if err != nil {
		t.Fatalf("OpenTask t2: %v", err)
	}

	if err := d1.Stop(ctx); err != nil {
		t.Fatalf("d1.Stop: %v", err)
	}

	// Restart daemon on the same SURFACE_HOME.
	d2, _ := startTestDaemon(t, Options{
		Home:              home,
		Port:              intPtr(0),
		DefaultProjectDir: project,
		WatchSkills:       boolPtr(false),
	})

	listed, err := d2.ListTasks(ctx, true, false)
	if err != nil {
		t.Fatalf("d2.ListTasks: %v", err)
	}
	byID := map[string]contracts.ApiTaskSummary{}
	for _, item := range listed.Tasks {
		byID[item.TaskID] = item
	}
	r1, ok1 := byID[t1.TaskID]
	r2, ok2 := byID[t2.TaskID]
	if !ok1 || !r1.Open || r1.Gen != 1 || !r1.HasSave {
		t.Fatalf("expected restored open saved t1, got ok=%v %+v", ok1, r1)
	}
	if !ok2 || !r2.Open || r2.Gen != 0 || r2.HasSave {
		t.Fatalf("expected restored open unsaved t2, got ok=%v %+v", ok2, r2)
	}

	projs, err := d2.ListProjects(ctx)
	if err != nil {
		t.Fatalf("d2.ListProjects: %v", err)
	}
	foundProj := false
	for _, p := range projs.Projects {
		if p.Path == project {
			foundProj = true
			if p.OpenTasks != 2 {
				t.Fatalf("expected OpenTasks=2 after restart, got %d", p.OpenTasks)
			}
		}
	}
	if !foundProj {
		t.Fatalf("project %q not found in ListProjects", project)
	}

	// Explicitly closing both tasks removes them from open-tasks.json.
	if _, err := d2.CloseTask(ctx, contracts.ApiCloseTaskRequest{TaskID: t1.TaskID}); err != nil {
		t.Fatalf("CloseTask t1: %v", err)
	}
	if _, err := d2.CloseTask(ctx, contracts.ApiCloseTaskRequest{TaskID: t2.TaskID}); err != nil {
		t.Fatalf("CloseTask t2: %v", err)
	}
	afterClose, err := d2.ListTasks(ctx, true, false)
	if err != nil {
		t.Fatalf("d2.ListTasks after close: %v", err)
	}
	for _, item := range afterClose.Tasks {
		if item.Open {
			t.Fatalf("expected no open tasks after explicit close, found %+v", item)
		}
		if item.TaskID == t2.TaskID {
			t.Fatalf("expected unsaved closed task t2 to vanish, found %+v", item)
		}
	}
}
