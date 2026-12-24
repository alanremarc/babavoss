// The pages: the HUD shell, and the screen of a session with its bridge to the API.
package httpapi

import (
	"bytes"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path"
	"regexp"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

//go:embed screen.js
var screenBridge string

// screenConfig is what screen.js starts from.
type screenConfig struct {
	SessionID   string                `json:"sessionId"`
	ScreenToken string                `json:"screenToken"`
	Gen         int                   `json:"gen"`
	Route       string                `json:"route,omitempty"` // empty to follow the session's own
	Appearance  domain.AppearanceMode `json:"appearance"`
}

const screenSandboxCSP = "sandbox allow-scripts; frame-ancestors 'self'"

// screen serves the files of a skill's screen. Every response under /__screen/ runs in an opaque-origin CSP sandbox.
func (s *Server) screen(w http.ResponseWriter, r *http.Request) {
	header := w.Header()
	header.Set("Content-Security-Policy", screenSandboxCSP)
	header.Set("Referrer-Policy", "no-referrer")
	header.Set("X-Content-Type-Options", "nosniff")

	name := path.Clean("/" + r.PathValue("path"))[1:]
	if name == "" || strings.HasSuffix(r.PathValue("path"), "/") {
		name = path.Join(name, "index.html")
	}
	ext := strings.ToLower(path.Ext(name))
	isPage := ext == ".html" || ext == ".htm" || ext == ".xhtml"
	// The screen loads its non-page assets from an opaque origin, which no cookie reaches; every response still carries
	// the sandbox CSP so no asset (.svg, .htm, .HTML) can ever execute scripts on the daemon's origin.
	if isPage && !s.isScreen(r) && !s.mayOpen(r) {
		s.askForToken(w)
		return
	}
	if !isPage {
		// Whoever has the id was shown the page. A name can be guessed, so it gets the answer of one that does not exist.
		info, err := s.engine.GetSession(r.Context(), r.PathValue("ref"))
		if err != nil || info.Session.SessionID != r.PathValue("ref") {
			http.NotFound(w, r)
			return
		}
	}
	bundle, err := s.engine.SessionSkill(r.Context(), r.PathValue("ref"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	if !bundle.HasScreen || bundle.ScreenDir == "" {
		writePage(w, http.StatusNotFound, fmt.Sprintf("The skill %s has no screen.", bundle.Name))
		return
	}
	root, err := os.OpenRoot(bundle.ScreenDir) // no link leads out of it
	if err != nil {
		writeError(w, r, err)
		return
	}
	defer root.Close()

	header.Set("Cache-Control", "no-cache")
	header.Set("Access-Control-Allow-Origin", "*")
	if !isPage {
		serveFile(w, r, root.FS(), name)
		return
	}
	page, err := fs.ReadFile(root.FS(), name)
	if err != nil {
		writePage(w, http.StatusNotFound, "This screen has no such page.")
		return
	}
	info, err := s.engine.GetSession(r.Context(), r.PathValue("ref"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	if id := info.Session.SessionID; r.PathValue("ref") != id { // a name can change under an open screen
		header.Del("Access-Control-Allow-Origin")
		http.Redirect(w, r, (&url.URL{Path: "/__screen/" + id + "/" + r.PathValue("path"), RawQuery: r.URL.RawQuery}).String(), http.StatusTemporaryRedirect)
		return
	}
	settings, err := s.engine.Settings(r.Context())
	if err != nil {
		settings = domain.DefaultSettings()
	}
	bridge, err := script("window.__BABAVOSS_SCREEN__", screenConfig{
		SessionID: info.Session.SessionID, ScreenToken: s.screenToken(info.Session.SessionID),
		Gen: info.Session.Gen, Route: r.URL.Query().Get("route"), Appearance: settings.Appearance,
	}, screenBridge)
	if err != nil {
		writeError(w, r, err)
		return
	}
	header.Del("Access-Control-Allow-Origin") // the page carries a token
	header.Set("Cache-Control", "no-store")
	header.Set("Content-Type", "text/html; charset=utf-8")
	_, _ = w.Write(injectScript(page, bridge))
}

func (s *Server) hudAsset(w http.ResponseWriter, r *http.Request) {
	name := path.Clean("/" + r.PathValue("path"))[1:]
	if name == "" || path.Ext(name) == ".html" || path.Base(name) == ".gitkeep" {
		http.NotFound(w, r) // the shell is a page of its own
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	serveFile(w, r, s.hud, name)
}

func serveFile(w http.ResponseWriter, r *http.Request, files fs.FS, name string) {
	file, err := files.Open(name)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	content, seekable := file.(io.ReadSeeker)
	if err != nil || info.IsDir() || !seekable {
		http.NotFound(w, r)
		return
	}
	if kind := assetTypes[path.Ext(name)]; kind != "" {
		w.Header().Set("Content-Type", kind)
	} else if kind := mime.TypeByExtension(path.Ext(name)); kind != "" {
		w.Header().Set("Content-Type", kind)
	}
	http.ServeContent(w, r, name, info.ModTime(), content)
}

// assetTypes does not leave to the machine's own tables what a page cannot do without.
var assetTypes = map[string]string{
	".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
	".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm", ".woff2": "font/woff2",
}

// shell serves the HUD for its own routes and for the name of a session.
func (s *Server) shell(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if name != "" && !domain.IsValidSlug(strings.ToLower(name)) {
		http.NotFound(w, r)
		return
	}
	if !s.mayOpen(r) {
		s.askForToken(w)
		return
	}
	query := r.URL.Query()
	if token := query.Get("token"); token != "" {
		// The token leaves the address bar and stays with the browser.
		http.SetCookie(w, &http.Cookie{
			Name: tokenCookie, Value: token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode,
			Secure: strings.HasPrefix(baseURL(r), "https:"), MaxAge: 365 * 24 * 60 * 60,
		})
		query.Del("token")
		http.Redirect(w, r, (&url.URL{Path: r.URL.Path, RawQuery: query.Encode()}).String(), http.StatusSeeOther)
		return
	}

	settings, err := s.engine.Settings(r.Context())
	if err != nil {
		writeError(w, r, err)
		return
	}
	workdir := query.Get("workdir")
	if workdir == "" && name != "" {
		if info, err := s.engine.GetSession(r.Context(), name); err == nil {
			workdir = info.Session.Workdir
		}
	}
	bootstrap, err := script("window.__BABAVOSS_HUD__", ports.HudBootstrap{
		Port: s.cfg.Port, Token: s.cfg.Token, Version: s.cfg.Version, MachineName: s.cfg.MachineName,
		Settings: settings, InitialWorkdir: workdir,
	}, "")
	if err != nil {
		writeError(w, r, err)
		return
	}
	header := w.Header()
	header.Set("Content-Type", "text/html; charset=utf-8")
	header.Set("Cache-Control", "no-store")
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("Referrer-Policy", "no-referrer")
	header.Set("Content-Security-Policy", "frame-ancestors 'none'") // the page can do everything the token can
	_, _ = w.Write(injectScript(s.shellPage(), bootstrap))
}

// shellPage is the built index.html, or a page that loads whatever scripts and styles the build has.
func (s *Server) shellPage() []byte {
	if page, err := fs.ReadFile(s.hud, "index.html"); err == nil {
		return page
	}
	var styles, scripts strings.Builder
	entries, _ := fs.ReadDir(s.hud, ".") // the directory is part of the binary
	for _, entry := range entries {
		source := "/__hud/" + entry.Name()
		switch path.Ext(entry.Name()) {
		case ".css":
			fmt.Fprintf(&styles, "<link rel=\"stylesheet\" href=\"%s\">\n", source)
		case ".js":
			fmt.Fprintf(&scripts, "<script type=\"module\" src=\"%s\"></script>\n", source)
		}
	}
	body := `<div id="root"></div>`
	if scripts.Len() == 0 {
		body = "<p>This Baba Voss was built without its HUD. The CLI and the API work.</p>"
	}
	return []byte("<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n" +
		"<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Baba Voss</title>\n" +
		styles.String() + "</head>\n<body>\n" + body + "\n" + scripts.String() + "</body>\n</html>\n")
}

func (s *Server) askForToken(w http.ResponseWriter) {
	writePage(w, http.StatusUnauthorized, "This Baba Voss needs its token: open this address once with ?token= and the token at the end.")
}

func writePage(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	fmt.Fprintf(w, "<!doctype html>\n<meta charset=\"utf-8\">\n<title>Baba Voss</title>\n<p>%s</p>\n", message)
}

// script writes a script element that sets a global and then runs code. JSON escapes "<", so no value can end the element.
func script(global string, value any, code string) ([]byte, error) {
	raw, err := json.Marshal(value)
	if err != nil {
		return nil, err
	}
	return fmt.Appendf(nil, "<script>%s = %s;%s</script>", global, raw, code), nil
}

var pageStartRe = regexp.MustCompile(`(?is)<head(?:\s[^>]*)?>|<html(?:\s[^>]*)?>|<!doctype[^>]*>`)

// injectScript puts a script before every other one of a page.
func injectScript(page, script []byte) []byte {
	at := 0
	for _, match := range pageStartRe.FindAllIndex(page, 3) {
		at = match[1]
		if bytes.HasPrefix(bytes.ToLower(page[match[0]:]), []byte("<head")) {
			break
		}
	}
	return bytes.Join([][]byte{page[:at], script, page[at:]}, nil)
}
