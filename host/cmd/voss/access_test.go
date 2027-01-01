// Exercise browser grants across requests, profile boundaries and host restarts.
package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	web "github.com/alanremarc/babavoss/host/internal/adapters/inbound/player"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/local"
	"github.com/alanremarc/babavoss/host/internal/app/player"
	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/hud"
)

type dialogFunc func(context.Context, string) (domain.Decision, error)

func (f dialogFunc) Decide(ctx context.Context, n string) (domain.Decision, error) { return f(ctx, n) }

func TestDesktopAccess(t *testing.T) {
	dir := t.TempDir()
	apps, err := local.Discover(dir, dir)
	if err != nil {
		t.Fatal(err)
	}
	choice := domain.Deny
	var calls int
	prompt := dialogFunc(func(_ context.Context, n string) (domain.Decision, error) {
		calls++
		if n != "012345" {
			t.Fatal("request number mismatch")
		}
		return choice, nil
	})
	open := func() (http.Handler, *local.Store) {
		db, e := local.Open(filepath.Join(dir, "browser.sqlite"))
		if e != nil {
			t.Fatal(e)
		}
		core := &player.Player{Applications: apps, Data: db}
		return web.Handler(core, hud.Files, url.URL{Scheme: "http", Host: "example.com"}, "", (&player.Access{Dialog: prompt, Store: db}).At(""), nil), db
	}
	server, store := open()
	const origin = "http://example.com"
	invoke := func(path, site string, c *http.Cookie, status int) *http.Cookie {
		t.Helper()
		req := httptest.NewRequest("POST", origin+path, strings.NewReader(`{"op":"library"}`))
		if c != nil {
			req.AddCookie(c)
		}
		req.Header.Set("X-Voss", "1")
		req.Header.Set("Origin", site)
		req.Header.Set("X-Voss-Request", "012345")
		w := httptest.NewRecorder()
		server.ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("%s returned %d, want %d", path, w.Code, status)
		}
		cookies := w.Result().Cookies()
		if len(cookies) == 0 {
			return nil
		}
		if status != 204 || len(cookies) != 1 || !cookies[0].HttpOnly || cookies[0].SameSite != http.SameSiteStrictMode {
			t.Fatal("unexpected cookie policy")
		}
		return cookies[0]
	}
	for _, site := range []string{"", "null", "https://foreign.invalid"} {
		invoke("/_/access", site, nil, 403)
	}
	if calls != 0 {
		t.Fatal("foreign request reached the desktop")
	}
	invoke("/_/access", origin, nil, 403)
	choice = domain.AllowOnce
	once := invoke("/_/access", origin, nil, 204)
	if once == nil || !once.Expires.IsZero() {
		t.Fatal("expected a session grant")
	}
	invoke("/_/api/run", origin, once, 200)
	choice = domain.AlwaysAllow
	saved := invoke("/_/access", origin, nil, 204)
	if saved == nil || !saved.Expires.After(time.Now()) || once.Value == saved.Value {
		t.Fatal("expected separate persistent grant")
	}
	if store.Remembered(saved.Value, time.Now().Unix()) {
		t.Fatal("raw credential stored")
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	server, store = open()
	defer store.Close()
	invoke("/_/api/run", origin, once, 401)
	invoke("/_/api/run", origin, saved, 200)
	other := invoke("/_/access", origin, nil, 204)
	invoke("/_/logout", origin, saved, 204)
	invoke("/_/api/run", origin, saved, 401)
	invoke("/_/api/run", origin, other, 200)
}

