// Package player serves the authenticated HUD and isolated, scoped applications.
package player

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

func equal(a, b string) bool { return b != "" && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

func Handler(p ports.Player, files fs.FS, authority, token string) http.Handler {
	mux := http.NewServeMux()
	nonce := make([]byte, 32)
	rand.Read(nonce)
	login := hex.EncodeToString(nonce)
	cookie := "voss_" + strings.ReplaceAll(authority, ":", "_")
	mux.HandleFunc("POST /login", func(w http.ResponseWriter, r *http.Request) {
		if !equal(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "), token) {
			http.Error(w, "Invalid access token", 401)
			return
		}
		http.SetCookie(w, &http.Cookie{Name: cookie, Value: login, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		w.WriteHeader(204)
	})
	mux.HandleFunc("POST /logout", func(w http.ResponseWriter, r *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: cookie, Path: "/", HttpOnly: true, MaxAge: -1, SameSite: http.SameSiteStrictMode})
		w.WriteHeader(204)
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
	mux.HandleFunc("GET /{$}", serve("views/player.html"))
	mux.HandleFunc("GET /b/{scope}/{pkg}/{baba}", serve("views/player.html"))
	mux.HandleFunc("GET /voss/sdk.js", serve("adapters/sdk.js"))
	mux.HandleFunc("GET /voss/ui.css", serve("ui/voss.css"))
	mux.HandleFunc("GET /voss/player.js", serve("views/player.js"))
	// The opaque iframe omits cookies for module imports. Each installation
	// has a random browser asset root. Only its public assets are CORS-readable.
	type entry struct {
		domain.Baba
		Source string `json:"src"`
	}
	entries := []entry{}
	installed := map[string]string{}
	for _, app := range p.List() {
		handle := rand.Text()
		installed[handle] = app.ID
		entries = append(entries, entry{app, "/app/" + handle + "/index.html"})
	}
	mux.HandleFunc("GET /favicon.ico", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(204) })
	mux.HandleFunc("GET /api/apps", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(entries)
	})
	mux.HandleFunc("POST /api/run", func(w http.ResponseWriter, r *http.Request) {
		var req domain.Request
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<20)).Decode(&req) != nil {
			http.Error(w, "invalid request", 400)
			return
		}
		v, e := p.Run(r.Context(), req)
		if e != nil {
			http.Error(w, e.Error(), 400)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(v)
	})
	mux.HandleFunc("GET /app/{handle}/{file...}", func(w http.ResponseWriter, r *http.Request) {
		id, ok := installed[r.PathValue("handle")]
		if !ok {
			http.NotFound(w, r)
			return
		}
		name := r.PathValue("file")
		if strings.HasPrefix(name, "assets/") {
			w.Header().Set("Access-Control-Allow-Origin", "*")
		} else {
			c, e := r.Cookie(cookie)
			if e != nil || !equal(c.Value, login) {
				http.Error(w, "Sign in to Voss", 401)
				return
			}
		}
		b, e := p.Asset(id, name)
		if e != nil {
			http.NotFound(w, r)
			return
		}
		permissions := "allow-scripts"
		if id == "project/repository/github" || id == "project/repository/deployment" {
			permissions += " allow-popups allow-popups-to-escape-sandbox"
		}
		w.Header().Set("Content-Security-Policy", "sandbox "+permissions+"; default-src 'none'; script-src 'unsafe-inline' http://"+authority+"; style-src 'unsafe-inline' http://"+authority+"; img-src data: blob: http://"+authority+"; font-src http://"+authority+"; frame-ancestors 'self'; base-uri 'none'; form-action 'none'")
		w.Header().Set("Content-Type", mime.TypeByExtension(path.Ext(name)))
		w.Write(b)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'")
		if r.Host != authority {
			http.Error(w, "wrong host", 403)
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" {
			if o := r.Header.Get("Origin"); o != "" && o != "http://"+authority || r.Header.Get("X-Voss") != "1" {
				http.Error(w, "foreign request", 403)
				return
			}
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			c, e := r.Cookie(cookie)
			bearer := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
			if !equal(bearer, token) && (e != nil || !equal(c.Value, login)) {
				http.Error(w, "Sign in to Voss", 401)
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
