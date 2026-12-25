// Tests of the command against a real server, over HTTP and its streams.
package cli_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/adapters/inbound/cli"
	"github.com/alanremarc/babavoss/host/internal/adapters/inbound/httpapi"
	"github.com/alanremarc/babavoss/host/internal/app"
	"github.com/alanremarc/babavoss/host/internal/app/apptest"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const token = "the-token"

type bench struct {
	*testing.T
	url    string
	dir    string
	engine *app.Engine
	skills *apptest.Skills
	config *apptest.Config
	deps   cli.Deps
	opened []string
	spawns int
}

// newBench has a daemon that starts when the command first spawns it.
func newBench(t *testing.T, change ...func(*httpapi.Config)) *bench {
	t.Helper()
	b := &bench{T: t, dir: t.TempDir(), skills: apptest.NewSkills(), config: &apptest.Config{}}
	b.engine = app.New(app.Config{Store: apptest.NewStore(), Skills: b.skills, VM: &apptest.Runner{}, HostIO: &apptest.HostIO{}, Config: b.config})
	cfg := httpapi.Config{Token: token, Version: "1.2.3", Ephemeral: true}
	for _, set := range change {
		set(&cfg)
	}
	server := httptest.NewServer(httpapi.NewServer(cfg, b.engine).Handler())
	b.url = server.URL
	t.Cleanup(func() {
		if err := b.engine.Close(context.Background()); err != nil {
			t.Errorf("close: %v", err)
		}
		server.Close()
	})
	b.deps = cli.Deps{
		Env: func(string) string { return "" }, Getwd: func() (string, error) { return b.dir, nil },
		Config: b.config, Version: "1.2.3",
		OpenBrowser: func(url string) error { b.opened = append(b.opened, url); return nil },
		SpawnDaemon: func(ctx context.Context) error {
			b.spawns++
			return b.config.SaveRunInfo(ctx, ports.RunInfo{PID: os.Getpid(), Port: b.port(), Token: token})
		},
	}
	return b
}

func (b *bench) port() int {
	parsed, err := url.Parse(b.url)
	if err != nil {
		b.Fatal(err)
	}
	port, err := strconv.Atoi(parsed.Port())
	if err != nil {
		b.Fatal(err)
	}
	return port
}

type result struct {
	code        int
	out, errOut string
}

func (b *bench) run(args ...string) result {
	b.Helper()
	return b.runWith(b.deps, args...)
}

func (b *bench) runWith(deps cli.Deps, args ...string) result {
	b.Helper()
	ctx, cancel := context.WithTimeout(b.Context(), 10*time.Second)
	defer cancel()
	var out, errOut bytes.Buffer
	deps.Stdout, deps.Stderr = &out, &errOut
	code := cli.Run(ctx, args, deps)
	return result{code, out.String(), errOut.String()}
}

// want runs a command that must end with a code, and say each of the texts.
func (b *bench) want(code int, args []string, says ...string) result {
	b.Helper()
	got := b.run(args...)
	if got.code != code {
		b.Fatalf("%q: exit %d, want %d\n%s%s", args, got.code, code, got.out, got.errOut)
	}
	for _, text := range says {
		if !strings.Contains(got.out+got.errOut, text) {
			b.Fatalf("%q does not say %q:\n%s%s", args, text, got.out, got.errOut)
		}
	}
	return got
}

func line(words ...string) []string { return words }

func TestWithoutADaemon(t *testing.T) {
	b := newBench(t)
	if got := b.want(0, line("types")); got.out != ports.TypesDTS {
		t.Fatal("types prints something else")
	}
	b.want(0, line("version"), "babavoss 1.2.3")
	b.want(0, line("--json", "version"), `"version": "1.2.3"`)
	b.want(0, line("help"), "babavoss wait <ref>")
	b.want(0, line("new", "--help"), "babavoss wait <ref>")
	b.want(0, line("status"), "not running")
	if b.spawns != 0 {
		t.Fatal("a daemon was started")
	}
	deps := b.deps
	deps.SpawnDaemon = nil
	if got := b.runWith(deps, "list"); got.code != 1 || !strings.Contains(got.errOut, "babavoss serve") {
		t.Fatalf("got %+v", got)
	}
}

