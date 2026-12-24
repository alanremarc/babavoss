// Tests of every host call against real files, processes, and an HTTP server.
package hostio

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// everything declares the whole workdir.
var everything = &domain.DeclaredPaths{Read: []string{"."}, Write: []string{"."}, Watch: []string{"."}}

func session(workdir string, paths *domain.DeclaredPaths) ports.HostCallContext {
	return ports.HostCallContext{SessionID: "s1", Skill: "test", Workdir: workdir, Paths: paths}
}

func call(e *Executor, name domain.HostCallName, params any, hctx ports.HostCallContext) (any, error) {
	raw, err := json.Marshal(params)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	return e.Execute(ctx, name, raw, hctx)
}

func must[T any](t *testing.T) func(result any, err error) T {
	return func(result any, err error) T {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return result.(T)
	}
}

func wantCode(t *testing.T, what string, err error, code domain.ErrorCode) {
	t.Helper()
	var failure *domain.Error
	if !errors.As(err, &failure) || failure.Code != code {
		t.Errorf("%s: error = %v, want %s", what, err, code)
	}
}

func put(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func link(t *testing.T, target, path string) {
	t.Helper()
	if err := os.Symlink(target, path); err != nil {
		t.Fatal(err)
	}
}

func text(value string) *string { return &value }

func TestAnUntrustedHostMakesNoCalls(t *testing.T) {
	e := New(Options{UntrustedRemote: true})
	for _, name := range domain.HostCallNames {
		_, err := call(e, name, map[string]any{"path": "a", "command": "true", "url": "http://127.0.0.1"}, session(t.TempDir(), everything))
		wantCode(t, string(name), err, domain.E_OFF)
	}
}

func TestReadWriteAndRemove(t *testing.T) {
	e, dir := New(Options{}), t.TempDir()
	hctx := session(dir, everything)

	wrote := must[domain.FsWriteResult](t)(call(e, domain.CallFsWrite, domain.FsWriteParams{Path: "a/b/note.md", Content: text("її")}, hctx))
	if wrote.Path != "a/b/note.md" || *wrote.BytesWritten != 4 || wrote.Removed {
		t.Fatalf("write = %+v", wrote)
	}
	must[domain.FsWriteResult](t)(call(e, domain.CallFsWrite, domain.FsWriteParams{Path: "a/raw", Content: text("/wA="), Encoding: "base64"}, hctx))
	if raw, _ := os.ReadFile(filepath.Join(dir, "a/raw")); string(raw) != "\xff\x00" {
		t.Fatalf("raw = %q", raw)
	}
	if got := must[domain.FsReadResult](t)(call(e, domain.CallFsRead, domain.FsReadParams{Path: "a/b/note.md"}, hctx)); *got.Content != "її" || got.Entries != nil {
		t.Fatalf("read = %+v", got)
	}
	if got := must[domain.FsReadResult](t)(call(e, domain.CallFsRead, domain.FsReadParams{Path: "a/raw", Encoding: "base64"}, hctx)); *got.Content != "/wA=" {
		t.Fatalf("read base64 = %+v", got)
	}
	// Nothing but the files themselves is left beside them.
	if got := must[domain.FsReadResult](t)(call(e, domain.CallFsRead, domain.FsReadParams{Path: "a", ListDir: true}, hctx)); !slices.Equal(*got.Entries, []string{"b", "raw"}) {
		t.Fatalf("list = %+v", *got.Entries)
	}

	script := filepath.Join(dir, "run.sh")
	put(t, script, "old")
	if err := os.Chmod(script, 0o755); err != nil {
		t.Fatal(err)
	}
	must[domain.FsWriteResult](t)(call(e, domain.CallFsWrite, domain.FsWriteParams{Path: "run.sh", Content: text("")}, hctx))
	if info, err := os.Stat(script); err != nil || info.Mode().Perm() != 0o755 || info.Size() != 0 {
		t.Fatalf("a rewritten file = %v, %v", info, err)
	}

	if got := must[domain.FsWriteResult](t)(call(e, domain.CallFsWrite, domain.FsWriteParams{Path: "a/raw", Remove: true}, hctx)); !got.Removed || got.BytesWritten != nil {
		t.Fatalf("remove = %+v", got)
	}

	for what, test := range map[string]struct {
		name   domain.HostCallName
		params any
		code   domain.ErrorCode
	}{
		"read missing":     {domain.CallFsRead, domain.FsReadParams{Path: "a/raw"}, domain.E_NOT_FOUND},
		"remove missing":   {domain.CallFsWrite, domain.FsWriteParams{Path: "a/raw", Remove: true}, domain.E_NOT_FOUND},
		"read directory":   {domain.CallFsRead, domain.FsReadParams{Path: "a"}, domain.E_INVALID},
		"list file":        {domain.CallFsRead, domain.FsReadParams{Path: "run.sh", ListDir: true}, domain.E_INVALID},
		"write directory":  {domain.CallFsWrite, domain.FsWriteParams{Path: "a", Content: text("x")}, domain.E_INVALID},
		"remove directory": {domain.CallFsWrite, domain.FsWriteParams{Path: "a", Remove: true}, domain.E_INVALID},
		"no content":       {domain.CallFsWrite, domain.FsWriteParams{Path: "x"}, domain.E_INVALID},
		"bad base64":       {domain.CallFsWrite, domain.FsWriteParams{Path: "x", Content: text("!"), Encoding: "base64"}, domain.E_INVALID},
		"bad encoding":     {domain.CallFsRead, domain.FsReadParams{Path: "run.sh", Encoding: "latin1"}, domain.E_INVALID},
		"bad params":       {domain.CallFsRead, map[string]any{"path": 5}, domain.E_INVALID},
		"unknown call":     {"host.fs.chmod", nil, domain.E_INVALID},
	} {
		_, err := call(e, test.name, test.params, hctx)
		wantCode(t, what, err, test.code)
	}
	_, err := call(e, domain.CallFsRead, domain.FsReadParams{Path: "a"}, session(filepath.Join(dir, "gone"), everything))
	wantCode(t, "missing workdir", err, domain.E_NOT_FOUND)
}

func TestNoPathLeadsOutOfTheWorkdirOrPastTheGlobs(t *testing.T) {
	base := t.TempDir()
	dir, away := filepath.Join(base, "work"), filepath.Join(base, "away")
	put(t, filepath.Join(away, "secret"), "outside")
	put(t, filepath.Join(dir, "docs", "a.md"), "inside")
	put(t, filepath.Join(dir, "secret.env"), "undeclared")
	link(t, away, filepath.Join(dir, "docs", "out"))
	link(t, "../../away/new", filepath.Join(dir, "docs", "dangling"))
	link(t, "../secret.env", filepath.Join(dir, "docs", "env"))
	link(t, "a.md", filepath.Join(dir, "docs", "alias"))
	link(t, "loop", filepath.Join(dir, "docs", "loop"))
	link(t, dir, filepath.Join(base, "work-link"))

	e := New(Options{})
	globs := []string{"docs/**"}
	hctx := session(filepath.Join(base, "work-link"), &domain.DeclaredPaths{Read: globs, Write: globs, Watch: globs}) // the workdir may be a link itself
	for path, code := range map[string]domain.ErrorCode{
		filepath.Join(dir, "docs/a.md"): domain.E_OUTSIDE,
		"../away/secret":                domain.E_OUTSIDE,
		"docs/../../away/secret":        domain.E_OUTSIDE,
		"docs/out/secret":               domain.E_OUTSIDE,
		"docs/out/new/file":             domain.E_OUTSIDE,
		"docs/dangling":                 domain.E_OUTSIDE,
		"docs/env":                      domain.E_NOT_DECLARED,
		"secret.env":                    domain.E_NOT_DECLARED,
		"docs/../secret.env":            domain.E_NOT_DECLARED,
		"":                              domain.E_NOT_DECLARED,
	} {
		_, err := call(e, domain.CallFsRead, domain.FsReadParams{Path: path}, hctx)
		wantCode(t, "read "+path, err, code)
		_, err = call(e, domain.CallFsWrite, domain.FsWriteParams{Path: path, Content: text("x")}, hctx)
		wantCode(t, "write "+path, err, code)
		_, err = call(e, domain.CallFsWatch, domain.FsWatchParams{Path: path}, hctx)
		wantCode(t, "watch "+path, err, code)
	}
	if _, err := call(e, domain.CallFsRead, domain.FsReadParams{Path: "docs/loop"}, hctx); err == nil {
		t.Error("a link to itself was read")
	}
	for path, want := range map[string]string{filepath.Join(away, "secret"): "outside", filepath.Join(dir, "secret.env"): "undeclared"} {
		if got, _ := os.ReadFile(path); string(got) != want {
			t.Errorf("%s was changed to %q", path, got)
		}
	}
	if _, err := os.Lstat(filepath.Join(away, "new")); err == nil {
		t.Error("a file was made outside of the workdir")
	}

	// A link inside is followed, and to remove it leaves what it leads to.
	if got := must[domain.FsReadResult](t)(call(e, domain.CallFsRead, domain.FsReadParams{Path: "docs/alias"}, hctx)); *got.Content != "inside" {
		t.Fatalf("read through a link = %+v", got)
	}
	must[domain.FsWriteResult](t)(call(e, domain.CallFsWrite, domain.FsWriteParams{Path: "docs/alias", Remove: true}, hctx))
	if _, err := os.Stat(filepath.Join(dir, "docs", "a.md")); err != nil {
		t.Fatal("removing a link removed the file behind it")
	}

	for _, name := range []domain.HostCallName{domain.CallFsRead, domain.CallFsWrite, domain.CallFsWatch} {
		_, err := call(e, name, map[string]any{"path": "docs/a.md", "content": "x"}, session("", everything))
		wantCode(t, "no workdir "+string(name), err, domain.E_OUTSIDE)
		_, err = call(e, name, map[string]any{"path": "docs/a.md", "content": "x"}, session(dir, nil))
		wantCode(t, "no globs "+string(name), err, domain.E_NOT_DECLARED)
	}
}

func TestWatch(t *testing.T) {
	e, dir := New(Options{}), t.TempDir()
	put(t, filepath.Join(dir, "docs", "a.md"), "1")
	events := make(chan domain.FsWatchEvent, 100)
	hctx := session(dir, everything)
	hctx.EmitWatch = func(event domain.FsWatchEvent) { events <- event }

	file := must[domain.FsWatchResult](t)(call(e, domain.CallFsWatch, domain.FsWatchParams{Path: "docs/a.md"}, hctx)).WatchID
	coming := must[domain.FsWatchResult](t)(call(e, domain.CallFsWatch, domain.FsWatchParams{Path: "docs/new.md"}, hctx)).WatchID
	folder := must[domain.FsWatchResult](t)(call(e, domain.CallFsWatch, domain.FsWatchParams{Path: "docs"}, hctx)).WatchID
	if file == coming || coming == folder {
		t.Fatal("two watches have one id")
	}
	_, err := call(e, domain.CallFsWatch, domain.FsWatchParams{Path: "none/x.md"}, hctx)
	wantCode(t, "watch in a missing directory", err, domain.E_NOT_FOUND)

	// expect waits until every wanted event came, and fails on one that none of the paths explains.
	expect := func(known []string, wanted ...domain.FsWatchEvent) {
		t.Helper()
		limit := time.After(10 * time.Second)
		for len(wanted) > 0 {
			select {
			case event := <-events:
				if !slices.Contains(known, event.Path) {
					t.Fatalf("unexpected event %+v", event)
				}
				wanted = slices.DeleteFunc(wanted, func(want domain.FsWatchEvent) bool { return want == event })
			case <-limit:
				t.Fatalf("no event for %+v", wanted)
			}
		}
	}
	put(t, filepath.Join(dir, "docs", "a.md"), "2")
	expect([]string{"docs/a.md"},
		domain.FsWatchEvent{WatchID: file, Path: "docs/a.md", EventType: "change"},
		domain.FsWatchEvent{WatchID: folder, Path: "docs/a.md", EventType: "change"})
	// Written by a program: replaced in one step, without a word of the temporary file.
	must[domain.FsWriteResult](t)(call(e, domain.CallFsWrite, domain.FsWriteParams{Path: "docs/new.md", Content: text("x")}, hctx))
	expect([]string{"docs/a.md", "docs/new.md"},
		domain.FsWatchEvent{WatchID: coming, Path: "docs/new.md", EventType: "rename"},
		domain.FsWatchEvent{WatchID: folder, Path: "docs/new.md", EventType: "rename"})

	other := hctx
	other.SessionID = "s2"
	kept := must[domain.FsWatchResult](t)(call(e, domain.CallFsWatch, domain.FsWatchParams{Path: "docs/a.md"}, other)).WatchID
	if err := e.CloseWatches("s1"); err != nil {
		t.Fatal(err)
	}
	if err := e.CloseWatches("s1"); err != nil || len(e.watches) != 1 {
		t.Fatalf("watches left = %v, %v", e.watches, err)
	}
	for len(events) > 0 {
		<-events
	}
	put(t, filepath.Join(dir, "docs", "a.md"), "3")
	if event := <-events; event.WatchID != kept {
		t.Fatalf("a closed watch told of %+v", event)
	}
	if err := e.CloseWatches("s2"); err != nil {
		t.Fatal(err)
	}

	ended, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := e.Execute(ended, domain.CallFsWatch, json.RawMessage(`{"path":"docs"}`), hctx); !errors.Is(err, context.Canceled) || len(e.watches) != 0 {
		t.Fatalf("a watch for an ended VM: %v, %v", err, e.watches)
	}
}

func TestExec(t *testing.T) {
	e, base := New(Options{}), t.TempDir()
	dir, err := filepath.EvalSymlinks(base)
	if err != nil {
		t.Fatal(err)
	}
	dir = filepath.Join(dir, "work")
	put(t, filepath.Join(dir, "sub", "run.sh"), "#!/bin/sh\npwd\n")
	if err := os.Chmod(filepath.Join(dir, "sub", "run.sh"), 0o755); err != nil {
		t.Fatal(err)
	}
	link(t, base, filepath.Join(dir, "out"))
	hctx := session(dir, nil)
	sh := func(script string) domain.ExecParams {
		return domain.ExecParams{Command: "sh", Args: []string{"-c", script}}
	}

	got := must[domain.ExecResult](t)(call(e, domain.CallExec, sh("pwd; echo oops >&2; exit 3"), hctx))
	if got != (domain.ExecResult{ExitCode: 3, Stdout: dir + "\n", Stderr: "oops\n"}) {
		t.Fatalf("exec = %+v", got)
	}
	// No shell reads the arguments, and a relative command is found from cwd.
	if got := must[domain.ExecResult](t)(call(e, domain.CallExec, domain.ExecParams{Command: "echo", Args: []string{"$HOME; ls"}}, hctx)); got.Stdout != "$HOME; ls\n" {
		t.Fatalf("exec = %+v", got)
	}
	for _, cwd := range []string{"sub", filepath.Join(dir, "sub")} {
		if got := must[domain.ExecResult](t)(call(e, domain.CallExec, domain.ExecParams{Command: "./run.sh", Cwd: cwd}, hctx)); got.Stdout != filepath.Join(dir, "sub")+"\n" {
			t.Fatalf("exec in %s = %+v", cwd, got)
		}
	}
	if got := must[domain.ExecResult](t)(call(e, domain.CallExec, domain.ExecParams{Command: "pwd", Cwd: dir}, session("", nil))); got.Stdout != dir+"\n" {
		t.Fatalf("exec without a workdir = %+v", got)
	}

	for what, test := range map[string]struct {
		params domain.ExecParams
		hctx   ports.HostCallContext
		code   domain.ErrorCode
	}{
		"no command":        {domain.ExecParams{Command: " "}, hctx, domain.E_INVALID},
		"negative timeout":  {domain.ExecParams{Command: "true", TimeoutMs: -1}, hctx, domain.E_INVALID},
		"unknown command":   {domain.ExecParams{Command: "babavoss-no-such-command"}, hctx, domain.E_NOT_FOUND},
		"unknown script":    {domain.ExecParams{Command: "./none.sh"}, hctx, domain.E_NOT_FOUND},
		"cwd above":         {domain.ExecParams{Command: "true", Cwd: ".."}, hctx, domain.E_OUTSIDE},
		"cwd elsewhere":     {domain.ExecParams{Command: "true", Cwd: base}, hctx, domain.E_OUTSIDE},
		"cwd behind a link": {domain.ExecParams{Command: "true", Cwd: "out"}, hctx, domain.E_OUTSIDE},
		"cwd missing":       {domain.ExecParams{Command: "true", Cwd: "none"}, hctx, domain.E_NOT_FOUND},
		"relative cwd":      {domain.ExecParams{Command: "true", Cwd: "sub"}, session("", nil), domain.E_OUTSIDE},
	} {
		_, err := call(e, domain.CallExec, test.params, test.hctx)
		wantCode(t, what, err, test.code)
	}
}

func TestExecStopsWhatACommandStarted(t *testing.T) {
	e, dir := New(Options{}), t.TempDir()
	began := time.Now()
	_, err := call(e, domain.CallExec, domain.ExecParams{
		Command: "sh", Args: []string{"-c", "sleep 30 & echo $! > child; sleep 30"}, TimeoutMs: 200,
	}, session(dir, nil))
	wantCode(t, "timeout", err, domain.E_TIMEOUT)
	if took := time.Since(began); took > 5*time.Second {
		t.Fatalf("the timeout took %s", took)
	}
	raw, err := os.ReadFile(filepath.Join(dir, "child"))
	child, convErr := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err != nil || convErr != nil {
		t.Fatal(err, convErr)
	}
	for limit := time.Now().Add(5 * time.Second); !errors.Is(syscall.Kill(child, 0), syscall.ESRCH); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(limit) {
			t.Fatal("a child outlived the timeout of its command")
		}
	}
	// A command that is over is over, also when it left something running that holds its output.
	began = time.Now()
	got := must[domain.ExecResult](t)(call(e, domain.CallExec, domain.ExecParams{Command: "sh", Args: []string{"-c", "echo started; sleep 3 &"}}, session(dir, nil)))
	if got.ExitCode != 0 || got.Stdout != "started\n" || time.Since(began) > 2500*time.Millisecond {
		t.Fatalf("exec = %+v after %s", got, time.Since(began))
	}
}

