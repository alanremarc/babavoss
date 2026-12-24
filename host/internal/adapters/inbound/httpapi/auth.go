// Who may talk to the server: whoever has the token, this machine's own pages and tools, and each screen for its session.
package httpapi

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"net"
	"net/http"
	"net/url"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

// tokenCookie carries the token of a browser, which cannot add a header to the pages it opens.
const tokenCookie = "babavoss_token"

var errUnauthorized = domain.NewError(domain.E_UNAUTHORIZED, "the bearer token is missing or wrong")

func (s *Server) guard(handler func(http.ResponseWriter, *http.Request) error) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !s.mayCall(r) {
			writeError(w, r, errUnauthorized)
			return
		}
		if err := handler(w, r); err != nil {
			writeError(w, r, err)
		}
	})
}

// guardScreen also lets a screen in, by the token of the session it shows.
func (s *Server) guardScreen(handler func(http.ResponseWriter, *http.Request) error) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		allowAnyOrigin(w)
		if !s.isScreen(r) && !s.mayCall(r) {
			writeError(w, r, errUnauthorized)
			return
		}
		if err := handler(w, r); err != nil {
			writeError(w, r, err)
		}
	})
}

// allowAnyOrigin lets the opaque origin of a sandboxed screen read an answer. It opens nothing: without the token no
// other origin gets one.
func allowAnyOrigin(w http.ResponseWriter) {
	header := w.Header()
	header.Set("Access-Control-Allow-Origin", "*")
	header.Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
	header.Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
	header.Set("Access-Control-Expose-Headers", "X-Babavoss-Gen")
}

func preflight(w http.ResponseWriter, _ *http.Request) {
	allowAnyOrigin(w)
	w.Header().Set("Access-Control-Max-Age", "600")
	w.WriteHeader(http.StatusNoContent)
}

// mayCall reports whether a request may use the whole API. One that brings a token must bring the right one.
func (s *Server) mayCall(r *http.Request) bool {
	if token := givenToken(r); token != "" {
		return s.isToken(token)
	}
	// A cookie, and being on this machine, also hold for a page of another site that a browser here has open.
	if isCrossOrigin(r) {
		return false
	}
	return s.hasCookie(r) || s.isLocal(r)
}

// mayOpen reports whether a request may open a page. A link from another site may, because that site cannot read the page.
func (s *Server) mayOpen(r *http.Request) bool {
	if token := r.URL.Query().Get("token"); token != "" {
		return s.isToken(token)
	}
	if token := bearer(r); token != "" {
		return s.isToken(token)
	}
	return s.hasCookie(r) || s.isLocal(r)
}

func (s *Server) isToken(token string) bool {
	return s.cfg.Token != "" && subtle.ConstantTimeCompare([]byte(token), []byte(s.cfg.Token)) == 1
}

func (s *Server) hasCookie(r *http.Request) bool {
	cookie, err := r.Cookie(tokenCookie)
	return err == nil && s.isToken(cookie.Value)
}

// isLocal reports whether a request comes from this machine to a name of this machine. The name counts because a site can
// point its own at 127.0.0.1.
func (s *Server) isLocal(r *http.Request) bool {
	return !s.cfg.RequireAuth && isLoopback(hostOf(r.RemoteAddr)) && isLoopback(hostOf(r.Host))
}

func (s *Server) isScreen(r *http.Request) bool {
	token := bearer(r)
	if token == "" {
		token = r.URL.Query().Get("screenToken")
	}
	return token != "" && hmac.Equal([]byte(token), []byte(s.screenToken(r.PathValue("ref"))))
}

// screenToken opens the view, act, and events of one session, by its id. It lasts as long as the server.
func (s *Server) screenToken(sessionID string) string {
	mac := hmac.New(sha256.New, s.screenKey)
	mac.Write([]byte(sessionID))
	return hex.EncodeToString(mac.Sum(nil))
}

// givenToken returns the token of a request. An event stream of a browser has no headers, so a query can carry it.
func givenToken(r *http.Request) string {
	if token := bearer(r); token != "" {
		return token
	}
	query := r.URL.Query()
	if token := query.Get("token"); token != "" {
		return token
	}
	return query.Get("screenToken")
}

func bearer(r *http.Request) string {
	header := r.Header.Get("Authorization")
	if header == "" {
		return ""
	}
	if scheme, token, _ := strings.Cut(header, " "); strings.EqualFold(scheme, "Bearer") && strings.TrimSpace(token) != "" {
		return strings.TrimSpace(token)
	}
	return header // no token of ours, and wrong as one
}

// isCrossOrigin reports whether a browser sent the request for a page of another origin, a sandboxed screen included.
func isCrossOrigin(r *http.Request) bool {
	switch r.Header.Get("Sec-Fetch-Site") {
	case "cross-site", "same-site":
		return true
	}
	origin := r.Header.Get("Origin")
	if origin == "" {
		return false
	}
	parsed, err := url.Parse(origin)
	return err != nil || !strings.EqualFold(parsed.Host, r.Host)
}

// isBrowser reports whether a page sent the request, and so a person.
func isBrowser(r *http.Request) bool {
	return r.Header.Get("Sec-Fetch-Site") != "" || r.Header.Get("Origin") != ""
}

func hostOf(address string) string {
	if host, _, err := net.SplitHostPort(address); err == nil {
		return host
	}
	return strings.Trim(address, "[]")
}

func isLoopback(host string) bool {
	if host == "" || strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
