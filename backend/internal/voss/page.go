// The origin of a baba: every baba has one of its own, from which the browser loads its page and nothing else.
package voss

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"net/url"
	"path"
	"slices"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/voss/studioembed"
)

// servedPage says what a page shows, so that its connection can only reach that.
type servedPage struct {
	babaID   string
	skill    string
	homeDir  string
	settings bool // it shows the settings of the skill, and belongs to no baba
}

// servedPages lists the pages that a browser loads or shows now, the latest one last. Pages that show the same share a token.
type servedPages struct {
	mu      sync.Mutex
	entries []*pageEntry
}

type pageEntry struct {
	servedPage
	token   string
	loading int // pages that were served and have not connected yet
	open    int
}

// serve notes a page the browser gets now, and returns the token its connection must bring.
func (p *servedPages) serve(page servedPage) string {
	p.mu.Lock()
	defer p.mu.Unlock()
	entry := &pageEntry{servedPage: page, token: randomHex(16)}
	if i := slices.IndexFunc(p.entries, func(e *pageEntry) bool { return e.servedPage == page }); i >= 0 {
		entry = p.entries[i]
		p.entries = slices.Delete(p.entries, i, i+1)
	}
	entry.loading++
	p.entries = append(p.entries, entry)
	return entry.token
}

func (p *servedPages) find(token string) (servedPage, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if i := p.index(token); i >= 0 {
		return p.entries[i].servedPage, true
	}
	return servedPage{}, false
}

func (p *servedPages) index(token string) int {
	return slices.IndexFunc(p.entries, func(e *pageEntry) bool { return e.token == token })
}

func (p *servedPages) connected(token string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if i := p.index(token); i >= 0 {
		p.entries[i].loading = max(0, p.entries[i].loading-1)
		p.entries[i].open++
	}
}

func (p *servedPages) left(token string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	i := p.index(token)
	if i < 0 {
		return
	}
	p.entries[i].open--
	if p.entries[i].open <= 0 && p.entries[i].loading == 0 {
		p.entries = slices.Delete(p.entries, i, i+1)
	}
}

// forget drops the pages of a baba that no longer runs.
func (p *servedPages) forget(babaID string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.entries = slices.DeleteFunc(p.entries, func(e *pageEntry) bool { return !e.settings && e.babaID == babaID })
}

// settingsHome is the home of the settings page an origin served last. The files of that page are asked for without it.
func (p *servedPages) settingsHome(skill, babaID string) string {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, e := range slices.Backward(p.entries) {
		if e.settings && e.skill == skill && e.babaID == babaID {
			return e.homeDir
		}
	}
	return ""
}

func isSettingsID(babaID string) bool {
	return babaID == "baba-settings" || strings.HasPrefix(babaID, "baba-settings-")
}

// pageError is an error with the HTTP status a browser gets.
type pageError struct {
	status int
	error
}

func pageErrorf(status int, format string, args ...any) error {
	return pageError{status, fmt.Errorf(format, args...)}
}

// serveOrigin answers a request to the origin of a baba, or of a skill's settings.
func (v *Voss) serveOrigin(w http.ResponseWriter, r *http.Request, skill, babaID string) {
	if r.URL.Path == "/__baba/ping" { // a page that lost its voss asks here until one answers
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusNoContent)
		return
	}
	if err := v.servePageFile(w, r, skill, babaID); err != nil {
		status := http.StatusInternalServerError
		var failed pageError
		if errors.As(err, &failed) {
			status = failed.status
		}
		http.Error(w, err.Error(), status)
	}
}

