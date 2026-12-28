// End-to-end authentication, bookmark and storage checks for the Voss composition.
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	web "github.com/alanremarc/babavoss/host/internal/adapters/inbound/player"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/local"
	"github.com/alanremarc/babavoss/host/internal/app/player"
	"github.com/alanremarc/babavoss/hud"
)

func TestPrivateBrowser(t *testing.T) {
	root := t.TempDir()
	apps, e := local.Discover(root, root)
	if e != nil {
		t.Fatal(e)
	}
	db, e := local.Open(filepath.Join(root, "voss.sqlite"))
	if e != nil {
		t.Fatal(e)
	}
	defer db.Close()
	p := &player.Player{Applications: apps, Data: db}
	h := web.Handler(p, hud.Files, "example.com", "private", &player.Access{Store: db})
	call := func(raw string, auth bool, origin string, want int) string {
		t.Helper()
		r := httptest.NewRequest(http.MethodPost, "http://example.com/api/run", strings.NewReader(raw))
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
	call(`{"op":"library"}`, false, "", 401)
	call(`{"op":"library"}`, true, "null", 403)
	call(`{"op":"library"}`, true, "https://other.invalid", 403)
	call(`{"op":"bookmark","url":"//other.invalid/path"}`, true, "", 400)
	call(`{"op":"bookmark","url":"/b/project/work/list?q=a&q=b","title":"Compare","collection":"Work"}`, true, "", 200)
	call(`{"op":"storage.set","url":"/b/project/work/list","name":"pref","value":"compact"}`, true, "", 200)
	if call(`{"op":"storage.get","url":"/b/personal/work/list","name":"pref"}`, true, "", 200) != "null" {
		t.Fatal("preference crossed scopes")
	}
	body := call(`{"op":"library"}`, true, "", 200)
	if !json.Valid([]byte(body)) || !strings.Contains(body, "Compare") || strings.Contains(body, "compact") {
		t.Fatal(body)
	}
	call(`{"op":"forget","url":"/b/project/work/list?q=a&q=b"}`, true, "", 200)
	if call(`{"op":"library"}`, true, "", 200) != "[]" {
		t.Fatal("bookmark remains")
	}
}
