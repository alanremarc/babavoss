//go:build unix

// Tests of the whole program: commands and daemons as processes of their own, in a data directory made for each test.
package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/ports"
)

// asCommand makes the test binary be babavoss. The daemons that it starts inherit it.
const asCommand = "BABAVOSS_TEST_AS_COMMAND"

const patience = 20 * time.Second

func TestMain(m *testing.M) {
	if os.Getenv(asCommand) == "1" {
		if !strings.HasPrefix(os.Getenv("BABAVOSS_DATA"), os.TempDir()) || os.Getenv("BABAVOSS_PORT") != "0" {
			panic("a test must not reach the daemon of this machine")
		}
		os.Exit(run(os.Args[1:]))
	}
	os.Exit(m.Run())
}

const counter = `
let n = 0
window.__babavossProgram = {
  schemas: ["counter/1"],
  about: { name: "counter", description: "Counts" },
  boot(found) { n = found ? found.state.n : 0 },
  view: (route) => ({ route, title: "Counted to " + n, facts: { n }, actions: [{ name: "add", description: "Count one more" }] }),
  act() { n += 1; return { ok: true } },
  dump: () => ({ n }),
}`

type bench struct {
	*testing.T
	root                      string // also where its processes put what is temporary, since a killed one leaves it
	home, data, dist, workdir string
	extra                     []string // of the environment
}

func newBench(t *testing.T) *bench {
	t.Helper()
	t.Parallel() // each has a data directory and a port of its own
	return makeBench(t)
}

func makeBench(t *testing.T) *bench {
	t.Helper()
	root := t.TempDir()
	b := &bench{
		T: t, root: root, home: filepath.Join(root, "home"), data: filepath.Join(root, "data"),
		dist: filepath.Join(root, "dist"), workdir: filepath.Join(root, "work"),
	}
	for _, dir := range []string{b.home, b.workdir, filepath.Join(b.dist, "counter")} {
		b.must(os.MkdirAll(dir, 0o755))
	}
	b.must(os.WriteFile(filepath.Join(b.dist, "counter", "program.js"), []byte(counter), 0o644))
	t.Cleanup(b.stop)
	return b
}

func (b *bench) must(err error) {
	b.Helper()
	if err != nil {
		b.Fatal(err)
	}
}

func (b *bench) env() []string {
	env := slices.DeleteFunc(os.Environ(), func(pair string) bool { return strings.HasPrefix(pair, "BABAVOSS_") })
	return append(append(env, asCommand+"=1", "HOME="+b.home, "TMPDIR="+b.root, "BABAVOSS_DATA="+b.data,
		"BABAVOSS_DIST="+b.dist, "BABAVOSS_PORT=0", "BABAVOSS_NO_BROWSER=1"), b.extra...)
}

func (b *bench) command(args ...string) *exec.Cmd {
	command := exec.CommandContext(b.Context(), os.Args[0], args...)
	command.Env, command.Dir = b.env(), b.workdir
	return command
}

// want runs a command that must succeed, and returns what it printed.
func (b *bench) want(args ...string) string {
	b.Helper()
	var stderr bytes.Buffer
	command := b.command(args...)
	command.Stderr = &stderr
	out, err := command.Output()
	if err != nil {
		b.Fatalf("%q: %v\n%s%s\n%s", args, err, out, &stderr, b.log())
	}
	return string(out)
}

func (b *bench) log() string {
	raw, _ := os.ReadFile(filepath.Join(b.data, "run", "babavoss.log"))
	return string(raw)
}

// info is where the daemon says it is, or nil.
func (b *bench) info() *ports.RunInfo {
	b.Helper()
	raw, err := os.ReadFile(filepath.Join(b.data, "run", "babavoss.json"))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	b.must(err)
	var info ports.RunInfo
	b.must(json.Unmarshal(raw, &info))
	return &info
}

func (b *bench) ask(method, path string, info *ports.RunInfo) (int, string) {
	b.Helper()
	request, err := http.NewRequestWithContext(b.Context(), method, "http://127.0.0.1:"+strconv.Itoa(info.Port)+path, nil)
	b.must(err)
	request.Header.Set("Authorization", "Bearer "+info.Token)
	answer, err := http.DefaultClient.Do(request)
	b.must(err)
	defer answer.Body.Close()
	raw, err := io.ReadAll(answer.Body)
	b.must(err)
	return answer.StatusCode, string(raw)
}

func (b *bench) until(what string, true func() bool) {
	b.Helper()
	for deadline := time.Now().Add(patience); !true(); time.Sleep(10 * time.Millisecond) {
		if time.Now().After(deadline) {
			b.Fatalf("waited for %s\n%s", what, b.log())
		}
	}
}