func TestNet(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/away" {
			http.Redirect(w, r, "/", http.StatusFound)
			return
		}
		body := new(strings.Builder)
		buf := make([]byte, 100)
		for n, err := r.Body.Read(buf); n > 0 || err == nil; n, err = r.Body.Read(buf) {
			body.Write(buf[:n])
		}
		w.Header().Add("X-Many", "1")
		w.Header().Add("X-Many", "2")
		w.WriteHeader(http.StatusTeapot)
		_, _ = w.Write([]byte(r.Method + " " + r.Host + " " + r.Header.Get("X-Said") + " " + body.String()))
	}))
	defer server.Close()
	e := New(Options{HTTPClient: server.Client()})
	hctx := session("", nil)

	got := must[domain.NetResult](t)(call(e, domain.CallNet, domain.NetParams{
		URL: server.URL, Method: "post", Headers: map[string]string{"x-said": "hi", "host": "example.test"}, Body: text("payload"),
	}, hctx))
	if got.Status != http.StatusTeapot || got.Headers["x-many"] != "1, 2" || got.Body != "POST example.test hi payload" {
		t.Fatalf("net = %+v", got)
	}
	if got := must[domain.NetResult](t)(call(e, domain.CallNet, domain.NetParams{URL: server.URL + "/away"}, hctx)); got.Status != http.StatusFound || got.Headers["location"] != "/" {
		t.Fatalf("a redirect = %+v", got)
	}
	for _, address := range []string{"", "ftp://example.test", "file:///etc/passwd", "http://", "/x", "http://a b"} {
		_, err := call(e, domain.CallNet, domain.NetParams{URL: address}, hctx)
		wantCode(t, address, err, domain.E_INVALID)
	}
	_, err := call(e, domain.CallNet, domain.NetParams{URL: server.URL, Method: "NO GOOD"}, hctx)
	wantCode(t, "method", err, domain.E_INVALID)
	server.Close()
	if _, err := call(e, domain.CallNet, domain.NetParams{URL: server.URL}, hctx); err == nil {
		t.Error("a request to a closed server succeeded")
	}
}

