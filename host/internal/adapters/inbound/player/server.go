// Package player serves the authenticated HUD and isolated, scoped applications.
package player

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

func equal(a, b string) bool { return b != "" && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

// Handler serves one address of an instance. `devices` is set at the tailnet address, where the caller is known already.
func Handler(p ports.Player, files fs.FS, endpoint url.URL, token string, access ports.BrowserAccess, devices *Devices) http.Handler {
	authority := endpoint.Host
	origin := endpoint.String()
	secure := endpoint.Scheme == "https"
	mux := http.NewServeMux()
	cookie := cookieName(authority)
	if secure {
		cookie = "__Host-" + cookie
	}
	credential := func(r *http.Request) string {
		if c, err := r.Cookie(cookie); err == nil {
			return c.Value
		}
		return ""
	}
	admitted := func(r *http.Request) bool { return devices != nil || access.Valid(credential(r)) }
	grant := func(w http.ResponseWriter, g domain.BrowserGrant) {
		http.SetCookie(w, &http.Cookie{Name: cookie, Value: g.Credential, Path: "/", HttpOnly: true, Secure: secure, SameSite: http.SameSiteStrictMode, Expires: g.Expires})
		w.WriteHeader(http.StatusNoContent)
	}
	mux.HandleFunc("POST /_/access", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Origin") != origin {
			http.Error(w, "Open Voss on this device to ask for access.", http.StatusForbidden)
			return
		}
		if admitted(r) {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		g, err := access.Request(r.Context(), r.Header.Get("X-Voss-Request"))
		switch {
		case err == nil:
			grant(w, g)
		case errors.Is(err, domain.ErrDenied):
			http.Error(w, "Access denied. You can try again.", http.StatusForbidden)
		case errors.Is(err, domain.ErrNumber):
			http.Error(w, "Request invalid. Try again.", http.StatusBadRequest)
		case errors.Is(err, domain.ErrPending):
			http.Error(w, "Another request is open on the desktop. Finish it first.", http.StatusConflict)
		case errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
			http.Error(w, "Request expired. Try again.", http.StatusRequestTimeout)
		default:
			http.Error(w, "Desktop approval is unavailable. Try again or use an access token.", http.StatusServiceUnavailable)
		}
	})
	// A link from another site brings no Strict cookie. The access page asks here whether this browser has one.
	mux.HandleFunc("HEAD /_/access", func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Header.Get("X-Voss") != "1":
			w.WriteHeader(http.StatusForbidden)
		case !admitted(r):
			w.WriteHeader(http.StatusUnauthorized)
		default:
			w.WriteHeader(http.StatusNoContent)
		}
	})
	mux.HandleFunc("POST /_/login", func(w http.ResponseWriter, r *http.Request) {
		if !equal(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "), token) {
			http.Error(w, "Invalid access token", 401)
			return
		}
		if admitted(r) {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		grant(w, access.Temporary())
	})
	mux.HandleFunc("POST /_/logout", func(w http.ResponseWriter, r *http.Request) {
		if value := credential(r); value != "" {
			if err := access.Revoke(value); err != nil {
				http.Error(w, "Could not revoke access. Try again.", http.StatusInternalServerError)
				return
			}
		}
		http.SetCookie(w, &http.Cookie{Name: cookie, Path: "/", HttpOnly: true, Secure: secure, MaxAge: -1, SameSite: http.SameSiteStrictMode})
		w.WriteHeader(http.StatusNoContent)
	})
	serve := func(name string) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			b, e := fs.ReadFile(files, name)
			if e != nil {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", mime.TypeByExtension(path.Ext(name)))
			w.Write(b)
		}
	}
	mux.HandleFunc("GET /_/sdk.js", serve("dist/sdk.js"))
	mux.HandleFunc("GET /_/access.css", serve("dist/access.css"))
	mux.HandleFunc("GET /_/ui.js", serve("dist/ui.js"))
	mux.HandleFunc("GET /_/ui.css", serve("ui/voss.css"))
	mux.HandleFunc("GET /_/access.js", serve("dist/access.js"))
	mux.HandleFunc("GET /_/inter.woff2", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=86400")
		serve("dist/inter.woff2")(w, r)
	})
	// A name carries the hash of the content.
	mux.HandleFunc("GET /_/framework/{file}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		serve("dist/framework/"+r.PathValue("file"))(w, r)
	})
	mux.HandleFunc("GET /_/licenses.txt", serve("dist/licenses.txt"))
	// The files of an installation have a random address. A frame inside a baba sends no cookie and can still show them.
	var handlesMu sync.RWMutex
	handles := map[string]string{}
	installed := map[string]string{}
	root := func(id string) string {
		handlesMu.Lock()
		defer handlesMu.Unlock()
		handle := handles[id]
		if handle == "" {
			handle = rand.Text()
			handles[id] = handle
			installed[handle] = id
		}
		return "/_/app/" + handle
	}
	// Public liveness check contains no registry, browser or resource data.
	mux.HandleFunc("GET /_/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		io.WriteString(w, "voss "+strconv.Itoa(os.Getpid()))
	})
	mux.HandleFunc("GET /favicon.ico", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) })
	run := func(w http.ResponseWriter, r *http.Request, allowed func(op string) bool) {
		var req domain.Request
		// The largest input of a tool, with room for the request around it.
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 5<<20)).Decode(&req); err != nil {
			if _, large := errors.AsType[*http.MaxBytesError](err); large {
				http.Error(w, "This is too large to send at once", 413)
				return
			}
			http.Error(w, "invalid request", 400)
			return
		}
		if !allowed(req.Op) {
			http.Error(w, "HUD only", 403)
			return
		}
		v, e := p.Run(r.Context(), req)
		if e != nil {
			http.Error(w, e.Error(), 400)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		if answer, ok := v.(json.RawMessage); ok && devices != nil && req.Op == "invoke" {
			address, _, _ := strings.Cut(req.URL, "?")
			app, _ := find(p.List(), address)
			if v, e = devices.addresses(answer, p.Origins(app.ID)); e != nil {
				http.Error(w, e.Error(), 502)
				return
			}
		}
		json.NewEncoder(w).Encode(v)
	}
	mux.HandleFunc("POST /_/api/run", func(w http.ResponseWriter, r *http.Request) {
		run(w, r, func(string) bool { return true })
	})
	mux.HandleFunc("POST /_/page/run", func(w http.ResponseWriter, r *http.Request) {
		run(w, r, func(op string) bool { return pageOps[op] })
	})
	script, _ := fs.ReadFile(files, "dist/player.js")
	sum := sha256.Sum256(script)
	scriptPath := "/_/player-" + hex.EncodeToString(sum[:8]) + ".js"
	mux.HandleFunc("GET "+scriptPath, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.Write(script)
	})
	// The longest that a page is held back. It counts as loading for as long.
	mux.HandleFunc("GET /_/page-wait.css", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/css")
		select {
		case <-r.Context().Done():
		case <-time.After(450 * time.Millisecond):
		}
	})
	view := func(w http.ResponseWriter, r *http.Request) {
		address, embedded := strings.CutPrefix(r.URL.EscapedPath(), "/_/embed")
		if !domain.ViewPath.MatchString(address) {
			http.NotFound(w, r)
			return
		}
		if !admitted(r) {
			if embedded {
				http.Error(w, "Request access to Voss", http.StatusUnauthorized)
				return
			}
			serve("views/access.html")(w, r)
			return
		}
		h := w.Header()
		h.Set("Content-Type", "text/html; charset=utf-8")
		// The browser may keep the page for Back and Forward.
		h.Set("Cache-Control", "private, no-cache")
		apps := p.List()
		about := map[string]any{"apps": apps, "position": position(r.Context(), p), "device": devices != nil}
		app, tree := find(apps, address)
		if tree != "" {
			// The name of a checkout counts once Git knows it.
			trees := checkouts(r.Context(), p)
			about["checkouts"] = trees
			if !slices.ContainsFunc(trees, func(t domain.Checkout) bool { return t.Key == tree && t.Project == app.Project }) {
				app = domain.Baba{}
			}
		}
		ancestors, frames := "'none'", ""
		if embedded {
			if app.ID == "" || app.ID == domain.HomeID || app.Dynamic {
				h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'self'")
				http.Error(w, "This view is unavailable here.", http.StatusNotFound)
				return
			}
			about["embedded"] = address
			ancestors = "'self'"
		} else if app.Dynamic {
			frames = " " + origin + "/_/embed/"
		}
		document, err := p.Asset(app.ID, "index.html")
		base, shown, operations := "", "", "/_/page/run"
		if err == nil {
			about["id"], base = app.ID, root(app.ID)
			if tree != "" {
				about["id"], base = app.ID+"@"+tree, base+"@"+tree
			}
			origins := p.Origins(app.ID)
			if devices != nil {
				origins = devices.origins(origins)
			}
			for _, address := range origins {
				shown += " " + address
			}
		} else {
			document = []byte(missing)
		}
		if app.ID == domain.HomeID {
			operations = "/_/api/run"
		}
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline' "+origin+"; style-src 'unsafe-inline' "+origin+"; connect-src "+origin+operations+" "+origin+"/_/logout; img-src data: blob: "+origin+shown+"; media-src data: blob: "+origin+shown+"; frame-src data: blob:"+shown+frames+"; font-src "+origin+"; frame-ancestors "+ancestors+"; base-uri 'self'; form-action 'none'")
		w.Write(asPage(document, base+"/", scriptPath, about))
	}
	mux.HandleFunc("GET /{$}", view)
	mux.HandleFunc("GET /{scope}", view)
	mux.HandleFunc("GET /{scope}/{baba}", view)
	mux.HandleFunc("GET /_/embed/{scope}/{baba}", view)
	mux.HandleFunc("GET /_/app/{handle}/{file...}", func(w http.ResponseWriter, r *http.Request) {
		handlesMu.RLock()
		handle, tree, _ := strings.Cut(r.PathValue("handle"), "@")
		id, ok := installed[handle]
		handlesMu.RUnlock()
		name := r.PathValue("file")
		if path, found := strings.CutPrefix(name, "files/"); ok && found {
			media(w, r, p, id, tree, path)
			return
		}
		if !ok || !strings.HasPrefix(name, "assets/") {
			http.NotFound(w, r)
			return
		}
		b, e := p.Asset(id, name)
		if e != nil {
			http.NotFound(w, r)
			return
		}
		h := w.Header()
		if id == domain.HomeID {
			// Home is a part of this program, and the address lives as long as the program does.
			h.Set("Cache-Control", "private, max-age=31536000, immutable")
		}
		h.Set("Access-Control-Allow-Origin", "*")
		// It runs inside a baba only, never as a document of its own.
		h.Set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'")
		h.Set("Content-Type", mime.TypeByExtension(path.Ext(name)))
		w.Write(b)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'")
		// Tailscale ends the encryption of the tailnet address before Voss.
		if r.Host != authority || devices == nil && (secure != (r.TLS != nil) || (secure && r.TLS.ServerName != endpoint.Hostname())) {
			http.Error(w, "wrong host", 403)
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" {
			if o := r.Header.Get("Origin"); o != "" && o != origin || r.Header.Get("X-Voss") != "1" {
				http.Error(w, "foreign request", 403)
				return
			}
		}
		if strings.HasPrefix(r.URL.Path, "/_/api/") || strings.HasPrefix(r.URL.Path, "/_/page/") {
			bearer := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
			if !equal(bearer, token) && !admitted(r) {
				http.Error(w, "Request access to Voss", 401)
				return
			}
			if r.Header.Get("X-Voss") != "1" {
				http.Error(w, "HUD only", 403)
				return
			}
		}
		mux.ServeHTTP(w, r)
	})
}
