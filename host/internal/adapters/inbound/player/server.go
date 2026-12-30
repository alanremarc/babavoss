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
	htmltext "html"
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

func Handler(p ports.Player, files fs.FS, endpoint url.URL, token string, access ports.BrowserAccess) http.Handler {
	authority := endpoint.Host
	origin := endpoint.String()
	secure := endpoint.Scheme == "https"
	mux := http.NewServeMux()
	cookie := "voss_" + strings.ReplaceAll(authority, ":", "_")
	if secure {
		cookie = "__Host-" + cookie
	}
	credential := func(r *http.Request) string {
		if c, err := r.Cookie(cookie); err == nil {
			return c.Value
		}
		return ""
	}
	grant := func(w http.ResponseWriter, g domain.BrowserGrant) {
		http.SetCookie(w, &http.Cookie{Name: cookie, Value: g.Credential, Path: "/", HttpOnly: true, Secure: secure, SameSite: http.SameSiteStrictMode, Expires: g.Expires})
		w.WriteHeader(http.StatusNoContent)
	}
	mux.HandleFunc("POST /_/access", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Origin") != origin {
			http.Error(w, "Open Voss on this device to ask for access.", http.StatusForbidden)
			return
		}
		if access.Valid(credential(r)) {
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
	mux.HandleFunc("POST /_/login", func(w http.ResponseWriter, r *http.Request) {
		if !equal(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "), token) {
			http.Error(w, "Invalid access token", 401)
			return
		}
		if access.Valid(credential(r)) {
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
	// The HUD's Radix dialogs install a scoped scroll-lock style at runtime.
	shell := func(w http.ResponseWriter, r *http.Request) {
		html, err := fs.ReadFile(files, "views/player.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		nonce := rand.Text()
		h := w.Header()
		h.Set("Content-Security-Policy", h.Get("Content-Security-Policy")+"; style-src 'self' 'nonce-"+nonce+"'")
		h.Set("Content-Type", "text/html; charset=utf-8")
		place := ""
		if access.Valid(credential(r)) {
			place = string(position(r.Context(), p))
		}
		io.WriteString(w, strings.NewReplacer("__STYLE_NONCE__", nonce, "__POSITION__", htmltext.EscapeString(place)).Replace(string(html)))
	}
	mux.HandleFunc("GET /{$}", shell)
	view := func(w http.ResponseWriter, r *http.Request) {
		if !domain.ViewPath.MatchString(r.URL.EscapedPath()) {
			http.NotFound(w, r)
			return
		}
		shell(w, r)
	}
	mux.HandleFunc("GET /{scope}", view)
	mux.HandleFunc("GET /{scope}/{baba}", view)
	mux.HandleFunc("GET /_/sdk.js", serve("dist/sdk.js"))
	mux.HandleFunc("GET /_/player.css", serve("dist/player.css"))
	mux.HandleFunc("GET /_/ui.js", serve("dist/ui.js"))
	mux.HandleFunc("GET /_/ui.css", serve("ui/voss.css"))
	mux.HandleFunc("GET /_/player.js", serve("dist/player.js"))
	mux.HandleFunc("GET /_/inter.woff2", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=86400")
		w.Header().Set("Access-Control-Allow-Origin", "*")
		serve("dist/inter.woff2")(w, r)
	})
	// Every compiled baba imports the framework from its opaque document. A name carries the hash of the content.
	mux.HandleFunc("GET /_/framework/{file}", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		serve("dist/framework/"+r.PathValue("file"))(w, r)
	})
	mux.HandleFunc("GET /_/licenses.txt", serve("dist/licenses.txt"))
	// The opaque iframe omits cookies for module imports. Each installation
	// has a random browser asset root. Only its public assets are CORS-readable.
	type entry struct {
		domain.Baba
		Source string `json:"src"`
	}
	var handlesMu sync.RWMutex
	handles := map[string]string{}
	installed := map[string]string{}
	entries := func() []entry {
		apps := p.List()
		handlesMu.Lock()
		defer handlesMu.Unlock()
		result := make([]entry, 0, len(apps))
		for _, app := range apps {
			handle := handles[app.ID]
			if handle == "" {
				handle = rand.Text()
				handles[app.ID] = handle
				installed[handle] = app.ID
			}
			result = append(result, entry{app, "/_/app/" + handle + "/index.html"})
		}
		return result
	}
	// Public liveness check contains no registry, browser or resource data.
	mux.HandleFunc("GET /_/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/plain")
		io.WriteString(w, "voss "+strconv.Itoa(os.Getpid()))
	})
	mux.HandleFunc("GET /favicon.ico", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) })
	mux.HandleFunc("GET /_/api/apps", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(entries())
	})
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
		json.NewEncoder(w).Encode(v)
	}
	mux.HandleFunc("POST /_/api/run", func(w http.ResponseWriter, r *http.Request) {
		run(w, r, func(string) bool { return true })
	})
	mux.HandleFunc("POST /_/page/run", func(w http.ResponseWriter, r *http.Request) {
		run(w, r, func(op string) bool { return pageOps[op] })
	})
	script, _ := fs.ReadFile(files, "dist/page.js")
	sum := sha256.Sum256(script)
	scriptPath := "/_/page-" + hex.EncodeToString(sum[:8]) + ".js"
	mux.HandleFunc("GET "+scriptPath, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.Write(script)
	})
	mux.HandleFunc("GET /_/page-wait.css", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/css")
		select {
		case <-r.Context().Done():
		case <-time.After(5 * time.Second):
		}
	})
	mux.HandleFunc("GET /~/{scope}/{baba}", func(w http.ResponseWriter, r *http.Request) {
		if !access.Valid(credential(r)) {
			shell(w, r)
			return
		}
		list := entries()
		at := slices.IndexFunc(list, func(e entry) bool { return e.Path == strings.TrimPrefix(r.URL.Path, "/~") })
		if at < 0 {
			http.NotFound(w, r)
			return
		}
		app := list[at]
		document, err := p.Asset(app.ID, "index.html")
		if err != nil {
			http.NotFound(w, r)
			return
		}
		shown := strings.Join(append([]string{""}, p.Origins(app.ID)...), " ")
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline' "+origin+"; style-src 'unsafe-inline' "+origin+"; connect-src "+origin+"/_/page/run "+origin+"/_/logout; img-src data: blob: "+origin+shown+"; media-src data: blob: "+origin+shown+"; frame-src data: blob:"+shown+"; font-src "+origin+"; frame-ancestors 'none'; base-uri 'self'; form-action 'none'")
		// The browser may keep the page for Back and Forward.
		h.Set("Cache-Control", "private, no-cache")
		h.Set("Content-Type", "text/html; charset=utf-8")
		w.Write(asPage(document, app.Source, scriptPath, map[string]any{"id": app.ID, "apps": list, "position": position(r.Context(), p)}))
	})
	mux.HandleFunc("GET /_/app/{handle}/{file...}", func(w http.ResponseWriter, r *http.Request) {
		handlesMu.RLock()
		handle, tree, _ := strings.Cut(r.PathValue("handle"), "@")
		id, ok := installed[handle]
		handlesMu.RUnlock()
		if !ok {
			http.NotFound(w, r)
			return
		}
		name := r.PathValue("file")
		// The opaque document sends no cookie, so its random address is what opens these.
		if path, ok := strings.CutPrefix(name, "files/"); ok {
			media(w, r, p, id, tree, path)
			return
		}
		if strings.HasPrefix(name, "assets/") {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		} else {
			if !access.Valid(credential(r)) {
				http.Error(w, "Request access to Voss", 401)
				return
			}
		}
		b, e := p.Asset(id, name)
		if e != nil {
			http.NotFound(w, r)
			return
		}
		permissions := "allow-scripts"
		if id == domain.HomeID {
			permissions += " allow-popups allow-popups-to-escape-sandbox"
		}
		shown := ""
		for _, address := range p.Origins(id) {
			shown += " " + address
		}
		w.Header().Set("Content-Security-Policy", "sandbox "+permissions+"; default-src 'none'; script-src 'unsafe-inline' "+origin+"; style-src 'unsafe-inline' "+origin+"; img-src data: blob: "+origin+shown+"; media-src data: blob: "+origin+shown+"; frame-src data: blob:"+shown+"; font-src "+origin+"; frame-ancestors 'self'; base-uri 'none'; form-action 'none'")
		w.Header().Set("Content-Type", mime.TypeByExtension(path.Ext(name)))
		w.Write(b)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'")
		if r.Host != authority || secure != (r.TLS != nil) || (secure && r.TLS.ServerName != endpoint.Hostname()) {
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
			if !equal(bearer, token) && !access.Valid(credential(r)) {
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
