// The earlier address of Voss, which leads to the present one and opens nothing itself.
package player

import (
	"io"
	"net/http"
	"net/url"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

// Legacy answers requests to `earlier`, such as 127.0.0.1:7788, in front of the handler of `endpoint`.
// Cookies ignore ports, so one of the earlier address reaches every other program there and counts for nothing.
func Legacy(earlier string, endpoint url.URL, voss http.Handler) http.Handler {
	home := endpoint.String() + "/"
	moved := "Voss is at " + home + " now."
	page := `<!doctype html><html lang="en"><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=` + home + `"><title>Baba Voss</title><p>Voss is at <a href="` + home + `">` + home + `</a> now.</p></html>`
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != earlier {
			voss.ServeHTTP(w, r)
			return
		}
		reads := r.Method == "GET" || r.Method == "HEAD"
		if reads && r.URL.Path == "/_/health" {
			r = r.Clone(r.Context())
			r.Host = endpoint.Host
			voss.ServeHTTP(w, r)
			return
		}
		h := w.Header()
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-store")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
		if reads && r.URL.Path == "/_/api/apps" {
			// The installer of 0.99.0 asks here whether Voss refuses a stranger. To this address everybody is one.
			http.Error(w, moved, http.StatusUnauthorized)
			return
		}
		if !reads || !domain.ViewPath.MatchString(r.URL.EscapedPath()) {
			http.Error(w, moved, http.StatusForbidden)
			return
		}
		name := cookieName(earlier)
		if _, err := r.Cookie(name); err == nil {
			http.SetCookie(w, &http.Cookie{Name: name, Path: "/", HttpOnly: true, MaxAge: -1, SameSite: http.SameSiteStrictMode})
		}
		if r.URL.Path == "/" && r.URL.RawQuery == "" && !r.URL.ForceQuery {
			// The same installer expects a page here, so this one leads on by itself.
			h.Set("Content-Type", "text/html; charset=utf-8")
			io.WriteString(w, page)
			return
		}
		// Only the path and the query come from the request.
		to := endpoint
		to.Path, to.RawQuery, to.ForceQuery = r.URL.Path, r.URL.RawQuery, r.URL.ForceQuery
		http.Redirect(w, r, to.String(), http.StatusTemporaryRedirect)
	})
}

func cookieName(authority string) string {
	return "voss_" + strings.ReplaceAll(authority, ":", "_")
}
