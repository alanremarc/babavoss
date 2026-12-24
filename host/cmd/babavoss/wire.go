// Where everything lies on this machine, and which adapters the command and the daemon are made of.
package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/adapters/inbound/cli"
	"github.com/alanremarc/babavoss/host/internal/adapters/inbound/httpapi"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/fsconfig"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/gitrepo"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/hostio"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/quickjs"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/service"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/skilldist"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/sqlite"
	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/updater"
	"github.com/alanremarc/babavoss/host/internal/app"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const (
	defaultPort = 7777
	loopback    = "127.0.0.1"
	releaseRepo = "alanremarc/babavoss"

	// shutdownTimeout bounds how long a daemon that stops waits for its VMs and requests.
	shutdownTimeout = 10 * time.Second
	headerTimeout   = 10 * time.Second
)

// machine is what the environment says of this machine. Every path is absolute, since the daemon has another working
// directory than the command that starts it.
type machine struct {
	env     func(string) string
	exe     string
	home    string
	dataDir string
	distDir string
	port    int // 0 for any free one, and when $BABAVOSS_PORT is no port, which "serve" explains
	config  ports.ConfigStore
}

func findMachine(env func(string) string) (*machine, error) {
	m := &machine{env: env, port: defaultPort}
	var err error
	if m.exe, err = os.Executable(); err != nil {
		return nil, fmt.Errorf("find this program: %w", err)
	}
	m.home = env("HOME")
	if m.dataDir = env("BABAVOSS_DATA"); m.dataDir == "" {
		if m.home == "" {
			return nil, errors.New("HOME is not set: say where the data goes with BABAVOSS_DATA")
		}
		m.dataDir = filepath.Join(m.home, ".babavoss")
	}
	if m.distDir = env("BABAVOSS_DIST"); m.distDir == "" {
		m.distDir = filepath.Join(m.dataDir, "dist")
	}
	for _, dir := range []*string{&m.dataDir, &m.distDir} {
		if *dir, err = filepath.Abs(*dir); err != nil {
			return nil, err
		}
	}
	if raw := env("BABAVOSS_PORT"); raw != "" {
		m.port, _ = strconv.Atoi(raw)
	}
	m.config = fsconfig.New(m.dataDir)
	return m, nil
}

func (m *machine) dbPath() string  { return filepath.Join(m.dataDir, "state", "babavoss.db") }
func (m *machine) runDir() string  { return filepath.Join(m.dataDir, "run") }
func (m *machine) logPath() string { return filepath.Join(m.runDir(), "babavoss.log") }

func (m *machine) isService() bool { return m.env("BABAVOSS_MODE") == "service" }

// deps is what the command works with. A nil OpenBrowser leaves the browser alone.
func (m *machine) deps() cli.Deps {
	deps := cli.Deps{
		Stdout: os.Stdout, Stderr: os.Stderr, Stdin: os.Stdin,
		Env: m.env, Getwd: os.Getwd,
		Config: m.config, Service: m.loginService(m.port),
		Updater:     updater.New(updater.Options{Repo: releaseRepo, ExecutablePath: m.exe}),
		SpawnDaemon: m.spawnDaemon, Serve: m.serve, Version: version,
	}
	if m.env("BABAVOSS_NO_BROWSER") != "1" {
		deps.OpenBrowser = func(url string) error { return startDetached(browserCommand(runtime.GOOS), url) }
	}
	return deps
}

func browserCommand(goos string) string {
	if goos == "darwin" {
		return "open"
	}
	return "xdg-open"
}

// loginService manages a daemon that lies where this one does and has a port of its own to keep.
func (m *machine) loginService(port int) ports.ServiceManager {
	return service.New(service.Spec{Executable: m.exe, DataDir: m.dataDir, DistDir: m.distDir, Port: port, HomeDir: m.home})
}

