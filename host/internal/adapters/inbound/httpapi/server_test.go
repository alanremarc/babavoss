// Tests of the HTTP API and its streams against a real engine with a small program.
package httpapi_test

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/adapters/inbound/httpapi"
	"github.com/alanremarc/babavoss/host/internal/app"
	"github.com/alanremarc/babavoss/host/internal/app/apptest"
	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const token = "the-token"

type bench struct {
	*testing.T
	url    string
	skills *apptest.Skills
	host   *apptest.HostIO
	engine *app.Engine
}

func newBench(t *testing.T, change ...func(*httpapi.Config)) *bench {
	t.Helper()
	b := &bench{T: t, skills: apptest.NewSkills(), host: &apptest.HostIO{}}
	b.engine = app.New(app.Config{
		Store: apptest.NewStore(), Skills: b.skills, VM: &apptest.Runner{}, HostIO: b.host, Config: &apptest.Config{},
	})
	cfg := httpapi.Config{Port: 4242, Token: token, Version: "1.2.3", MachineName: "rocket", Ephemeral: true}
	for _, set := range change {
		set(&cfg)
	}
	server := httptest.NewServer(httpapi.NewServer(cfg, b.engine).Handler())
	b.url = server.URL
	t.Cleanup(func() {
		if err := b.engine.Close(context.Background()); err != nil { // ends the streams, which the server waits for
			t.Errorf("close: %v", err)
		}
		server.Close()
	})
	return b
}

type answer struct {
	status int
	header http.Header
	body   string
}

func (a answer) into(t *testing.T, value any) {
	t.Helper()
	if err := json.Unmarshal([]byte(a.body), value); err != nil {
		t.Fatalf("%v in %s", err, a.body)
	}
}

