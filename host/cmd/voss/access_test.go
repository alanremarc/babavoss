// Exercise browser grants across requests, profile boundaries and host restarts.
package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"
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
		return web.Handler(core, hud.Files, "example.com", "", &player.Access{Dialog: prompt, Store: db}), db
	}
	server, store := open()
	const origin = "http://example.com"
	invoke := func(path, site string, c *http.Cookie, status int) *http.Cookie {
		t.Helper()
		method := "POST"
		if path == "/api/apps" {
			method = "GET"
		}
		req := httptest.NewRequest(method, origin+path, nil)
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
		invoke("/access", site, nil, 403)
	}
	if calls != 0 {
		t.Fatal("foreign request reached the desktop")
	}
	invoke("/access", origin, nil, 403)
	choice = domain.AllowOnce
	once := invoke("/access", origin, nil, 204)
	if once == nil || !once.Expires.IsZero() {
		t.Fatal("expected a session grant")
	}
	invoke("/api/apps", origin, once, 200)
	choice = domain.AlwaysAllow
	saved := invoke("/access", origin, nil, 204)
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
	invoke("/api/apps", origin, once, 401)
	invoke("/api/apps", origin, saved, 200)
	other := invoke("/access", origin, nil, 204)
	invoke("/logout", origin, saved, 204)
	invoke("/api/apps", origin, saved, 401)
	invoke("/api/apps", origin, other, 200)
}

func TestPendingAndCancelledRequests(t *testing.T) {
	waiting := make(chan struct{})
	access := player.Access{Dialog: dialogFunc(func(ctx context.Context, n string) (domain.Decision, error) {
		close(waiting)
		<-ctx.Done()
		return domain.AlwaysAllow, nil
	})}
	if _, e := access.Request(t.Context(), "bad"); !errors.Is(e, domain.ErrNumber) {
		t.Fatal(e)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	result := make(chan error, 1)
	go func() { _, e := access.Request(ctx, "000001"); result <- e }()
	<-waiting
	if _, e := access.Request(t.Context(), "000002"); !errors.Is(e, domain.ErrPending) {
		t.Fatal(e)
	}
	cancel()
	if err := <-result; !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