func TestDaemonIsStartedOnce(t *testing.T) {
	b := newBench(t)
	// What is left of a daemon that died does not count as one.
	must(t, b.config.SaveRunInfo(t.Context(), ports.RunInfo{PID: 1, Port: b.port(), Token: "old"}))
	b.want(0, line("new", "board", "--name", "kizi"), "kizi", b.url+"/kizi")
	b.want(0, line("list"), "kizi", "board", "active", "0 items")
	b.want(0, line("status"), "babavoss 1.2.3 at "+b.url, "1 sessions, 1 active")
	if b.spawns != 1 {
		t.Fatalf("started %d times", b.spawns)
	}
	got := b.want(0, nil, "sessions here", "kizi", "skills", "Keeps a list")
	if strings.Contains(got.out, "(none") {
		t.Fatal(got.out)
	}
	b.dir = t.TempDir()
	b.want(0, line("list"), "no sessions here")
	b.want(0, line("list", "--all"), "kizi", "WORKDIR")
	b.want(0, line("skills"), "board")
}

func TestReadAndAct(t *testing.T) {
	b := newBench(t)
	b.want(0, line("new", "board", "--name", "kizi"))
	if got := b.want(0, line("kizi")); !strings.HasPrefix(got.out, "[gen 0]\nkizi (board) / @ gen 0 — 0 items\n") {
		t.Fatal(got.out)
	}
	b.want(0, line("kizi", "add", "text=a pear"), "[gen 1]\nadded a pear\n", "changes since gen 0")
	b.want(0, line("kizi", "/log", "add", "--data", `{"text":"b"}`, "--gen", "1"), "[gen 2]", "kizi (board) /log")
	b.want(0, line("kizi", "--since", "1"), "[gen 2]")
	b.want(0, line("kizi", "/log", "--since", "2"), "(no changes)")

	got := b.want(2, line("kizi", "add"))
	if got.out != "" || got.errOut != "[gen 2] refused: text is missing\n" {
		t.Fatalf("got %+v", got)
	}
	got = b.want(3, line("kizi", "add", "text=c", "--gen", "1"))
	if !strings.HasPrefix(got.out, "[gen 2]\n") || !strings.Contains(got.errOut, "at gen 2 and not at gen 1") {
		t.Fatalf("got %+v", got)
	}
	b.want(3, line("kizi", "add", "text=c", "--gen", "1", "--json"), `"code": "E_CONFLICT"`)
	b.want(1, line("board"), "error: E_SKILL_NAME", "babavoss new board")
	b.want(1, line("nobody", "add"), "E_NOT_FOUND")
	b.want(1, line("kizi", "crash"), "E_PROGRAM", "boom")

	var view ports.ViewResponse
	if err := json.Unmarshal([]byte(b.want(0, line("kizi", "--json")).out), &view); err != nil || view.Gen != 2 {
		t.Fatalf("got %+v, %v", view, err)
	}
}