func isAlive(pid int) bool { return syscall.Kill(pid, 0) == nil }

// stop ends whatever daemon the test leaves behind. The context of the test is over by then.
func (b *bench) stop() {
	info := b.info()
	if info == nil || info.PID == os.Getpid() || !isAlive(info.PID) {
		return
	}
	_ = syscall.Kill(info.PID, syscall.SIGTERM)
	b.until("the daemon to stop", func() bool { return !isAlive(info.PID) })
}

func TestACommandStartsTheDaemonAndTheNextOneFindsIt(t *testing.T) {
	b := newBench(t)
	if out := b.want("status"); !strings.Contains(out, "not running") {
		t.Fatal(out)
	}
	b.want("new", "counter", "--name", "kizi")
	first := b.info()
	if first == nil || first.Port == 0 || len(first.Token) != 64 || first.Version != version || first.PID == os.Getpid() {
		t.Fatalf("run info = %+v", first)
	}
	for _, name := range []string{"run/babavoss.json", "run/babavoss.log"} {
		stat, err := os.Stat(filepath.Join(b.data, name))
		b.must(err)
		if stat.Mode().Perm() != 0o600 {
			t.Errorf("%s has the mode %v", name, stat.Mode())
		}
	}
	b.want("kizi", "add")
	if again := b.info(); again.PID != first.PID {
		t.Fatal("a second daemon was started")
	}

	if status, body := b.ask("POST", "/__api/shutdown", first); status != 200 {
		t.Fatalf("%d %s", status, body)
	}
	b.until("the daemon to stop", func() bool { return !isAlive(first.PID) })
	if b.info() != nil {
		t.Fatal("a daemon that stopped still says where it is")
	}
	if out := b.want("kizi"); !strings.Contains(out, "[gen 1]") || !strings.Contains(out, "Counted to 1") {
		t.Fatal(out)
	}
}

func TestCommandsAtOnceShareOneDaemon(t *testing.T) {
	b := newBench(t)
	names := []string{"ba", "be", "bi", "bo"}
	outs := make([]error, len(names))
	var all sync.WaitGroup
	for i, name := range names {
		command := b.command("new", "counter", "--name", name)
		all.Go(func() { outs[i] = command.Run() })
	}
	all.Wait()
	if err := errors.Join(outs...); err != nil {
		t.Fatalf("%v\n%s", err, b.log())
	}
	if started := strings.Count(b.log(), "listens on"); started != 1 {
		t.Fatalf("%d daemons were started\n%s", started, b.log())
	}
	out := b.want("list")
	for _, name := range names {
		if !strings.Contains(out, "\n"+name+" ") {
			t.Errorf("no %s in\n%s", name, out)
		}
	}
}

func TestASecondDaemonLeavesTheFirstAlone(t *testing.T) {
	b := newBench(t)
	b.want("list")
	first := b.info()
	out, err := b.command("serve").CombinedOutput()
	if err == nil || !strings.Contains(string(out), "runs already") {
		t.Fatalf("%v\n%s", err, out)
	}
	if again := b.info(); again == nil || again.PID != first.PID {
		t.Fatalf("run info = %+v", again)
	}
}

func TestTheLoginServiceTakesOver(t *testing.T) {
	b := newBench(t)
	b.want("new", "counter", "--name", "kizi")
	first := b.info()

	service := b.command("serve")
	service.Env = append(service.Env, "BABAVOSS_MODE=service")
	b.must(service.Start())
	b.until("the service to take over", func() bool { info := b.info(); return info != nil && info.PID == service.Process.Pid })
	b.until("the first daemon to stop", func() bool { return !isAlive(first.PID) })
	if _, body := b.ask("GET", "/__api/status", b.info()); !strings.Contains(body, `"ephemeral":false`) {
		t.Error(body)
	}
	if out := b.want("list"); !strings.Contains(out, "kizi") {
		t.Error(out)
	}
	b.must(service.Process.Signal(syscall.SIGTERM))
	if err := service.Wait(); err != nil {
		t.Errorf("a service that was asked to stop ended with %v", err)
	}
	if b.info() != nil {
		t.Error("the service still says where it is")
	}
}

func TestADaemonThatDiedIsReplaced(t *testing.T) {
	b := newBench(t)
	b.want("new", "counter", "--name", "kizi")
	first := b.info()
	b.must(syscall.Kill(first.PID, syscall.SIGKILL))
	b.until("the daemon to die", func() bool { return !isAlive(first.PID) })
	if out := b.want("kizi", "add"); !strings.Contains(out, "[gen 1]") {
		t.Fatal(out)
	}
	if b.info().PID == first.PID {
		t.Fatal("the run info is the one of the dead daemon")
	}
}