func TestAdmissionCheck(t *testing.T) {
	db, err := local.Open(filepath.Join(t.TempDir(), "voss.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	origin := url.URL{Scheme: "http", Host: "voss.localhost:7788"}
	access := (&player.Access{Store: db, Dialog: dialogFunc(func(context.Context, string) (domain.Decision, error) {
		t.Error("the check asked the person")
		return domain.Deny, nil
	})}).At(origin.String())
	server := web.Handler(nil, fstest.MapFS{}, origin, "private", access, nil)
	check := func(method, mark, credential string, want int) {
		t.Helper()
		r := httptest.NewRequest(method, origin.String()+"/_/access", nil)
		r.Header.Set("X-Voss", mark)
		r.Header.Set("X-Voss-Request", "012345")
		// The recovery token stands for a program and not for this browser.
		r.Header.Set("Authorization", "Bearer private")
		r.AddCookie(&http.Cookie{Name: "voss_voss.localhost_7788", Value: credential})
		w := httptest.NewRecorder()
		server.ServeHTTP(w, r)
		if w.Code != want || w.Body.Len() != 0 && method == "HEAD" || w.Header().Get("Set-Cookie") != "" || w.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Fatal(w.Code, want, w.Header(), w.Body)
		}
	}
	granted := access.Temporary().Credential
	check("HEAD", "1", granted, 204)
	check("HEAD", "1", "another", 401)
	check("HEAD", "1", "", 401)
	check("HEAD", "", granted, 403)
	check("GET", "1", granted, 404)
	if err := access.Revoke(granted); err != nil {
		t.Fatal(err)
	}
	check("HEAD", "1", granted, 401)
}

func TestPendingAndCancelledRequests(t *testing.T) {
	waiting := make(chan struct{})
	gate := player.Access{Dialog: dialogFunc(func(ctx context.Context, n string) (domain.Decision, error) {
		close(waiting)
		<-ctx.Done()
		return domain.AlwaysAllow, nil
	})}
	access := gate.At("")
	if _, e := access.Request(t.Context(), "bad"); !errors.Is(e, domain.ErrNumber) {
		t.Fatal(e)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	result := make(chan error, 1)
	go func() { _, e := access.Request(ctx, "000001"); result <- e }()
	<-waiting
	if _, e := gate.At("https://voss.localhost:8443").Request(t.Context(), "000002"); !errors.Is(e, domain.ErrPending) {
		t.Fatal(e)
	}
	cancel()
	if err := <-result; !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}

func TestHTTPSOriginIsolation(t *testing.T) {
	dir := t.TempDir()
	db, err := local.Open(filepath.Join(dir, "voss.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	apps, err := local.Discover(dir, dir)
	if err != nil {
		t.Fatal(err)
	}
	core := &player.Player{Applications: apps, Data: db}
	gate := &player.Access{Store: db, Dialog: dialogFunc(func(context.Context, string) (domain.Decision, error) {
		return domain.AlwaysAllow, nil
	})}
	endpoint := url.URL{Scheme: "https", Host: "voss.localhost:8443"}
	secure := gate.At(endpoint.String())
	server := web.Handler(core, hud.Files, endpoint, "", secure, nil)
	call := func(host, origin, serverName string, want int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest("POST", endpoint.String()+"/_/access", nil)
		req.Host = host
		req.TLS.ServerName = serverName
		req.Header.Set("X-Voss", "1")
		req.Header.Set("X-Voss-Request", "012345")
		req.Header.Set("Origin", origin)
		req.Header.Set("X-Forwarded-Host", endpoint.Host)
		req.Header.Set("X-Forwarded-Proto", "https")
		w := httptest.NewRecorder()
		server.ServeHTTP(w, req)
		if w.Code != want {
			t.Fatalf("want %d got %d", want, w.Code)
		}
		return w
	}
	call("other.localhost:8443", endpoint.String(), endpoint.Hostname(), 403)
	call(endpoint.Host, "http://"+endpoint.Host, endpoint.Hostname(), 403)
	call(endpoint.Host, endpoint.String(), "other.localhost", 403)
	w := call(endpoint.Host, endpoint.String(), endpoint.Hostname(), 204)
	c := w.Result().Cookies()[0]
	if !c.Secure || !c.HttpOnly || c.SameSite != http.SameSiteStrictMode || c.Domain != "" || c.Path != "/" || !strings.HasPrefix(c.Name, "__Host-") {
		t.Fatal("insecure HTTPS cookie")
	}
	for _, g := range []string{c.Value, secure.Temporary().Credential} {
		if !secure.Valid(g) || gate.At("").Valid(g) || gate.At("https://other.localhost:8443").Valid(g) {
			t.Fatal("cross-origin grant")
		}
	}
	if secure.Valid(gate.At("").Temporary().Credential) {
		t.Fatal("HTTP grant accepted over HTTPS")
	}
}