func TestBatch(t *testing.T) {
	b := newBench(t)
	b.want(0, line("new", "board", "--name", "kizi"))
	b.want(0, line("-e", `kizi add text="a pear"`, "-e", `kizi /log add --data '{"text": "b"}'`, "--gen", "0"), "[gen 2]")
	got := b.want(2, line("-e", "kizi add text=c", "-e", "kizi add", "-e", "kizi add text=d"), "[gen 3] refused: text is missing\n", "before the refused one are saved")
	if !strings.HasPrefix(got.out, "[gen 3]\n") || !strings.Contains(got.out, "a pear, b, c") {
		t.Fatalf("the step that was saved is not shown: %+v", got)
	}
	got = b.want(2, line("-e", "kizi add", "-e", "kizi add text=d", "--gen", "3"))
	if got.out != "" || got.errOut != "[gen 3] refused: text is missing\n" {
		t.Fatalf("nothing was saved, but got %+v", got)
	}
	got = b.want(2, line("-e", "kizi add text=x", "-e", "kizi add", "--gen", "3", "--json"), "before the refused one are saved")
	if !json.Valid([]byte(got.out)) {
		t.Fatalf("got %s", got.out)
	}
	b.want(3, line("-e", "kizi add text=c", "--gen", "0"))
	b.want(1, line("-e", "kizi add text=c", "-e", "bobi add text=d"), "one session")
	b.want(1, line("-e", "kizi"), "names no action")
	b.want(1, line("-e", "kizi add text='c"), "quote")
	b.want(1, line("-e", "kizi add text=c --gen 1"), "beside -e")
	b.want(0, line("kizi"), "[gen 4]", "a pear, b, c, x")
}

func TestWait(t *testing.T) {
	b := newBench(t)
	b.want(0, line("new", "board", "--name", "kizi"))
	b.want(0, line("kizi", "add", "text=a"))
	b.want(0, line("wait", "kizi", "--since", "0"), "[gen 1]", "a")

	for _, args := range [][]string{line("wait", "kizi", "--since", "1"), line("wait", "kizi", "--route", "/log")} {
		before := b.want(0, line("kizi", "--json"))
		var view ports.ViewResponse
		must(t, json.Unmarshal([]byte(before.out), &view))
		if args[2] == "--since" {
			args[3] = strconv.Itoa(view.Gen)
		}
		done := make(chan result)
		go func() { done <- b.run(args...) }()
		// The session acts on until the wait has begun and ends.
		var got result
		for waiting := true; waiting; {
			select {
			case got = <-done:
				waiting = false
			case <-time.After(20 * time.Millisecond):
				b.want(0, line("kizi", "add", "text=b"))
			}
		}
		if got.code != 0 || !strings.HasPrefix(got.out, "[gen ") || !strings.Contains(got.out, "b") {
			t.Fatalf("%q: got %+v", args, got)
		}
	}
	b.want(1, line("wait", "kizi", "--timeout", "50ms"), "nothing changed within 50ms")
	b.want(1, line("wait", "kizi", "--timeout", "0.05"), "nothing changed")
	b.want(1, line("wait", "kizi", "--timeout", "soon"), "duration")
	b.want(1, line("wait", "nobody"), "E_NOT_FOUND")
	b.skills.Remove(apptest.Skill)
	b.want(0, line("close", "kizi"))
	b.want(1, line("wait", "kizi"), "E_PROGRAM")
}

func TestSessionCommands(t *testing.T) {
	b := newBench(t)
	b.want(0, line("new", "board", "--name", "kizi", "--title", "Mine"), "Mine")
	b.want(0, line("kizi", "add", "text=a"))
	b.want(0, line("snapshots", "kizi"), "no snapshots")
	b.want(0, line("reset", "kizi"), "0 items")
	b.want(0, line("snapshots", "kizi"), "reset", "board/1")
	b.want(0, line("undo", "kizi", "1"), "1 items")
	b.want(1, line("undo", "kizi", "x"), "whole number")
	b.want(0, line("fork", "kizi", "1", "--name", "copy"), "copy")
	b.want(0, line("rename", "copy", "other"), "other")
	b.want(0, line("close", "kizi"), "idle, closed")
	b.want(0, line("reload", "kizi"), "active")

	exported := b.want(0, line("export", "kizi"), `"skill": "board"`).out
	must(t, os.WriteFile(filepath.Join(b.dir, "kizi.json"), []byte(exported), 0o644))
	b.want(0, line("import", "kizi.json"), "board")
	b.deps.Stdin = strings.NewReader(exported)
	b.want(0, line("import", "-"), "board")
	b.want(1, line("import", "nothing.json"), "no such file")

	b.want(0, line("rm", "kizi"), "deleted kizi", "babavoss restore kizi")
	b.want(1, line("kizi"), "E_NOT_FOUND")
	b.want(0, line("restore", "kizi"), "kizi")
	b.want(0, line("kizi"))
	b.want(1, line("restore", "kizi"), "E_NOT_FOUND")
}