func TestPayloadsAreCapped(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(strings.TrimPrefix(r.URL.Path, "/")))
	}))
	defer server.Close()
	e, dir := New(Options{HTTPClient: server.Client()}), t.TempDir()
	if e.maxPayload != 16<<20 {
		t.Fatalf("the limit is %d", e.maxPayload)
	}
	e.maxPayload = 8
	hctx := session(dir, everything)
	put(t, filepath.Join(dir, "fits"), "12345678")
	put(t, filepath.Join(dir, "over"), "123456789")
	sh := func(script string) domain.ExecParams {
		return domain.ExecParams{Command: "sh", Args: []string{"-c", script}}
	}

	if got := must[domain.FsReadResult](t)(call(e, domain.CallFsRead, domain.FsReadParams{Path: "fits"}, hctx)); *got.Content != "12345678" {
		t.Fatalf("read = %q", *got.Content)
	}
	if got := must[domain.ExecResult](t)(call(e, domain.CallExec, sh("printf 12345678; printf 87654321 >&2"), hctx)); got.Stdout != "12345678" || got.Stderr != "87654321" {
		t.Fatalf("exec = %+v", got)
	}
	if got := must[domain.NetResult](t)(call(e, domain.CallNet, domain.NetParams{URL: server.URL + "/12345678"}, hctx)); got.Body != "12345678" {
		t.Fatalf("net = %+v", got)
	}

	began := time.Now()
	for what, test := range map[string]struct {
		name   domain.HostCallName
		params any
	}{
		"file":        {domain.CallFsRead, domain.FsReadParams{Path: "over"}},
		"base64 file": {domain.CallFsRead, domain.FsReadParams{Path: "over", Encoding: "base64"}},
		"stdout":      {domain.CallExec, sh("printf 123456789")},
		"stderr":      {domain.CallExec, sh("printf 123456789 >&2; exit 1")},
		"endless":     {domain.CallExec, sh("printf 123456789; sleep 30")},
		"body":        {domain.CallNet, domain.NetParams{URL: server.URL + "/123456789"}},
	} {
		_, err := call(e, test.name, test.params, hctx)
		wantCode(t, what, err, domain.E_INVALID)
		if err != nil && !strings.Contains(err.Error(), "larger than the 8 bytes") {
			t.Errorf("%s: %v", what, err)
		}
	}
	if took := time.Since(began); took > 5*time.Second {
		t.Fatalf("a command that prints too much ran on for %s", took)
	}
}
