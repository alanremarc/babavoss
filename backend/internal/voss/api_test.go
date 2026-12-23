// Tests the API: who may ask, what the routes answer, and batches.
package voss

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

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
  form: "test/1",
  view: (route) => ({ route, title: "Vault", facts: { count: items.length }, actions: [{ name: "add", description: "Add item" }] }),
  act: (h, p) => {
    if (h !== "add") return { ok: false, status: 422, reason: "unknown action" };
    items.push(p || "x");
    return { ok: true, summary: "added" };
  },
  dump: () => ({ items }),
  boot: (found) => { const s = found?.body; if (s && Array.isArray(s.items)) items = s.items.slice(); },
};`)

	v, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})
	auth := map[string]string{"Authorization": "Bearer " + info.Token}

	// Path traversal on *.localhost must never leak blueprint.json outside dist/.
	travResp := doReq(t, http.MethodGet, baseURL(v)+"/%2e%2e/blueprint.json", fmt.Sprintf("vault.p-sec.localhost:%d", info.Port), nil, nil)
	if travResp.StatusCode != 403 && travResp.StatusCode != 404 {
		t.Fatalf("path traversal: expected 403/404, got %d body=%s", travResp.StatusCode, readBodyString(t, travResp))
	}
	_ = travResp.Body.Close()

	// Over HTTP: open -> batch -> act with an old gen (409).
	openResp := decodeBodyJSON[contracts.ApiOpenBabaResponse](t, doReq(t, http.MethodPost, baseURL(v)+"/__api/babas", "", auth, map[string]any{
		"skill":   "vault",
		"homeDir": home,
	}))
	if !strings.HasPrefix(openResp.BabaID, "vault-") || openResp.Status != contracts.BabaAwake {
		t.Fatalf("unexpected answer to open: %+v", openResp)
	}

	batchResp := decodeBodyJSON[contracts.ApiBatchResponse](t, doReq(t, http.MethodPost, baseURL(v)+"/__api/batch", "", auth, map[string]any{
		"steps": []map[string]any{
			{"kind": "view", "babaId": openResp.BabaID, "route": "/"},
			{"kind": "act", "babaId": openResp.BabaID, "action": "add", "payload": "one"},
			{"kind": "act", "babaId": openResp.BabaID, "action": "add", "payload": "two"},
		},
	}))
	if !batchResp.OK || len(batchResp.Results) != 3 || batchResp.Results[2].Gen == nil || *batchResp.Results[2].Gen != 2 {
		t.Fatalf("unexpected /__api/batch: %+v", batchResp)
	}

	conflictHTTP := doReq(t, http.MethodPost, baseURL(v)+"/__api/act", "", auth, map[string]any{
		"babaId": openResp.BabaID,
		"action": "add",
		"gen":    0,
	})
	if conflictHTTP.StatusCode != 409 {
		t.Fatalf("expected HTTP 409 on stale gen, got %d", conflictHTTP.StatusCode)
	}
	_ = conflictHTTP.Body.Close()

	// Audit + diagnose + audit settings.
	auditResp := decodeBodyJSON[contracts.ApiAuditResponse](t, doReq(t, http.MethodGet, baseURL(v)+"/__api/audit?babaId="+openResp.BabaID, "", auth, nil))
	if len(auditResp.Events) == 0 || auditResp.Report.TotalEvents != len(auditResp.Events) {
		t.Fatalf("unexpected /__api/audit: %+v", auditResp)
	}
	diagResp := decodeBodyJSON[contracts.ApiDiagnoseResponse](t, doReq(t, http.MethodGet, baseURL(v)+"/__api/diagnose?babaId="+openResp.BabaID, "", auth, nil))
	if diagResp.BabaID != openResp.BabaID || diagResp.Report.TotalEvents != len(auditResp.Events) {
		t.Fatalf("unexpected /__api/diagnose: %+v", diagResp)
	}

	auditPatch := decodeBodyJSON[contracts.LayeredAuditSettings](t, doReq(t, http.MethodPatch, baseURL(v)+"/__api/audit/settings", "", auth, map[string]any{
		"enabled": false,
	}))
	if auditPatch.Effective.Enabled {
		t.Fatalf("expected audit enabled=false after PATCH")
	}

	// fs/browse + fs/discover.
	browseResp := doReq(t, http.MethodGet, baseURL(v)+"/__api/fs/browse?path="+url.QueryEscape(home), "", auth, nil)
	if browseResp.StatusCode != 200 {
		t.Fatalf("fs/browse: status=%d", browseResp.StatusCode)
	}
	_ = browseResp.Body.Close()

	// POST /__api/shutdown gracefully stops voss.
	shutResp := doReq(t, http.MethodPost, baseURL(v)+"/__api/shutdown", "", auth, nil)
	if shutResp.StatusCode != 200 {
		t.Fatalf("shutdown: status=%d", shutResp.StatusCode)
	}
	_ = readBodyString(t, shutResp)

	select {
	case <-v.done:
	case <-time.After(5 * time.Second):
		t.Fatalf("voss did not stop after POST /__api/shutdown")
	}
}

func TestABatchStepNeedsABaba(t *testing.T) {
	b := newCounterBench(t)
	for _, kind := range []string{"view", "act"} {
		status, body := b.api(b.info, http.MethodPost, "/__api/batch", map[string]any{"steps": []any{map[string]any{"kind": kind, "action": "inc"}}})
		var res contracts.ApiBatchResponse
		if err := json.Unmarshal([]byte(body), &res); err != nil || status != 200 || res.OK || len(res.Results) != 1 {
			t.Fatalf("%s: %d %s", kind, status, body)
		}
		if step := res.Results[0]; step.Status != 400 || step.Error == nil || step.Error.Code != contracts.E_INVALID_REQUEST {
			t.Fatalf("%s without a babaId: %s", kind, body)
		}
	}
}

func TestUnknownRoutes(t *testing.T) {
	b := newCounterBench(t)
	for _, ask := range []struct{ method, path string }{
		{"GET", "/__api/nothing"},
		{"POST", "/__api/status"},
		{"DELETE", "/__api/homes"},
		{"HEAD", "/__api/status"},
		{"GET", "/__api//status"},
		{"GET", "/__api/status/"},
		{"POST", "/__api/babas/some-baba/explode"},
	} {
		if status, body := b.api(b.info, ask.method, ask.path, nil); status != 404 || (ask.method != "HEAD" && !strings.Contains(body, "unknown api route")) {
			t.Errorf("%s %s = %d %s", ask.method, ask.path, status, body)
		}
	}
	if status, body := b.api(b.info, "POST", "/__api/babas//close", nil); status != 400 || !strings.Contains(body, "missing babaId") {
		t.Errorf("a close without a baba = %d %s", status, body)
	}
}