// send makes a request. Headers are "Name: value".
func (b *bench) send(method, path, body string, headers ...string) answer {
	b.Helper()
	request, err := http.NewRequestWithContext(b.Context(), method, b.url+path, strings.NewReader(body))
	if err != nil {
		b.Fatal(err)
	}
	for _, header := range headers {
		name, value, _ := strings.Cut(header, ": ")
		if name == "Host" {
			request.Host = value
		}
		request.Header.Set(name, value)
	}
	client := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Do(request)
	if err != nil {
		b.Fatal(err)
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(response.Body)
	if err != nil {
		b.Fatal(err)
	}
	return answer{response.StatusCode, response.Header, string(raw)}
}

func (b *bench) want(status int, got answer) answer {
	b.Helper()
	if got.status != status {
		b.Fatalf("got %d, want %d: %s", got.status, status, got.body)
	}
	return got
}

func (b *bench) board() ports.SessionSummary {
	b.Helper()
	var session ports.SessionSummary
	b.want(201, b.send("POST", "/__api/sessions", `{"skill":"board","name":"kizi"}`)).into(b.T, &session)
	return session
}

type events struct {
	*testing.T
	lines *bufio.Reader
}

func (b *bench) stream(path string, headers ...string) *events {
	b.Helper()
	ctx, cancel := context.WithTimeout(b.Context(), 10*time.Second)
	b.Cleanup(cancel)
	request, err := http.NewRequestWithContext(ctx, "GET", b.url+path, nil)
	if err != nil {
		b.Fatal(err)
	}
	for _, header := range headers {
		name, value, _ := strings.Cut(header, ": ")
		request.Header.Set(name, value)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		b.Fatal(err)
	}
	b.Cleanup(func() { response.Body.Close() })
	if response.StatusCode != 200 || !strings.HasPrefix(response.Header.Get("Content-Type"), "text/event-stream") {
		b.Fatalf("no stream: %d %s", response.StatusCode, response.Header)
	}
	return &events{b.T, bufio.NewReader(response.Body)}
}

func (e *events) next(kind string, into any) {
	e.Helper()
	current := ""
	for {
		line, err := e.lines.ReadString('\n')
		if err != nil {
			e.Fatalf("no %s came: %v", kind, err)
		}
		line = strings.TrimSuffix(line, "\n")
		if name, ok := strings.CutPrefix(line, "event: "); ok {
			current = name
		}
		if data, ok := strings.CutPrefix(line, "data: "); ok && current == kind {
			if err := json.Unmarshal([]byte(data), into); err != nil {
				e.Fatal(err)
			}
			return
		}
	}
}

func TestDaemonRoutes(t *testing.T) {
	stopped := make(chan struct{})
	b := newBench(t, func(cfg *httpapi.Config) { cfg.OnShutdown = func() { close(stopped) } })
	b.board()

	var ping ports.PingResponse
	b.want(200, b.send("GET", "/__api/ping", "")).into(t, &ping)
	if !ping.OK || ping.PID != os.Getpid() || ping.Port != 4242 || ping.Version != "1.2.3" {
		t.Fatalf("got %+v", ping)
	}
	var status ports.StatusResponse
	b.want(200, b.send("GET", "/__api/status", "")).into(t, &status)
	if status.TotalSessions != 1 || status.ActiveSessions != 1 || status.URL != b.url || !status.Ephemeral || status.MemoryBytes == 0 {
		t.Fatalf("got %+v", status)
	}
	var settings domain.Settings
	b.want(200, b.send("PATCH", "/__api/settings", `{"appearance":"dark"}`)).into(t, &settings)
	b.want(200, b.send("GET", "/__api/settings", "")).into(t, &settings)
	if settings.Appearance != domain.AppearanceDark || !settings.ShowBar {
		t.Fatalf("got %+v", settings)
	}
	b.want(400, b.send("PATCH", "/__api/settings", `{"appearance":"pink"}`))
	b.want(403, b.send("POST", "/__api/service", `{"action":"install"}`))
	if got := b.want(404, b.send("GET", "/__api/nothing", "")); !strings.Contains(got.body, `"E_NOT_FOUND"`) {
		t.Fatal(got.body)
	}
	b.want(200, b.send("POST", "/__api/shutdown", ""))
	select {
	case <-stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("it was not told to stop")
	}
}

func TestEmptyListsAreNotNull(t *testing.T) {
	b := newBench(t)
	b.skills.Remove(apptest.Skill)
	for path, want := range map[string]string{
		"/__api/skills": `{"skills":[]}`, "/__api/sessions": `{"sessions":[]}`, "/__api/workdirs": `{"workdirs":[],"worktrees":[]}`,
		"/__api/audit/events": `{"events":[]}`, "/__api/journals": `{"entries":[]}`,
	} {
		if got := b.want(200, b.send("GET", path, "")); strings.TrimSpace(got.body) != want {
			t.Errorf("%s: got %s", path, got.body)
		}
	}
	b.skills.Put(apptest.Bundle("v1", "board/1"))
	b.board()
	if got := b.want(200, b.send("GET", "/__api/sessions/kizi/snapshots", "")); strings.TrimSpace(got.body) != `{"snapshots":[]}` {
		t.Error(got.body)
	}
}

func TestSessionRoutes(t *testing.T) {
	b := newBench(t)
	kizi := b.board()
	if kizi.URL != b.url+"/kizi" || kizi.ScreenURL != b.url+"/__screen/"+kizi.SessionID+"/" || kizi.AvatarURL != "" {
		t.Fatalf("got %+v", kizi)
	}
	b.want(409, b.send("POST", "/__api/sessions", `{"skill":"board","name":"kizi"}`))
	b.want(400, b.send("POST", "/__api/sessions", `{`))
	b.want(400, b.send("GET", "/__api/sessions/board", ""))
	b.want(404, b.send("GET", "/__api/sessions/nobody", ""))

	var session ports.SessionSummary
	b.want(200, b.send("POST", "/__api/sessions/kizi/act", `{"action":"add","payload":{"text":"pear"}}`))
	b.want(200, b.send("POST", "/__api/sessions/kizi/reset", "")).into(t, &session)
	if session.Gen != 2 || !session.CanUndo {
		t.Fatalf("got %+v", session)
	}
	b.want(200, b.send("POST", "/__api/sessions/kizi/undo", `{"gen":1}`)).into(t, &session)
	if session.Gen != 3 || session.Title != "1 items" {
		t.Fatalf("got %+v", session)
	}
	b.want(201, b.send("POST", "/__api/sessions/kizi/fork", `{"name":"copy"}`))
	b.want(200, b.send("POST", "/__api/sessions/copy/rename", `{"name":"other"}`))
	b.want(200, b.send("POST", "/__api/sessions/kizi/close", "")).into(t, &session)
	if session.Status != domain.StatusIdle {
		t.Fatalf("got %+v", session)
	}
	b.want(200, b.send("POST", "/__api/sessions/kizi/reload", "")).into(t, &session)
	if session.Status != domain.StatusActive {
		t.Fatalf("got %+v", session)
	}

	exported := b.want(200, b.send("GET", "/__api/sessions/kizi/export", ""))
	b.want(201, b.send("POST", "/__api/sessions/import", exported.body)).into(t, &session)
	if session.Name == "kizi" || session.Gen != 3 {
		t.Fatalf("got %+v", session)
	}
	for query, want := range map[string]int{"": 3, "?q=pear": 3, "?q=plum": 0, "?status=active": 1, "?workdir=/x": 0, "?limit=2": 2} {
		var list ports.SessionsResponse
		b.want(200, b.send("GET", "/__api/sessions"+query, "")).into(t, &list)
		if len(list.Sessions) != want {
			t.Errorf("%q: got %d sessions, want %d", query, len(list.Sessions), want)
		}
	}
	b.want(200, b.send("DELETE", "/__api/sessions/kizi", ""))
	b.want(404, b.send("GET", "/__api/sessions/kizi", ""))

	b.want(201, b.send("POST", "/__api/journals", `{"target":"other","text":"slow"}`))
	var journals ports.JournalsResponse
	b.want(200, b.send("GET", "/__api/journals?skill=board", "")).into(t, &journals)
	var audit ports.AuditEventsResponse
	b.want(200, b.send("GET", "/__api/audit/events?kind=act&sessionId="+kizi.SessionID, "")).into(t, &audit)
	if len(journals.Entries) != 1 || len(audit.Events) != 3 || audit.Events[0].Action != "undo" {
		t.Fatalf("got %+v and %+v", journals, audit)
	}
}

func TestView(t *testing.T) {
	b := newBench(t)
	b.board()
	b.send("GET", "/__api/sessions/kizi/view", "")
	b.send("POST", "/__api/sessions/kizi/act", `{"action":"add","payload":{"text":"a"}}`)

	var view ports.ViewResponse
	b.want(200, b.send("GET", "/__api/sessions/kizi/view?since=0", "")).into(t, &view)
	if view.Gen != 1 || view.Full || view.SinceGen == nil || view.Diff == nil || view.View.Title != "1 items" || view.Session.Name != "kizi" {
		t.Fatalf("got %+v", view)
	}
	text := b.want(200, b.send("GET", "/__api/sessions/kizi/view?route=/log", "", "Accept: text/plain"))
	if text.header.Get("Content-Type") != "text/plain; charset=utf-8" || text.header.Get("X-Babavoss-Gen") != "1" ||
		!strings.HasPrefix(text.body, "kizi (board) /log @ gen 1 — 1 items\n") {
		t.Fatalf("got %v\n%s", text.header, text.body)
	}
	b.want(400, b.send("GET", "/__api/sessions/kizi/view?since=x", ""))
	if got := b.want(400, b.send("GET", "/__api/sessions/board/view", "", "Accept: text/plain")); !strings.HasPrefix(got.body, "E_SKILL_NAME: ") {
		t.Fatal(got.body)
	}
}

func TestAct(t *testing.T) {
	b := newBench(t)
	b.board()
	var done ports.ActResponse
	b.want(200, b.send("POST", "/__api/sessions/kizi/act", `{"steps":[{"action":"add","payload":{"text":"a"}},{"action":"add","payload":{"text":"b"}}],"ifGen":0}`)).into(t, &done)
	if !done.OK || done.Status != 200 || done.Gen != 2 || done.Result.Summary != "added b" || done.Session.Gen != 2 || done.View == nil {
		t.Fatalf("got %+v", done)
	}
	var refused ports.ActResponse
	b.want(422, b.send("POST", "/__api/sessions/kizi/act", `{"action":"add"}`)).into(t, &refused)
	if refused.OK || refused.Status != 422 || refused.Gen != 2 || refused.Result.Reason != "text is missing" {
		t.Fatalf("got %+v", refused)
	}
	var conflict ports.ConflictResponse
	b.want(409, b.send("POST", "/__api/sessions/kizi/act", `{"action":"clear","ifGen":1}`)).into(t, &conflict)
	if conflict.Code != domain.E_CONFLICT || conflict.ExpectedGen != 1 || conflict.CurrentGen != 2 || conflict.Diff == nil || conflict.Text == "" {
		t.Fatalf("got %+v", conflict)
	}
	b.want(400, b.send("POST", "/__api/sessions/kizi/act", `{}`))
	b.want(400, b.send("POST", "/__api/sessions/kizi/act", `{"action":"add","steps":[{"action":"add"}]}`))
	b.want(500, b.send("POST", "/__api/sessions/kizi/act", `{"action":"crash"}`))
}

func TestSessionEvents(t *testing.T) {
	b := newBench(t)
	b.board()
	viewer := b.stream("/__api/sessions/kizi/events?viewer=1")
	var change ports.SSEViewChangeEvent
	viewer.next("view_change", &change)
	if change.Gen != 0 {
		t.Fatalf("got %+v", change)
	}
	var session ports.SessionSummary
	b.send("GET", "/__api/sessions/kizi", "").into(t, &session)
	if session.Viewers != 1 {
		t.Fatalf("got %d viewers", session.Viewers)
	}

	silent := b.stream("/__api/sessions/kizi/events?since=0")
	b.send("POST", "/__api/sessions/kizi/act", `{"action":"add","payload":{"text":"a"}}`)
	silent.next("view_change", &change)
	if change.Gen != 1 || change.Diff == nil || !strings.Contains(change.Text, "changes since gen 0") {
		t.Fatalf("got %+v", change)
	}
	b.send("POST", "/__api/sessions/kizi/act", `{"action":"add","payload":{"text":"b"}}`)
	b.stream("/__api/sessions/kizi/events?since=0").next("view_change", &change)
	if change.Gen != 2 || change.Diff == nil || change.Diff.FromGen != 0 {
		t.Fatalf("a late reader gets everything it missed, not %+v", change)
	}

	b.skills.Put(apptest.Bundle("v2", "board/1"))
	var reload ports.SSEReloadEvent
	viewer.next("reload", &reload)
	if reload.Gen != 2 {
		t.Fatalf("got %+v", reload)
	}
	b.send("PATCH", "/__api/settings", `{"appearance":"light"}`)
	var settings domain.Settings
	viewer.next("appearance", &settings)
	b.want(404, b.send("GET", "/__api/sessions/nobody/events", ""))
}

// A wait must not miss what changed before it began, also when the gen stayed.
func TestSessionEventsSince(t *testing.T) {
	b := newBench(t)
	b.board()
	b.want(200, b.send("POST", "/__api/sessions/kizi/act", `{"action":"call","payload":{"call":"host.fs.watch","params":{"path":"notes"}}}`))
	b.send("GET", "/__api/sessions/kizi/view", "")
	b.host.Calls()[0].EmitWatch(domain.FsWatchEvent{WatchID: "w1", Path: "notes/a.md", EventType: "change"})

	var change ports.SSEViewChangeEvent
	b.stream("/__api/sessions/kizi/events?since=1").next("view_change", &change)
	if change.Gen != 1 || change.Diff != nil || !strings.Contains(change.Text, "Files changed: 1") {
		t.Fatalf("got %+v", change)
	}

	// Nobody read this route at gen 1, so what changed since is not known. The first stream makes it known.
	change = ports.SSEViewChangeEvent{}
	b.stream("/__api/sessions/kizi/events?since=1&route=/log").next("view_change", &change)
	if change.Gen != 1 || change.Diff != nil || change.View.Route != "/log" {
		t.Fatalf("got %+v", change)
	}
	silent := b.stream("/__api/sessions/kizi/events?since=1&route=/log")
	b.want(200, b.send("POST", "/__api/sessions/kizi/act", `{"action":"add","payload":{"text":"a"}}`))
	change = ports.SSEViewChangeEvent{}
	silent.next("view_change", &change)
	if change.Gen != 2 || change.Diff == nil || change.Diff.FromGen != 1 {
		t.Fatalf("got %+v", change)
	}

	var failure ports.SSESessionErrorEvent
	b.stream("/__api/sessions/kizi/events?viewer=1&route=/broken").next("session_error", &failure)
	b.stream("/__api/sessions/kizi/events?since=2&route=/broken").next("session_error", &failure)
	if failure.Code != domain.E_PROGRAM {
		t.Fatalf("got %+v", failure)
	}
}

func TestGlobalEvents(t *testing.T) {
	b := newBench(t)
	stream := b.stream("/__api/events")
	id := b.board().SessionID
	var event ports.SSEGlobalEvent
	for event.Type != ports.SessionsChanged {
		stream.next("global", &event)
	}
	if event.SessionID != id {
		t.Fatalf("got %+v", event)
	}
}

func TestWhoMayCall(t *testing.T) {
	open := newBench(t)
	closed := newBench(t, func(cfg *httpapi.Config) { cfg.RequireAuth = true })
	exposed := newBench(t, func(cfg *httpapi.Config) { cfg.BindHost = "0.0.0.0" })
	tokenless := newBench(t, func(cfg *httpapi.Config) { cfg.RequireAuth, cfg.Token = true, "" })
	good := "Authorization: Bearer " + token
	for _, c := range []struct {
		name    string
		b       *bench
		status  int
		headers []string
	}{
		{"this machine", open, 200, nil},
		{"the HUD", open, 200, []string{"Origin: " + open.url, "Sec-Fetch-Site: same-origin"}},
		{"a wrong token", open, 401, []string{"Authorization: Bearer nope"}},
		{"another site", open, 401, []string{"Origin: https://evil.example"}},
		{"another site without an origin", open, 401, []string{"Sec-Fetch-Site: cross-site"}},
		{"another port of this machine", open, 401, []string{"Sec-Fetch-Site: same-site"}},
		{"a sandboxed page", open, 401, []string{"Origin: null"}},
		{"a name that leads here", open, 401, []string{"Host: evil.example"}},
		{"the token from elsewhere", open, 200, []string{good, "Host: rocket.example"}},
		{"no token where it is asked", closed, 401, nil},
		{"the token where it is asked", closed, 200, []string{good}},
		{"the cookie", closed, 200, []string{"Cookie: babavoss_token=" + token}},
		{"the cookie from another site", closed, 401, []string{"Cookie: babavoss_token=" + token, "Origin: https://evil.example"}},
		{"no token on a network", exposed, 401, nil},
		{"a server that has no token", tokenless, 401, []string{"Authorization: Bearer "}},
	} {
		if got := c.b.send("GET", "/__api/sessions", "", c.headers...); got.status != c.status {
			t.Errorf("%s: got %d, want %d", c.name, got.status, c.status)
		}
	}
	closed.want(200, closed.send("GET", "/__api/ping", ""))
	closed.want(200, closed.send("GET", "/__api/sessions?token="+token, ""))
	// Pages: a link may come from anywhere, but a foreign name may not read the token in them.
	open.want(200, open.send("GET", "/", "", "Sec-Fetch-Site: cross-site"))
	open.want(401, open.send("GET", "/", "", "Host: evil.example"))
	closed.want(401, closed.send("GET", "/", ""))
	got := closed.want(303, closed.send("GET", "/kizi?workdir=%2Fw&token="+token, ""))
	if got.header.Get("Location") != "/kizi?workdir=%2Fw" || !strings.Contains(got.header.Get("Set-Cookie"), "HttpOnly; SameSite=Strict") {
		t.Fatalf("got %v", got.header)
	}
}

// screen gives the board a screen and returns the token that its page carries.
func (b *bench) screen(page string) (sessionID, screenToken string, served answer) {
	b.Helper()
	dir := b.TempDir()
	for name, content := range map[string]string{"index.html": page, "app.js": "start()", "deep/more.css": "a{}"} {
		path := filepath.Join(dir, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			b.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
			b.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(filepath.Dir(dir), "secret"), []byte("secret"), 0o644); err != nil {
		b.Fatal(err)
	}
	if err := os.Symlink("../secret", filepath.Join(dir, "link")); err != nil {
		b.Fatal(err)
	}
	bundle := apptest.Bundle("v1", "board/1")
	bundle.HasScreen, bundle.ScreenDir = true, dir
	b.skills.Put(bundle)
	id := b.board().SessionID
	served = b.want(200, b.send("GET", "/__screen/"+id+"/", ""))
	found := regexp.MustCompile(`"screenToken":"(\w+)"`).FindStringSubmatch(served.body)
	if found == nil {
		b.Fatalf("no token in %s", served.body)
	}
	return id, found[1], served
}

func TestScreenPage(t *testing.T) {
	b := newBench(t)
	id, screenToken, page := b.screen("<!doctype html>\n<html>\n<head><script src=app.js></script></head><body></body></html>")
	bridge, own := strings.Index(page.body, "__babavossScreen"), strings.Index(page.body, "src=app.js")
	if bridge < 0 || bridge > own || !strings.HasPrefix(page.body, "<!doctype html>\n<html>\n<head><script>") {
		t.Fatalf("the bridge must come first:\n%s", page.body)
	}
	if page.header.Get("Content-Security-Policy") != "sandbox allow-scripts; frame-ancestors 'self'" || page.header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("got %v", page.header)
	}
	file := b.want(200, b.send("GET", "/__screen/"+id+"/app.js", "", "Origin: null"))
	if file.body != "start()" || file.header.Get("Access-Control-Allow-Origin") != "*" ||
		!strings.HasPrefix(file.header.Get("Content-Type"), "text/javascript") ||
		file.header.Get("Content-Security-Policy") != "sandbox allow-scripts; frame-ancestors 'self'" {
		t.Fatalf("got %+v", file)
	}
	b.want(200, b.send("GET", "/__screen/"+id+"/deep/more.css", ""))
	for _, path := range []string{"link", "nothing.js", "..%2fsecret", "deep", "nothing.html"} {
		b.want(404, b.send("GET", "/__screen/"+id+"/"+path, ""))
	}
	if got := b.want(307, b.send("GET", "/__screen/kizi/?route=/log", "")); got.header.Get("Location") != "/__screen/"+id+"/?route=/log" {
		t.Fatalf("got %v", got.header)
	}

	// A frame cannot open its page again after a restart, so it asks the page around it.
	if !strings.Contains(page.body, `postMessage({ type: "babavoss:reload-screen" }, "*")`) {
		t.Fatal("the bridge does not ask to be loaded again")
	}

	closed := newBench(t, func(cfg *httpapi.Config) { cfg.RequireAuth = true })
	closed.want(401, closed.send("GET", "/__screen/"+id+"/", ""))
	closed.want(401, closed.send("GET", "/__screen/"+id+"/?screenToken="+screenToken, "")) // of another server
}

// The files of a screen need no token, so they must not tell which names are taken.
func TestScreenFilesTellNoNames(t *testing.T) {
	b := newBench(t, func(cfg *httpapi.Config) { cfg.RequireAuth = true })
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "app.js"), []byte("start()"), 0o644); err != nil {
		t.Fatal(err)
	}
	bundle := apptest.Bundle("v1", "board/1")
	bundle.HasScreen, bundle.ScreenDir = true, dir
	b.skills.Put(bundle)
	var session ports.SessionSummary
	b.want(201, b.send("POST", "/__api/sessions", `{"skill":"board","name":"kizi"}`, "Authorization: Bearer "+token)).into(t, &session)

	b.want(200, b.send("GET", "/__screen/"+session.SessionID+"/app.js", "", "Origin: null"))
	unknown := b.want(404, b.send("GET", "/__screen/nobody/app.js", "", "Origin: null"))
	for _, ref := range []string{"kizi", "KIZI", "board"} {
		if got := b.want(404, b.send("GET", "/__screen/"+ref+"/app.js", "", "Origin: null")); got.body != unknown.body {
			t.Errorf("%s: %q tells more than %q", ref, got.body, unknown.body)
		}
	}
}