func TestJournalAndAudit(t *testing.T) {
	b := newBench(t)
	b.want(0, line("new", "board", "--name", "kizi"))
	b.want(0, line("journal"), "no entries")
	b.want(0, line("kizi", "journal", "add is slow"), "noted")
	b.want(0, line("board", "journal", "no undo"), "noted")
	b.want(0, line("journal", "--skill", "board"), "add is slow", "no undo", "@ gen 0")
	b.want(0, line("audit", "--unnamed"), "no events")
	b.want(0, line("kizi", "call", "--data", `{"call":"host.exec","params":{"command":"ls"}}`))
	b.want(0, line("audit", "--unnamed", "--session", "kizi"), "host.exec [unnamed] ls")
	b.want(0, line("audit", "--kind", "act"), "call 200 gen 0 -> 1")
}

func TestHosts(t *testing.T) {
	b := newBench(t, func(cfg *httpapi.Config) { cfg.RequireAuth = true })
	b.want(1, line("list", "--host", b.url), "E_UNAUTHORIZED")
	b.want(0, line("new", "board", "--name", "kizi", "--host", b.url, "--token", token))
	b.deps.Env = func(name string) string { return map[string]string{"BABAVOSS_TOKEN": token}[name] }
	b.want(0, line(b.url+"/kizi", "add", "text=a"), "[gen 1]")
	b.want(0, line("wait", b.url+"/kizi", "--since", "0"), "[gen 1]")
	b.want(0, line("list", "--host", strings.TrimPrefix(b.url, "http://")), "kizi") // a remote host knows nothing of this directory
	b.want(1, line(b.url+"/kizi", "--host", "http://other"), "another host")
	b.want(1, line("list", "--host", "ftp://x"), "http(s)://")
	b.want(1, line("list", "--host", "http://127.0.0.1:1"), "http://127.0.0.1:1 does not answer")
	if b.spawns != 0 {
		t.Fatal("a daemon was started for another host")
	}
	got := b.want(0, line("open", b.url+"/kizi"))
	if got.out != b.url+"/kizi\n" || len(b.opened) != 1 || b.opened[0] != b.url+"/kizi?token="+token {
		t.Fatalf("opened %q and said %q", b.opened, got.out)
	}
}

func TestOpen(t *testing.T) {
	b := newBench(t)
	b.want(0, line("new", "board", "--name", "kizi"))
	b.want(0, line("open"))
	b.want(0, line("open", "kizi"))
	b.want(1, line("open", "nobody"), "E_NOT_FOUND")
	if want := []string{b.url + "/?workdir=" + url.QueryEscape(b.dir), b.url + "/kizi"}; strings.Join(b.opened, " ") != strings.Join(want, " ") {
		t.Fatalf("opened %q", b.opened)
	}
}

func TestUsage(t *testing.T) {
	b := newBench(t)
	for says, args := range map[string][]string{
		"usage: babavoss new <skill>":   line("new"),
		"usage: babavoss rename":        line("rename", "kizi"),
		"[--session <s>] [--limit <n>]": line("journal", "x"),
		"[--kind <kind>] [--unnamed]":   line("audit", "x"),
		"list does not take --gen":      line("list", "--gen", "1"),
		"a view does not take --gen":    line("kizi", "--gen", "1"),
		"an act does not take --since":  line("kizi", "add", "--since", "1"),
		"unknown flag --what":           line("list", "--what"),
		"unknown flag -x":               line("-x"),
		"--name needs a value":          line("new", "board", "--name"),
		`"pear" must be key=val`:        line("kizi", "add", "pear"),
		"comes before any action":       line("kizi", "text=a"),
		"not both":                      line("kizi", "add", "a=1", "--data", "{}"),
		"--data must be JSON":           line("kizi", "add", "--data", "{"),
		"--since must be a whole numbe": line("kizi", "--since", "-1"),
		"-e needs a step":               line("-e"),
		"no session name":               line("no such thing"),
	} {
		b.want(1, args, says)
	}
	if b.spawns != 0 {
		t.Fatal("a daemon was started for a command that cannot work")
	}
}