func (v *Voss) servePageFile(w http.ResponseWriter, r *http.Request, skill, babaID string) error {
	name := strings.TrimLeft(r.URL.Path, "/")
	if name == "" {
		name = "index.html"
	}
	isHTML := strings.EqualFold(path.Ext(name), ".html")

	page := servedPage{babaID: babaID, skill: skill}
	query := r.URL.Query()
	var program *contracts.DiscoveredSkill
	var err error
	if query.Get("__page") == "settings" || isSettingsID(babaID) {
		page.settings = true
		if query.Has("__page") || query.Has("__home") || query.Has("__homeDir") {
			page.homeDir = v.homeFrom(r.Context(), query.Get("__home"), query.Get("__homeDir"))
		} else {
			page.homeDir = v.pages.settingsHome(skill, babaID)
		}
		program, err = v.settingsProgram(r.Context(), page.homeDir, skill)
	} else {
		program, page.homeDir, err = v.pageProgram(r.Context(), babaID, skill, isHTML)
	}
	if err != nil {
		return err
	}

	notFound := pageErrorf(http.StatusNotFound, "Asset not found: %s", r.URL.Path)
	if path.Clean(name) == contracts.FirmwareFile { // a page gets no program
		return notFound
	}
	var data []byte
	if program.Folder == "" { // the file stands alone, without a screen
		err = fs.ErrNotExist
	} else {
		data, err = v.files.ReadInside(program.Folder, name)
	}
	switch {
	case errors.Is(err, fs.ErrNotExist) && name == "index.html" && !page.settings:
		data = []byte(noScreenHTML)
	case errors.Is(err, contracts.ErrOutside):
		return pageErrorf(http.StatusForbidden, "Forbidden")
	case errors.Is(err, fs.ErrNotExist):
		return notFound
	case err != nil:
		return pageErrorf(http.StatusInternalServerError, "Failed to read asset: %s", r.URL.Path)
	}

	header := w.Header()
	header.Set("Content-Type", studioembed.ContentType(name))
	header.Set("Cache-Control", "no-store")
	if program.About.CoopCoep {
		header.Set("Cross-Origin-Opener-Policy", "same-origin")
		header.Set("Cross-Origin-Embedder-Policy", "require-corp")
	}
	if isHTML {
		data = []byte(v.completePage(r, header, page, string(data)))
	}
	_, _ = w.Write(data)
	return nil
}

// noScreenHTML is the page of a baba without a screen. It gets the page script like any other, so the key of Studio's
// palette works from here too.
const noScreenHTML = `<!doctype html>
<html lang="en">
<head>
  <title>No screen</title>
</head>
<body style="margin:0;display:grid;place-content:center;min-height:100vh;font:14px/1.6 system-ui,sans-serif;color:GrayText">
  <p>This baba has no screen. An agent reads it as text.</p>
</body>
</html>
`

// completePage adds to a page's HTML what makes it a screen: its script, its settings, and the token of its connection.
func (v *Voss) completePage(r *http.Request, header http.Header, page servedPage, html string) string {
	token := v.pages.serve(page)
	// connect-src keeps every outside connection on host.*, where it is measured. data: and blob: never leave the page.
	header.Set("Content-Security-Policy", fmt.Sprintf(
		"frame-ancestors http://localhost:%d http://127.0.0.1:%d; connect-src 'self' ws://%s data: blob:",
		v.port(), v.port(), r.Host,
	))
	header.Set("X-Baba-Token", token)

	settings, err := v.studioSettings(r.Context(), page.homeDir)
	if err != nil {
		settings = contracts.DefaultStudioSettings
	}
	script := pageConfig{
		Page:     "screen",
		RPCURL:   fmt.Sprintf("ws://%s/__baba/rpc?token=%s", r.Host, url.QueryEscape(token)),
		Skill:    page.skill,
		BabaID:   page.babaID,
		Settings: &settings,
	}
	if page.settings {
		script.Page = "settings"
	}
	if own, err := v.skillSettings(r.Context(), page.skill, page.homeDir); err == nil {
		script.SkillSettings = &own
	}
	return addPageScript(html, script)
}

// settingsProgram returns the code of the skill itself, since a settings page belongs to no baba.
func (v *Voss) settingsProgram(ctx context.Context, homeDir, name string) (*contracts.DiscoveredSkill, error) {
	skill, err := v.findSkill(ctx, homeDir, name)
	if err != nil || skill == nil {
		return nil, pageErrorf(http.StatusNotFound, `Skill "%s" not found`, name)
	}
	if skill.Broken != "" {
		return nil, pageError{http.StatusUnprocessableEntity, cannotUse(skill)}
	}
	return skill, nil
}

// pageProgram returns the baba's own code and its home. A page about to load wakes the baba first.
func (v *Voss) pageProgram(ctx context.Context, babaID, skillName string, loading bool) (*contracts.DiscoveredSkill, string, error) {
	baba, err := v.knownBaba(ctx, babaID)
	if err != nil {
		return nil, "", err
	}
	if baba == nil && loading {
		if skill, err := v.findSkill(ctx, v.defaultHomeDir, skillName); err == nil && skill != nil {
			baba = v.meet(babaID, skillName, v.defaultHomeDir)
		}
	}
	if baba == nil || baba.skill != skillName {
		return nil, "", pageErrorf(http.StatusNotFound, `Skill "%s" not found`, skillName)
	}
	if loading {
		var refused refusal
		if err := v.prepareForPage(ctx, baba); errors.As(err, &refused) {
			return nil, "", pageError{refused.status, err}
		} else if err != nil {
			return nil, "", pageError{errorStatus(errorShape(err)), err}
		}
	}
	program := v.ownProgram(baba)
	if program == nil {
		return nil, "", pageErrorf(http.StatusNotFound, `Baba "%s" is not open`, babaID)
	}
	return program, baba.facts().homeDir, nil
}
