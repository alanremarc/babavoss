// Tests the layers of settings and how open pages hear of a change.
package voss

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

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
	}, `window.__baba = { form: "test/1", view: (r) => ({ route: r, title: "Themed", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => ({}), boot: () => {} };`)

	v, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})

	// Fetch baba HTML to obtain launch token and verify applyAppearance shim.
	babaResp := doReq(t, http.MethodGet, baseURL(v)+"/", fmt.Sprintf("themed.p-th1.localhost:%d", info.Port), nil, nil)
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
	patchResp := doReq(t, http.MethodPatch, baseURL(v)+"/__api/settings", "", authHeaders, map[string]any{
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
	nextResp := doReq(t, http.MethodGet, baseURL(v)+"/", fmt.Sprintf("themed.p-th2.localhost:%d", info.Port), nil, nil)
	nextHTML := readBodyString(t, nextResp)
	if !strings.Contains(nextHTML, `"theme":"ocean"`) || !strings.Contains(nextHTML, `"side":"right"`) {
		t.Fatalf("next HTML missing persisted theme settings")
	}

	// POST /__api/settings/preview pushes live appearance_push without writing settings.json.
	previewResp := doReq(t, http.MethodPost, baseURL(v)+"/__api/settings/preview", "", authHeaders, map[string]any{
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

	persisted, err := v.studioSettings(context.Background(), "")
	if err != nil {
		t.Fatalf("GetSettings: %v", err)
	}
	if persisted.Theme != contracts.ThemeOcean || persisted.Hue != 235 {
		t.Fatalf("preview mutated persisted settings: %+v", persisted)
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
	}, `window.__baba = { form: "test/1", view: (r) => ({ route: r, title: "Alpha", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => ({}), boot: () => {} };`)
	writeFile(t, filepath.Join(alphaDir, "ui", "index.tsx"), []byte("// stub ui\n"))

	makeSkill(t, home, "beta", map[string]any{
		"schemaVersion": 1,
		"name":          "beta",
		"version":       "0.1.0",
		"description":   "Beta skill without settings",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, `window.__baba = { form: "test/1", view: (r) => ({ route: r, title: "Beta", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => ({}), boot: () => {} };`)

	v, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})

	ctx := context.Background()
	auth := map[string]string{"Authorization": "Bearer " + info.Token}

	added, err := v.addHome(ctx, contracts.ApiAddHomeRequest{Path: home, Name: "facets"})
	if err != nil {
		t.Fatalf("AddHome: %v", err)
	}

	// Verify hasSettings flag in /__api/skills
	skillsResp := decodeBodyJSON[contracts.ApiSkillsResponse](t, doReq(t, http.MethodGet, baseURL(v)+"/__api/skills?scope=home&home="+url.QueryEscape(added.Slug), "", auth, nil))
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
	if err := v.appendAudit(ctx, contracts.AuditEvent{
		TS: nowISO(), BabaID: "alpha-1111", Skill: "alpha", Actor: contracts.AuditActorAgent,
		HomeDir: home, Scope: "home", Kind: contracts.AuditKindView, Route: "/", Gen: 0,
	}); err != nil {
		t.Fatalf("appendAudit alpha: %v", err)
	}
	if err := v.appendAudit(ctx, contracts.AuditEvent{
		TS: nowISO(), BabaID: "beta-2222", Skill: "beta", Actor: contracts.AuditActorAgent,
		HomeDir: home, Scope: "home", Kind: contracts.AuditKindView, Route: "/", Gen: 0,
	}); err != nil {
		t.Fatalf("appendAudit beta: %v", err)
	}
	auditResp := decodeBodyJSON[contracts.ApiAuditResponse](t, doReq(t, http.MethodGet, baseURL(v)+"/__api/audit?scope=home&home="+url.QueryEscape(added.Slug)+"&skill=alpha", "", auth, nil))
	if auditResp.Skill != "alpha" || len(auditResp.Events) != 1 || auditResp.Events[0].Skill != "alpha" {
		t.Fatalf("expected 1 alpha event in filtered audit, got %+v", auditResp)
	}

	person, err := v.changeSkillSettings(ctx, "alpha", home, contracts.ScreenToVoss{
		Layer: contracts.LayerPerson, Values: map[string]any{"defaultBase": "main", "expandTrace": false},
	})
	if err != nil {
		t.Fatalf("changeSkillSettings: %v", err)
	}
	if person.Effective["defaultBase"] != "main" || person.Origins["defaultBase"] != contracts.OriginPerson {
		t.Fatalf("unexpected settings of the person: %+v", person)
	}

	// Serve settings iframe — must NOT create a baba slot or save file
	settingsHost := fmt.Sprintf("alpha.baba-settings.localhost:%d", info.Port)
	settingsHTMLResp := doReq(t, http.MethodGet, baseURL(v)+"/?__page=settings&__home="+url.QueryEscape(added.Slug), settingsHost, nil, nil)
	settingsToken := settingsHTMLResp.Header.Get("X-Baba-Token")
	settingsHTML := readBodyString(t, settingsHTMLResp)
	if settingsHTMLResp.StatusCode != http.StatusOK || settingsToken == "" {
		t.Fatalf("settings HTML failed: status=%d token=%q", settingsHTMLResp.StatusCode, settingsToken)
	}
	if !strings.Contains(settingsHTML, `"page":"settings"`) {
		t.Fatalf("expected the page script to say settings in HTML")
	}
	if v.liveBaba("baba-settings") != nil {
		t.Fatalf("settings page must not register a baba slot")
	}
	if saved, _ := v.saves.Load(ctx, "baba-settings"); saved != nil {
		t.Fatalf("settings page must not create a save file")
	}

	// Connect a screen of a baba and a settings page
	tabHost := fmt.Sprintf("alpha.alpha-tab1.localhost:%d", info.Port)
	tabHTMLResp := doReq(t, http.MethodGet, baseURL(v)+"/", tabHost, nil, nil)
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
	afterReset, err := v.changeSkillSettings(ctx, "alpha", home, contracts.ScreenToVoss{Layer: contracts.LayerLocal, Reset: true})
	if err != nil {
		t.Fatalf("reset the local layer: %v", err)
	}
	if afterReset.Effective["expandTrace"] != false || afterReset.Origins["expandTrace"] != contracts.OriginPerson {
		t.Fatalf("expected the person's expandTrace=false back, got %+v", afterReset)
	}
}