// serve runs the daemon until ctx ends or someone asks it to stop.
func (m *machine) serve(ctx context.Context, port int, bindHost string) (err error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	if bindHost == "" { // which would listen everywhere
		bindHost = loopback
	}
	release, err := m.claim(ctx)
	if err != nil {
		return err
	}
	defer release() // comes last: whoever waits for it finds the port and the database free

	store, err := sqlite.Open(m.dbPath())
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, store.Close()) }()

	untrusted := m.env("BABAVOSS_UNTRUSTED") == "1" || !isLoopbackHost(bindHost)
	engine := app.New(app.Config{
		Store: store, Config: m.config,
		Skills:  skilldist.New(m.distDir, m.home, quickjs.DescribeCode),
		VM:      quickjs.NewRunner(),
		HostIO:  hostio.New(hostio.Options{UntrustedRemote: untrusted}),
		Git:     gitrepo.New(),
		Service: m.loginService(port),
	})
	stopEngine := func() error {
		// The time to stop begins when the daemon stops, and ctx is over by then.
		stopping, done := context.WithTimeout(context.WithoutCancel(ctx), shutdownTimeout)
		defer done()
		return engine.Close(stopping)
	}

	listener, err := net.Listen("tcp", net.JoinHostPort(bindHost, strconv.Itoa(port)))
	if err != nil {
		return errors.Join(err, stopEngine())
	}
	actualPort := listener.Addr().(*net.TCPAddr).Port
	token, err := m.loadOrCreateToken()
	if err != nil {
		return errors.Join(err, listener.Close(), stopEngine())
	}
	machineName, _ := os.Hostname() // the HUD does without
	startedAt := time.Now()
	server := &http.Server{
		Handler: httpapi.NewServer(httpapi.Config{
			Port: actualPort, BindHost: bindHost, Token: token,
			RequireAuth: untrusted || m.env("BABAVOSS_REQUIRE_AUTH") == "1",
			Version:     version, DataDir: m.dataDir, DistDir: m.distDir, MachineName: machineName,
			Ephemeral: !m.isService(), StartedAt: startedAt, OnShutdown: cancel,
		}, engine).Handler(),
		ReadHeaderTimeout: headerTimeout,
	}
	info := ports.RunInfo{PID: os.Getpid(), Port: actualPort, Token: token, Version: version, StartedAt: startedAt}
	if err := m.config.SaveRunInfo(ctx, info); err != nil {
		return errors.Join(err, listener.Close(), stopEngine())
	}

	served := make(chan error, 1)
	go func() { served <- server.Serve(listener) }()
	log.Printf("babavoss %s listens on http://%s", version, listener.Addr())
	var failed error
	select {
	case <-ctx.Done():
	case failed = <-served:
	}

	// The next command must not find a daemon that is about to go.
	cleared := m.clearRunInfo()
	// The engine goes before the server, which waits for its streams, and only the engine ends those.
	closed := stopEngine()
	stopping, done := context.WithTimeout(context.WithoutCancel(ctx), shutdownTimeout)
	defer done()
	stopped := server.Shutdown(stopping)
	if stopped != nil {
		_ = server.Close()
	}
	log.Printf("babavoss stopped")
	return errors.Join(failed, cleared, closed, stopped)
}

// clearRunInfo takes away what this daemon said of itself, and leaves what another one did.
func (m *machine) clearRunInfo() error {
	ctx := context.Background()
	info, err := m.config.LoadRunInfo(ctx)
	if err != nil || info == nil || info.PID != os.Getpid() {
		return err
	}
	return m.config.ClearRunInfo(ctx)
}

// loadOrCreateToken returns $BABAVOSS_TOKEN when set, or a persistent random token stored in config/token (0600) so
// authenticated browsers and remote clients survive daemon restarts.
func (m *machine) loadOrCreateToken() (string, error) {
	if token := strings.TrimSpace(m.env("BABAVOSS_TOKEN")); token != "" {
		return token, nil
	}
	tokenPath := filepath.Join(m.dataDir, "config", "token")
	if raw, err := os.ReadFile(tokenPath); err == nil {
		if saved := strings.TrimSpace(string(raw)); saved != "" {
			return saved, nil
		}
	}
	token := newToken()
	if err := os.MkdirAll(filepath.Dir(tokenPath), 0o700); err != nil {
		return "", err
	}
	tmp := tokenPath + ".tmp"
	if err := os.WriteFile(tmp, []byte(token+"\n"), 0o600); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, tokenPath); err != nil {
		_ = os.Remove(tmp)
		return "", err
	}
	return token, nil
}

func newToken() string {
	raw := make([]byte, 32)
	_, _ = rand.Read(raw) // never fails
	return hex.EncodeToString(raw)
}

func isLoopbackHost(host string) bool {
	ip := net.ParseIP(strings.Trim(host, "[]"))
	return strings.EqualFold(host, "localhost") || (ip != nil && ip.IsLoopback())
}
