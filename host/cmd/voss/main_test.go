// End-to-end authentication, pin and storage checks for the Voss composition.
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	web "github.com/alanremarc/babavoss/host/internal/adapters/inbound/player"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/local"
	"github.com/alanremarc/babavoss/host/internal/app/player"
	"github.com/alanremarc/babavoss/hud"
)

func TestPrivateBrowser(t *testing.T) {
	root := filepath.Join(t.TempDir(), "sample")
	for _, dir := range []string{"skills/work/babas/list", "skills/work/babas/elsewhere"} {
		if err := os.MkdirAll(filepath.Join(root, dir), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(root, dir, "index.html"), []byte("app"), 0600); err != nil {
			t.Fatal(err)
		}
	}
	apps, e := local.Discover(root, filepath.Join(root, "private"))
	if e != nil {
		t.Fatal(e)
	}
	db, e := local.Open(filepath.Join(root, "voss.sqlite"))
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	p := &player.Player{Applications: apps, Data: db, Version: "1.0.0+dev"}
	h := web.Handler(p, hud.Files, url.URL{Scheme: "http", Host: "example.com"}, "private", (&player.Access{Store: db}).At(""), nil)
	for route, want := range map[string]int{
		"/": 200, "/settings": 200, "/personal": 200, "/sample": 200,
		"/sample/list?q=a&q=b": 200, "/sample/work/list": 404,
		"/_/api/run": 401, "/_/sdk.js": 200, "/_/not-a-baba": 404,
	} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", "http://example.com"+route, nil))
		if w.Code != want {
			t.Fatalf("%s: got %d, want %d", route, w.Code, want)
		}
	}
	call := func(raw string, auth bool, origin string, want int) string {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, "http://example.com/_/api/run", strings.NewReader(raw))
		r.Header.Set("X-Voss", "1")
		if auth {
			r.Header.Set("Authorization", "Bearer private")
		}
		if origin != "" {
			r.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("expected %d, received %d %s", want, w.Code, w.Body.String())
		}
		return strings.TrimSpace(w.Body.String())
	}
	call(`{"op":"projectFolder","url":"/sample"}`, false, "", 401)
	call(`{"op":"projectFolder","url":"/sample/list"}`, true, "", 400)
	call(`{"op":"projectFolder","url":"/missing"}`, true, "", 400)
	call(`{"op":"projectFolder","url":"/sample@missing"}`, true, "", 400)
	call(`{"op":"resource","url":"/sample/list","name":"projectFolder"}`, true, "", 400)
	var folder string
	resolved, err := filepath.EvalSymlinks(root)
	selected := call(`{"op":"projectFolder","url":"/sample"}`, true, "", 200)
	if err != nil || json.Unmarshal([]byte(selected), &folder) != nil || folder != resolved {
		t.Fatal(selected, err)
	}
	call(`{"op":"chooseProject","url":"/"}`, false, "", 401)
	call(`{"op":"addProject","url":"/","value":{"name":"other","folder":"/tmp"}}`, true, "", 400)
	call(`{"op":"addProject","url":"/personal/home","value":{"name":"other","selection":"x"}}`, true, "", 400)
	call(`{"op":"resource","url":"/","name":"updates"}`, false, "", 401)
	call(`{"op":"resource","url":"/","name":"environment"}`, false, "", 401)
	if got := call(`{"op":"resource","url":"/settings","name":"version"}`, true, "", 200); got != `"1.0.0+dev"` {
		t.Fatal(got)
	}
	call(`{"op":"pin","url":"/","title":"Home"}`, true, "", 200)
	call(`{"op":"pin","url":"/settings","title":"Settings"}`, true, "", 200)
	call(`{"op":"pin","url":"/settings","previous":"/settings","title":"Updates"}`, true, "", 200)
	call(`{"op":"pin","url":"/","previous":"/settings","title":"Home"}`, true, "", 400)
	call(`{"op":"pin","url":"/sample/other","title":"Bad"}`, true, "", 400)
	call(`{"op":"resource","url":"/","name":"save"}`, true, "", 400)
	call(`{"op":"resource","url":"/personal/home","name":"environment"}`, true, "", 400)
	call(`{"op":"resource","url":"/sample/home","name":"version"}`, true, "", 400)
	body := call(`{"op":"resource","url":"/","name":"environment"}`, true, "", 200)
	if !strings.Contains(body, "Updates") || strings.Contains(body, root) || strings.Contains(body, "src") {
		t.Fatal(body)
	}
	call(`{"op":"unpin","url":"/settings"}`, true, "", 200)
	call(`{"op":"unpin","url":"/"}`, true, "", 200)
	call(`{"op":"library"}`, false, "", 401)
	call(`{"op":"library"}`, true, "null", 403)
	call(`{"op":"library"}`, true, "https://other.invalid", 403)
	call(`{"op":"pin","url":"//other.invalid/path"}`, true, "", 400)
	call(`{"op":"pin","url":"/sample/list?q=a&q=b","title":"Compare"}`, true, "", 200)
	call(`{"op":"storage.set","url":"/sample/list","name":"pref","value":"compact"}`, true, "", 200)
	if call(`{"op":"storage.get","url":"/sample/elsewhere","name":"pref"}`, true, "", 200) != "null" {
		t.Fatal("preference crossed scopes")
	}
	body = call(`{"op":"library"}`, true, "", 200)
	if !json.Valid([]byte(body)) || !strings.Contains(body, "Compare") || strings.Contains(body, "compact") {
		t.Fatal(body)
	}
	call(`{"op":"pin","url":"/sample/list?q=d","title":"Other"}`, true, "", 200)
	call(`{"op":"pin","previous":"/sample/list?q=a&q=b","url":"/sample/list?q=d","title":"Compare"}`, true, "", 400)
	call(`{"op":"pin","previous":"/sample/list?q=a&q=b","url":"/sample/elsewhere","title":"Compare"}`, true, "", 400)
	call(`{"op":"pin","previous":"/sample/list?q=a&q=b","url":"/sample/list?q=c","title":"Unused"}`, true, "", 200)
	call(`{"op":"pin","previous":"/sample/list?q=a&q=b","url":"/sample/list?q=e","title":"Compare"}`, true, "", 400)
	body = call(`{"op":"library"}`, true, "", 200)
	if !strings.Contains(body, "Compare") || !strings.Contains(body, "Other") || strings.Contains(body, "Unused") {
		t.Fatal(body)
	}
	call(`{"op":"unpin","url":"/sample/list?q=c"}`, true, "", 200)
	call(`{"op":"unpin","url":"/sample/list?q=d"}`, true, "", 200)
	if call(`{"op":"library"}`, true, "", 200) != "[]" {
		t.Fatal("pin remains")
	}
}