func TestScreenToken(t *testing.T) {
	b := newBench(t)
	id, screenToken, _ := b.screen("<p>hi</p>")
	var other ports.SessionSummary
	b.want(201, b.send("POST", "/__api/sessions", `{"skill":"board","name":"other"}`)).into(t, &other)
	from := []string{"Origin: null", "Sec-Fetch-Site: cross-site", "Authorization: Bearer " + screenToken}
	path := "/__api/sessions/" + id

	for _, operation := range []string{"view", "act", "events"} {
		got := b.want(204, b.send("OPTIONS", path+"/"+operation, "", "Origin: null", "Access-Control-Request-Method: POST"))
		if got.header.Get("Access-Control-Allow-Origin") != "*" || got.header.Get("Access-Control-Allow-Methods") != "GET, POST, OPTIONS" ||
			got.header.Get("Access-Control-Allow-Headers") != "Authorization, Content-Type" {
			t.Fatalf("got %v", got.header)
		}
	}
	if got := b.want(200, b.send("GET", path+"/view", "", from...)); got.header.Get("Access-Control-Allow-Origin") != "*" {
		t.Fatalf("got %v", got.header)
	}
	b.want(200, b.send("GET", path+"/view?screenToken="+screenToken, "", from[:2]...))
	b.want(200, b.send("POST", path+"/act", `{"action":"add","payload":{"text":"a"},"actor":"agent"}`, from...))
	b.want(422, b.send("POST", path+"/act", `{"action":"add"}`, from...))
	var change ports.SSEViewChangeEvent
	b.stream(path+"/events?viewer=1&screenToken="+screenToken, from[:2]...).next("view_change", &change)
	if change.Gen != 1 {
		t.Fatalf("got %+v", change)
	}
	var audit ports.AuditEventsResponse
	b.send("GET", "/__api/audit/events?kind=act", "").into(t, &audit)
	if audit.Events[0].Actor != domain.ActorPerson {
		t.Fatalf("a screen is a person's, not %q", audit.Events[0].Actor)
	}

	b.want(401, b.send("GET", path+"/view", "", from[:2]...))
	b.want(401, b.send("GET", path+"/view", "", "Origin: null", "Authorization: Bearer x"))
	for _, request := range [][2]string{
		{"GET", "/__api/sessions/" + other.SessionID + "/view"}, {"GET", "/__api/sessions/kizi/view"}, {"GET", path},
		{"DELETE", path}, {"POST", path + "/reset"}, {"GET", path + "/export"}, {"GET", "/__api/sessions"},
		{"GET", "/__api/events"}, {"PATCH", "/__api/settings"}, {"POST", "/__api/shutdown"}, {"GET", "/__api/status?screenToken=" + screenToken},
	} {
		b.want(401, b.send(request[0], request[1], "", from...))
		b.want(401, b.send(request[0], request[1], "", from[2])) // also without what a browser adds
	}
	if got := b.send("GET", "/__api/sessions", "", "Origin: null"); got.header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("only the routes of a screen answer another origin")
	}
}