type service struct{ did []string }

func (s *service) status(did string) (ports.ServiceStatus, error) {
	s.did = append(s.did, did)
	return ports.ServiceStatus{Supported: true, Installed: did != "remove", Running: true, UnitFile: "/unit"}, nil
}
func (s *service) Inspect(context.Context) (ports.ServiceStatus, error) { return s.status("inspect") }
func (s *service) Install(context.Context) (ports.ServiceStatus, error) { return s.status("install") }
func (s *service) Remove(context.Context) (ports.ServiceStatus, error)  { return s.status("remove") }
func (s *service) Restart(context.Context) error {
	_, err := s.status("restart")
	return err
}

type updater struct{ latest string }

func (u updater) Check(_ context.Context, current string) (*ports.ReleaseInfo, error) {
	if current == u.latest {
		return nil, nil
	}
	return &ports.ReleaseInfo{Version: u.latest, URL: "https://babavoss.org"}, nil
}
func (u updater) Update(ctx context.Context, current string) (*ports.ReleaseInfo, error) {
	return u.Check(ctx, current)
}

func TestServiceAndUpdate(t *testing.T) {
	stopped := make(chan struct{})
	b := newBench(t, func(cfg *httpapi.Config) { cfg.OnShutdown = func() { close(stopped) } })
	b.want(1, line("service"), "no login service")
	b.want(1, line("update"), "does not update itself")

	b.deps.Updater = updater{"2.0.0"}
	b.want(0, line("update", "--check"), "2.0.0 is out")
	b.want(1, line("update", "--host", b.url), "--host is not supported")
	b.want(0, line("list"))
	b.want(0, line("update"), "babavoss is now 2.0.0")
	select {
	case <-stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("the old daemon still runs")
	}
	b.deps.Updater = updater{"1.2.3"}
	b.want(0, line("update"), "newest")

	manager := &service{}
	b.deps.Service, b.deps.Updater = manager, updater{"2.0.0"}
	b.want(0, line("service", "install"), "installed and running: /unit")
	b.want(0, line("service", "remove"), "not installed")
	b.want(1, line("service", "paint"), "usage")
	manager.did = nil
	b.want(0, line("update"))
	if strings.Join(manager.did, " ") != "inspect restart" {
		t.Fatalf("did %q", manager.did)
	}
}

func TestServe(t *testing.T) {
	b := newBench(t)
	var got string
	b.deps.Serve = func(_ context.Context, port int, host string) error {
		got = host + ":" + strconv.Itoa(port)
		return nil
	}
	for want, args := range map[string][]string{
		"127.0.0.1:7777": line("serve"), "0.0.0.0:0": line("serve", "--host", "0.0.0.0", "--port", "0"),
	} {
		if b.want(0, args); got != want {
			t.Errorf("%q serves at %s", args, got)
		}
	}
	b.deps.Env = func(string) string { return "8123" }
	if b.want(0, line("serve")); got != "127.0.0.1:8123" {
		t.Errorf("serves at %s", got)
	}
	b.want(1, line("serve", "--port", "70000"), "65535")
	b.deps.Serve = func(context.Context, int, string) error { return errors.New("the port is taken") }
	b.want(1, line("serve"), "the port is taken")
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

var _ ports.ServiceManager = (*service)(nil)