// machine is the one of the bench, for a daemon inside of the test.
func (b *bench) machine(env map[string]string) *machine {
	b.Helper()
	all := map[string]string{"HOME": b.home, "BABAVOSS_DATA": b.data, "BABAVOSS_DIST": b.dist, "BABAVOSS_PORT": "0"}
	for name, value := range env {
		all[name] = value
	}
	m, err := findMachine(func(name string) string { return all[name] })
	b.must(err)
	return m
}

func TestServeEndsItsStreams(t *testing.T) {
	b := newBench(t)
	m := b.machine(map[string]string{"BABAVOSS_TOKEN": "mine"})
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	served := make(chan error, 1)
	go func() { served <- m.serve(ctx, 0, "") }()
	b.until("the daemon", func() bool { return b.info() != nil })
	info := b.info()
	if info.Token != "mine" || info.PID != os.Getpid() {
		t.Fatalf("run info = %+v", info)
	}

	stream, err := http.Get("http://127.0.0.1:" + strconv.Itoa(info.Port) + "/__api/events")
	b.must(err)
	defer stream.Body.Close()
	began := time.Now()
	cancel()
	if _, err := io.ReadAll(stream.Body); err != nil {
		t.Errorf("the stream broke: %v", err)
	}
	select {
	case err := <-served:
		b.must(err)
	case <-time.After(patience):
		t.Fatal("the daemon does not stop")
	}
	if took := time.Since(began); took >= shutdownTimeout {
		t.Errorf("it took %v to stop", took)
	}
	if b.info() != nil {
		t.Error("the run info is still there")
	}
}

func TestWhoNeedsTheToken(t *testing.T) {
	for _, test := range []struct {
		env    map[string]string
		status int
	}{
		{nil, 200},
		{map[string]string{"BABAVOSS_REQUIRE_AUTH": "1"}, 401},
		{map[string]string{"BABAVOSS_UNTRUSTED": "1"}, 401},
	} {
		b := makeBench(t)
		m := b.machine(test.env)
		ctx, cancel := context.WithCancel(t.Context())
		served := make(chan error, 1)
		go func() { served <- m.serve(ctx, 0, loopback) }()
		b.until("the daemon", func() bool { return b.info() != nil })
		answer, err := http.Get("http://127.0.0.1:" + strconv.Itoa(b.info().Port) + "/__api/status")
		b.must(err)
		answer.Body.Close()
		if answer.StatusCode != test.status {
			t.Errorf("%v: got %d, want %d", test.env, answer.StatusCode, test.status)
		}
		cancel()
		b.must(<-served)
	}
}

func TestFindMachine(t *testing.T) {
	find := func(env map[string]string) (*machine, error) {
		return findMachine(func(name string) string { return env[name] })
	}
	m, err := find(map[string]string{"HOME": "/home/x"})
	if err != nil || m.dataDir != "/home/x/.babavoss" || m.distDir != "/home/x/.babavoss/dist" || m.port != 7777 {
		t.Errorf("%+v, %v", m, err)
	}
	if m.dbPath() != "/home/x/.babavoss/state/babavoss.db" || m.logPath() != "/home/x/.babavoss/run/babavoss.log" {
		t.Errorf("%s, %s", m.dbPath(), m.logPath())
	}
	here, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	m, err = find(map[string]string{"BABAVOSS_DATA": "data", "BABAVOSS_DIST": "/dist", "BABAVOSS_PORT": "0", "BABAVOSS_NO_BROWSER": "1"})
	if err != nil || m.dataDir != filepath.Join(here, "data") || m.distDir != "/dist" || m.port != 0 {
		t.Errorf("%+v, %v", m, err)
	}
	if m.deps().OpenBrowser != nil {
		t.Error("a browser would open")
	}
	if _, err := find(nil); err == nil {
		t.Error("found a data directory without a home")
	}
}

func TestIsLoopbackHost(t *testing.T) {
	for host, want := range map[string]bool{
		"127.0.0.1": true, "127.8.0.1": true, "::1": true, "[::1]": true, "LocalHost": true,
		"0.0.0.0": false, "::": false, "192.168.1.5": false, "example.com": false, "": false,
	} {
		if got := isLoopbackHost(host); got != want {
			t.Errorf("%q: got %v", host, got)
		}
	}
}

func TestDaemonEnvIsNotTheServices(t *testing.T) {
	got := daemonEnv([]string{"A=1", "BABAVOSS_MODE=service", "BABAVOSS_PORT=0"})
	if !slices.Equal(got, []string{"A=1", "BABAVOSS_PORT=0"}) {
		t.Errorf("got %q", got)
	}
}