func TestShell(t *testing.T) {
	b := newBench(t)
	b.want(201, b.send("POST", "/__api/sessions", `{"skill":"board","name":"kizi","workdir":"/work/</script>"}`))
	for _, path := range []string{"/", "/kizi", "/-/audit", "/-/settings"} {
		got := b.want(200, b.send("GET", path, ""))
		found := regexp.MustCompile(`<script>window\.__BABAVOSS_HUD__ = (.*?);</script>`).FindStringSubmatch(got.body)
		if found == nil {
			t.Fatalf("%s: got %s", path, got.body)
		}
		var bootstrap ports.HudBootstrap
		if err := json.Unmarshal([]byte(found[1]), &bootstrap); err != nil {
			t.Fatal(err)
		}
		if bootstrap.Port != 4242 || bootstrap.Token != token || bootstrap.MachineName != "rocket" || !bootstrap.Settings.ShowBar {
			t.Fatalf("got %+v", bootstrap)
		}
		if want := map[bool]string{true: "/work/</script>"}[path == "/kizi"]; bootstrap.InitialWorkdir != want {
			t.Fatalf("%s: got workdir %q", path, bootstrap.InitialWorkdir)
		}
	}
	for _, path := range []string{"/favicon.ico", "/-/nothing", "/__hud/nothing.js", "/__hud/.gitkeep", "/__hud/"} {
		b.want(404, b.send("GET", path, ""))
	}
}

func TestAvatar(t *testing.T) {
	b := newBench(t)
	b.want(404, b.send("GET", "/__api/skills/board/avatar", ""))
	bundle := apptest.Bundle("v1", "board/1")
	bundle.AvatarSVG = "<svg/>"
	b.skills.Put(bundle)
	var skills ports.SkillsResponse
	b.send("GET", "/__api/skills", "").into(t, &skills)
	if len(skills.Skills) != 1 || skills.Skills[0].AvatarURL != b.url+"/__api/skills/board/avatar" || skills.Skills[0].Description != "Keeps a list" {
		t.Fatalf("got %+v", skills)
	}
	got := b.want(200, b.send("GET", "/__api/skills/board/avatar", ""))
	if !bytes.Equal([]byte(got.body), []byte("<svg/>")) || got.header.Get("Content-Type") != "image/svg+xml" {
		t.Fatalf("got %+v", got)
	}
}
