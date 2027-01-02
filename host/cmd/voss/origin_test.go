// Keeps the cookie of Voss at its own name: what an earlier grant opens, what a baba shows and what `voss origin` prints.
package main

import (
	"crypto/sha256"
	"crypto/tls"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	web "github.com/alanremarc/babavoss/host/internal/adapters/inbound/player"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/local"
	"github.com/alanremarc/babavoss/host/internal/app/player"
	"github.com/alanremarc/babavoss/hud"
)

const shownTools = `{"format":1,"code":"globalThis.__skill={tools:{'clip.list':{run:()=>1}}}","tools":{"clip.list":{"description":"List","input":{},"output":"number","source":{"kind":"none"},"babas":["cut"]}},` +
	`"babas":{"cut":{"title":"Cut","origins":["http://127.0.0.1:4101","http://localhost:*","https://voss.localhost","https://voss.localhost:4101","https://desk.localhost:4101","https://voss.localhost.example","https://my-voss.localhost:4101"]}}}`

func TestOwnName(t *testing.T) {
	root := filepath.Join(t.TempDir(), "atlas")
	digest := fmt.Sprintf("%x", sha256.Sum256([]byte(shownTools)))
	for path, text := range map[string]string{
		"examples/media/dist/tools.json":                    shownTools,
		"examples/media/babas/cut/index.html":               "<html><head></head><body></body></html>",
		"examples/media/babas/face/index.html":              "<html><head></head><body></body></html>",
		"examples/media/babas/face/baba.json":               `{"dynamic":true}`,
		"dist/grants/project/examples/media.sha256":         digest,
		"dist/grants/project/examples/media.origins.sha256": digest,
	} {
		path = filepath.Join(root, path)
		if os.MkdirAll(filepath.Dir(path), 0700) != nil || os.WriteFile(path, []byte(text), 0600) != nil {
			t.Fatal(path)
		}
	}
	apps, err := local.Discover(root, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	db, err := local.Open(filepath.Join(t.TempDir(), "voss.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	// HTTPS has a name of its own here.
	core := &player.Player{Applications: apps, Data: db, Hostnames: []string{"desk.localhost"}}
	access := &player.Access{Store: db}
	plain, _ := url.Parse("http://voss.localhost:7788")
	secure, _ := url.Parse("https://desk.localhost:8443")
	ask := func(endpoint *url.URL, host, path string, cookies ...*http.Cookie) *httptest.ResponseRecorder {
		t.Helper()
		handler := web.Handler(core, hud.Files, *endpoint, "private", access.At(endpoint.String()), nil)
		if endpoint == plain {
			handler = web.Legacy("127.0.0.1:7788", *endpoint, handler)
		}
		r := httptest.NewRequest("GET", path, nil)
		r.Host = host
		r.Header.Set("X-Voss", "1")
		if endpoint.Scheme == "https" {
			r.TLS = &tls.ConnectionState{ServerName: endpoint.Hostname()}
		}
		for _, c := range cookies {
			r.AddCookie(c)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}

	// A grant that 0.99.0 stored for the earlier address opens nothing, under either name and at either address.
	const old = "a credential of 0.99.0"
	if err := db.Remember(fmt.Sprintf("%x", sha256.Sum256([]byte(old))), time.Now().Add(time.Hour).Unix()); err != nil {
		t.Fatal(err)
	}
	names := []*http.Cookie{{Name: "voss_127.0.0.1_7788", Value: old}, {Name: "voss_voss.localhost_7788", Value: old}, {Name: "__Host-voss_desk.localhost_8443", Value: old}}
	for endpoint, host := range map[*url.URL]string{plain: plain.Host, secure: secure.Host} {
		if w := ask(endpoint, host, "/_/api/run", names...); w.Code != 401 {
			t.Error("an earlier grant counts at", endpoint, w.Code)
		}
	}
	// Even a grant of the present address opens nothing at the earlier one.
	now := &http.Cookie{Name: "voss_127.0.0.1_7788", Value: access.At(plain.String()).Temporary().Credential}
	if w := ask(plain, "127.0.0.1:7788", "/_/api/run", now); w.Code != 403 {
		t.Error("the earlier address gives access", w.Code)
	}
	if w := ask(plain, "127.0.0.1:7788", "/_/health"); w.Code != 200 || w.Body.String() != fmt.Sprintf("voss %d", os.Getpid()) {
		t.Error(w.Code, w.Body)
	}

	// A baba shows other programs of this machine, and never one at a name of Voss.
	const shown = " http://127.0.0.1:4101 http://localhost:* https://voss.localhost.example https://my-voss.localhost:4101;"
	for endpoint, cookie := range map[*url.URL]string{plain: "voss_voss.localhost_7788", secure: "__Host-voss_desk.localhost_8443"} {
		session := &http.Cookie{Name: cookie, Value: access.At(endpoint.String()).Temporary().Credential}
		w := ask(endpoint, endpoint.Host, "/atlas/cut", session)
		if policy := w.Header().Get("Content-Security-Policy"); w.Code != 200 || !strings.Contains(policy, "frame-src data: blob:"+shown) || strings.Count(policy, shown) != 3 {
			t.Errorf("%s: %d %s", endpoint, w.Code, policy)
		}
		if !strings.Contains(w.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") {
			t.Error("ordinary document allows framing")
		}
		w = ask(endpoint, endpoint.Host, "/atlas/face", session)
		if policy := w.Header().Get("Content-Security-Policy"); !strings.Contains(policy, "frame-src data: blob: "+endpoint.String()+"/_/embed/;") || !strings.Contains(policy, "frame-ancestors 'none'") {
			t.Error(policy)
		}
		const child = "/_/embed/atlas/cut?scene=rope"
		if w = ask(endpoint, endpoint.Host, child); w.Code != 401 {
			t.Error("frame without access", w.Code)
		}
		w = ask(endpoint, endpoint.Host, child, session)
		if policy := w.Header().Get("Content-Security-Policy"); w.Code != 200 || !strings.Contains(policy, "frame-ancestors 'self'") || !strings.Contains(policy, "frame-src data: blob:"+shown) || !strings.Contains(w.Body.String(), `"embedded":"/atlas/cut"`) {
			t.Error(w.Code, policy)
		}
		for _, path := range []string{"/_/embed/atlas/face", "/_/embed/atlas/missing", "/_/embed/personal", "/_/embed/settings", "/_/embed/"} {
			if w = ask(endpoint, endpoint.Host, path, session); w.Code != 404 {
				t.Error(path, w.Code)
			}
		}
	}
}

func TestPrintedOrigin(t *testing.T) {
	alone(t, t.TempDir())
	for port, want := range map[string]string{"": "http://voss.localhost:7788", "7799": "http://voss.localhost:7799", "80": "http://voss.localhost"} {
		t.Setenv("BABAVOSS_PORT", port)
		for action, text := range map[string]string{"origin": want + "\n", "list": want + "/\tBaba Voss\n"} {
			os.Args = []string{"voss", action}
			r, w, err := os.Pipe()
			if err != nil {
				t.Fatal(err)
			}
			stdout := os.Stdout
			os.Stdout = w
			err = run()
			os.Stdout = stdout
			w.Close()
			said, _ := io.ReadAll(r)
			r.Close()
			if err != nil || string(said) != text {
				t.Errorf("%s at %q: %q %v", action, port, said, err)
			}
		}
	}
}
