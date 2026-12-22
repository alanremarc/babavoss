// Package daemon implements the Baba Studio Host Daemon: multi-route Studio viewer, *.localhost baba hosting, WS RPC, live reload, host call controls, and audit.
package daemon

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/adapters/capabilities"
	"github.com/alanremarc/babavoss/backend/internal/adapters/headless"
	"github.com/alanremarc/babavoss/backend/internal/adapters/service"
	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/adapters/watcher"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
	"github.com/alanremarc/babavoss/backend/internal/daemon/studioembed"
	"github.com/alanremarc/babavoss/backend/internal/salience"
)

const (
	// DaemonVersion is the protocol and host version reported by /__api/ping and /__api/status.
	DaemonVersion        = "0.95.0-dev"
	sseHeartbeatInterval = 15 * time.Second
	isoMillisFormat      = "2006-01-02T15:04:05.000Z"
)

var mimeTypes = map[string]string{
	".html":  "text/html; charset=utf-8",
	".js":    "text/javascript; charset=utf-8",
	".mjs":   "text/javascript; charset=utf-8",
	".css":   "text/css; charset=utf-8",
	".wasm":  "application/wasm",
	".json":  "application/json; charset=utf-8",
	".svg":   "image/svg+xml",
	".png":   "image/png",
	".jpg":   "image/jpeg",
	".jpeg":  "image/jpeg",
	".webp":  "image/webp",
	".woff":  "font/woff",
	".woff2": "font/woff2",
	".ttf":   "font/ttf",
	".txt":   "text/plain; charset=utf-8",
}

type launchTokenRecord struct {
	Token        string
	BabaID       string
	Skill        string
	HomeDir      string
	Headless     bool
	SettingsView bool
	CreatedAt    time.Time
	// trial marks a VM that only tries out new code.
	trial *codeTrial
}

type settingsSocketClient struct {
	clientID  string
	skill     string
	homeDir   string
	conn      *websocket.Conn
	ctx       context.Context
	cancel    context.CancelFunc
	writeMu   sync.Mutex
	closeOnce sync.Once
}

func (c *settingsSocketClient) send(msg contracts.RpcDaemonToClient) {
	data, err := json.Marshal(msg)
	if err != nil {
		return
	}
	c.writeMu.Lock()
	defer c.writeMu.Unlock()
	writeCtx, cancel := context.WithTimeout(c.ctx, 5*time.Second)
	defer cancel()
	_ = c.conn.Write(writeCtx, websocket.MessageText, data)
}

func (c *settingsSocketClient) close(code websocket.StatusCode, reason string) {
	c.closeOnce.Do(func() {
		c.cancel()
		_ = c.conn.Close(code, reason)
	})
}

func isSettingsBabaID(babaID string) bool {
	return babaID == "baba-settings" || strings.HasPrefix(babaID, "baba-settings-")
}

// identity is who a baba is, apart from its state.
type identity struct {
	name   string
	avatar string
	chosen bool // by a person or an agent, after birth
}

type babaRuntimeSlot struct {
	babaID string
	skill  string

	// opSem serializes high-level baba operations (view, act, reload, browser connect/disconnect) without holding a mutex across I/O.
	opSem chan struct{}

	mu               sync.Mutex
	homeDir          string
	identity         identity
	title            string
	change           *contracts.BabaChange
	program          *contracts.DiscoveredSkill // the baba's own code, as its runtime runs it
	skillSource      contracts.SkillSourceKind
	clients          map[string]*connectedClient
	headlessInstance contracts.HeadlessInstance
	waitingRunners   []chan struct{}
	reloading        bool        // the host asked the baba's pages to load again, and they have not come back yet
	forgotten        bool        // nothing of the baba is left, so this slot must not be used again
	screenTimer      *time.Timer // runs after the last tab left, until the baba counts as on no screen
	usedAt           time.Time   // when something was last asked of the baba
	ops              []*babaOp
}

func (s *babaRuntimeSlot) cancelTimers() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.screenTimer != nil {
		s.screenTimer.Stop()
		s.screenTimer = nil
	}
}

// touch notes that the baba is in use now.
func (s *babaRuntimeSlot) touch() {
	s.mu.Lock()
	s.usedAt = time.Now()
	s.mu.Unlock()
}

func (s *babaRuntimeSlot) unusedFor() time.Duration {
	s.mu.Lock()
	defer s.mu.Unlock()
	return time.Since(s.usedAt)
}

func (s *babaRuntimeSlot) hasOps() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.ops) > 0
}

// take adopts who a sleeping baba is and its last change from its folder. One that was never saved keeps what it was born with.
func (s *babaRuntimeSlot) take(saved *contracts.SaveEnvelope) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if saved == nil {
		s.identity.chosen, s.change = false, nil
		return
	}
	s.identity = identity{name: saved.Name, avatar: saved.Avatar, chosen: saved.Chosen}
	s.title, s.change = saved.Title, saved.Change
}

// envelope is the baba's state.json at gen.
func (s *babaRuntimeSlot) envelope(gen int, state any) contracts.SaveEnvelope {
	s.mu.Lock()
	defer s.mu.Unlock()
	return contracts.SaveEnvelope{
		SchemaVersion: 1,
		BabaID:        s.babaID,
		Skill:         s.skill,
		Name:          s.identity.name,
		Avatar:        s.identity.avatar,
		Chosen:        s.identity.chosen,
		Title:         s.title,
		HomeDir:       s.homeDir,
		Gen:           gen,
		SavedAt:       nowISO(),
		Change:        s.change,
		State:         state,
	}
}

func (s *babaRuntimeSlot) getIdentity() identity {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.identity
}

func (s *babaRuntimeSlot) setIdentity(who identity) {
	s.mu.Lock()
	s.identity = who
	s.mu.Unlock()
}

func (s *babaRuntimeSlot) getName() string   { return s.getIdentity().name }
func (s *babaRuntimeSlot) getAvatar() string { return s.getIdentity().avatar }

// setBirth fills in what the baba lacks. A name it already goes by stays.
func (s *babaRuntimeSlot) setBirth(birth contracts.Birth) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.identity.name == "" {
		s.identity.name = birth.Name
	}
	if s.identity.avatar == "" {
		s.identity.avatar = birth.Avatar
	}
}

func (s *babaRuntimeSlot) getChange() *contracts.BabaChange {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.change
}

func (s *babaRuntimeSlot) setChange(change *contracts.BabaChange) {
	s.mu.Lock()
	s.change = change
	s.mu.Unlock()
}

func (s *babaRuntimeSlot) getProgram() *contracts.DiscoveredSkill {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.program
}

func (s *babaRuntimeSlot) setProgram(program *contracts.DiscoveredSkill) {
	s.mu.Lock()
	s.program = program
	s.mu.Unlock()
}

// bundleSha names the code the baba runs, or "" before it first woke.
func (s *babaRuntimeSlot) bundleSha() string {
	if program := s.getProgram(); program != nil {
		return program.BundleSha256
	}
	return ""
}

func newBabaRuntimeSlot(babaID, skill, homeDir string) *babaRuntimeSlot {
	return &babaRuntimeSlot{
		babaID:  babaID,
		skill:   skill,
		homeDir: homeDir,
		opSem:   make(chan struct{}, 1),
		clients: make(map[string]*connectedClient),
		usedAt:  time.Now(),
	}
}

func (s *babaRuntimeSlot) getHomeDir() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.homeDir
}

func (s *babaRuntimeSlot) getTitle() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.title
}

func (s *babaRuntimeSlot) setTitle(t string) {
	trimmed := strings.TrimSpace(t)
	if trimmed == "" {
		return
	}
	s.mu.Lock()
	s.title = trimmed
	s.mu.Unlock()
}

func (s *babaRuntimeSlot) clearTitle() {
	s.mu.Lock()
	s.title = ""
	s.mu.Unlock()
}

func (s *babaRuntimeSlot) setHomeDir(dir string) {
	if dir == "" {
		return
	}
	s.mu.Lock()
	s.homeDir = dir
	s.mu.Unlock()
}

func (s *babaRuntimeSlot) getSkillSource() contracts.SkillSourceKind {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.skillSource
}

func (s *babaRuntimeSlot) setSkillSource(src contracts.SkillSourceKind) {
	if src == "" {
		return
	}
	s.mu.Lock()
	s.skillSource = src
	s.mu.Unlock()
}

// acquire waits for the baba. It fails when the baba was closed or deleted meanwhile, since its id may be another slot by then.
func (s *babaRuntimeSlot) acquire(ctx context.Context) error {
	select {
	case s.opSem <- struct{}{}:
		return s.checkUsable()
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (s *babaRuntimeSlot) acquireWithTimeout(timeout time.Duration) bool {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	return s.acquire(ctx) == nil
}

func (s *babaRuntimeSlot) checkUsable() error {
	s.mu.Lock()
	forgotten := s.forgotten
	s.mu.Unlock()
	if forgotten {
		s.release()
		return fmt.Errorf(`Baba "%s" was closed`, s.babaID)
	}
	return nil
}

func (s *babaRuntimeSlot) release() {
	<-s.opSem
}

// Options configures a Baba Studio Host Daemon instance.
type Options struct {
	DataDir          string
	Port             *int
	DefaultHomeDir   string
	WatchSkills      *bool
	RunMode          contracts.HostRunMode
	ServiceManager   contracts.HostServiceManager
	HeadlessRuntime  contracts.HeadlessRuntime
	SkillRegistry    contracts.SkillRegistry
	BabaStore        contracts.BabaStore
	SettingsStore    contracts.SettingsStore
	HomeStore        contracts.HomeStore
	AuditLog         contracts.AuditLog
	JournalStore     contracts.JournalStore
	HostCapabilities contracts.HostCapabilities
	LogWriter        io.Writer
	OnRestart        func()
	RestAfter        time.Duration // how long a baba stays awake unseen and unused; 15 minutes when zero
	ScreenGrace      time.Duration // how long a baba counts as shown after its last tab left; 1.5 seconds when zero
}

type daemonAuditAdapter struct {
	d *Daemon
}

func (a *daemonAuditAdapter) Append(ctx context.Context, event contracts.AuditEvent) error {
	return a.d.appendAudit(ctx, event)
}

func (a *daemonAuditAdapter) Read(ctx context.Context, babaID string) ([]contracts.AuditEvent, error) {
	return a.d.audit.Read(ctx, babaID)
}

// Daemon is the Baba Studio Host Daemon serving Studio UI, *.localhost baba origins, WS RPC, and /__api/* endpoints.
type Daemon struct {
	paths                stores.DataPaths
	token                string
	bootID               string
	requestedPort        int
	defaultHomeDir       string
	watchEnabled         bool
	mode                 contracts.HostRunMode
	customServiceManager contracts.HostServiceManager
	onRestart            func()

	babas         *core.BabaRegistry
	cursors       *core.RouteCursorStore
	saves         contracts.BabaStore
	settings      contracts.SettingsStore
	homes         contracts.HomeStore
	audit         contracts.AuditLog
	journal       contracts.JournalStore
	friction      *core.FrictionStreaks
	auditSettings *stores.FileAuditSettingsStore
	registry      contracts.SkillRegistry
	capabilities  contracts.HostCapabilities
	headless      contracts.HeadlessRuntime

	watcherMu sync.Mutex
	watcher   *watcher.SkillWatcher

	tokensMu     sync.RWMutex
	launchTokens map[string]launchTokenRecord

	slotsMu sync.RWMutex
	slots   map[string]*babaRuntimeSlot

	birthMu          sync.Mutex
	bearing          atomic.Bool // one bearUnborn at a time
	withoutBirthRule sync.Map    // bundleSha256 of programs known to have no birth rule
	stillborn        sync.Map    // ids of babas that could not be given a birth

	openBabasMu   sync.RWMutex
	openBabas     map[string]contracts.OpenBabaRecord
	openBabaOrder []string

	settingsClientsMu sync.Mutex
	settingsClients   map[string]*settingsSocketClient

	settingsOriginMu  sync.RWMutex
	settingsOriginDir map[string]string

	sseMu        sync.RWMutex
	sseListeners map[chan scopedEvent]string

	held heldCalls

	stateMu   sync.RWMutex
	server    *http.Server
	ln        net.Listener
	boundPort int
	startedAt time.Time
	stopped   bool

	healthMu       sync.Mutex
	lastCPUTime    time.Duration
	lastCPUAt      time.Time
	lastCPUPercent float64

	serviceCacheMu  sync.Mutex
	cachedService   contracts.ServiceStatus
	cachedServiceAt time.Time

	logMu     sync.Mutex
	logWriter io.Writer

	stopOnce  sync.Once
	closingCh chan struct{}
	doneCh    chan struct{}
	serveErr  chan error
	rpcSeq    atomic.Uint64

	rpcTimeout time.Duration
	pageWait   time.Duration // how long a page the host asked to load again may take to come back
	restAfter  time.Duration // how long a baba stays awake on no screen with nothing asked of it
	// how long a baba counts as shown after its last tab left, so a browser reload does not read as closing and opening it
	screenGrace time.Duration
}

// New constructs a Daemon configured from opts without binding a port yet.
func New(opts Options) *Daemon {
	paths := stores.ResolveDataDir(opts.DataDir)
	requestedPort := stores.ResolveDaemonPort(opts.Port)

	defaultHomeDir := opts.DefaultHomeDir
	if strings.TrimSpace(defaultHomeDir) == "" {
		if cwd, err := os.Getwd(); err == nil {
			defaultHomeDir = cwd
		}
	}
	if defaultHomeDir != "" {
		if abs, err := filepath.Abs(defaultHomeDir); err == nil {
			defaultHomeDir = abs
		}
	}

	watchEnabled := true
	if opts.WatchSkills != nil {
		watchEnabled = *opts.WatchSkills
	}

	mode := opts.RunMode
	if mode == "" {
		mode = contracts.HostRunMode(service.DetectRunMode(nil))
	}

	d := &Daemon{
		paths:                paths,
		token:                randomHex(32),
		bootID:               randomHex(6),
		requestedPort:        requestedPort,
		defaultHomeDir:       defaultHomeDir,
		watchEnabled:         watchEnabled,
		mode:                 mode,
		customServiceManager: opts.ServiceManager,
		logWriter:            opts.LogWriter,
		onRestart:            opts.OnRestart,
		babas:                core.NewBabaRegistry(nowISO),
		cursors:              core.NewRouteCursorStore(),
		auditSettings:        stores.NewFileAuditSettingsStore(paths),
		launchTokens:         make(map[string]launchTokenRecord),
		slots:                make(map[string]*babaRuntimeSlot),
		openBabas:            make(map[string]contracts.OpenBabaRecord),
		openBabaOrder:        make([]string, 0),
		settingsClients:      make(map[string]*settingsSocketClient),
		settingsOriginDir:    make(map[string]string),
		sseListeners:         make(map[chan scopedEvent]string),
		lastCPUTime:          sampleProcessCPUTime(),
		lastCPUAt:            time.Now(),
		closingCh:            make(chan struct{}),
		doneCh:               make(chan struct{}),
		serveErr:             make(chan error, 1),
		rpcTimeout:           defaultRPCTimeout,
		pageWait:             30 * time.Second,
		restAfter:            cmp.Or(opts.RestAfter, 15*time.Minute),
		screenGrace:          cmp.Or(opts.ScreenGrace, 1500*time.Millisecond),
	}

	if d.logWriter == nil {
		d.logWriter = os.Stderr
	}
	if opts.BabaStore != nil {
		d.saves = opts.BabaStore
	} else {
		d.saves = stores.NewFileBabaStore(d.knownHomes)
	}
	if opts.SettingsStore != nil {
		d.settings = opts.SettingsStore
	} else {
		d.settings = stores.NewFileSettingsStore(paths)
	}
	if opts.HomeStore != nil {
		d.homes = opts.HomeStore
	} else {
		d.homes = stores.NewFileHomeStore(paths)
	}
	if opts.AuditLog != nil {
		d.audit = opts.AuditLog
	} else {
		d.audit = stores.NewFileAuditLog(paths)
	}
	if opts.JournalStore != nil {
		d.journal = opts.JournalStore
	} else {
		d.journal = stores.NewFileJournalStore(paths)
	}
	d.friction = core.NewFrictionStreaks()
	if restored, err := stores.ReadOpenBabas(paths); err == nil {
		for _, rec := range restored {
			d.openBabas[rec.BabaID] = rec
			d.openBabaOrder = append(d.openBabaOrder, rec.BabaID)
		}
	}
	if opts.SkillRegistry != nil {
		d.registry = opts.SkillRegistry
	} else {
		reg := stores.NewFileSkillRegistry(paths.GlobalSkillDirs...)
		reg.OnManifestWarning = func(manifestPath string, errs []string) {
			d.logf("invalid manifest %s: %s", manifestPath, strings.Join(errs, "; "))
		}
		d.registry = reg
	}
	if opts.HostCapabilities != nil {
		d.capabilities = opts.HostCapabilities
	} else {
		d.capabilities = capabilities.NewDaemonHostCapabilities(&daemonAuditAdapter{d: d}, d.gateCall)
	}
	if opts.HeadlessRuntime != nil {
		d.headless = opts.HeadlessRuntime
	} else {
		d.headless = headless.NewQjsRuntime()
	}

	return d
}

// Paths returns the resolved BABAVOSS_DATA directory layout.
func (d *Daemon) Paths() stores.DataPaths {
	return d.paths
}

// Port returns the currently bound TCP port (or the configured port before Start).
func (d *Daemon) Port() int {
	d.stateMu.RLock()
	defer d.stateMu.RUnlock()
	if d.boundPort > 0 {
		return d.boundPort
	}
	return d.requestedPort
}

// BootID returns the unique per-boot identifier reported by /__api/ping.
func (d *Daemon) BootID() string {
	return d.bootID
}

// Token returns the Bearer authentication token protecting /__api/* endpoints.
func (d *Daemon) Token() string {
	return d.token
}

// BaseURL returns the loopback HTTP base URL for the daemon.
func (d *Daemon) BaseURL() string {
	return fmt.Sprintf("http://127.0.0.1:%d", d.Port())
}

// Done returns a channel that is closed when Stop completes.
func (d *Daemon) Done() <-chan struct{} {
	return d.doneCh
}

// GetBabaRuntime reports the live runtime kind for babaID ("closed", "headless", or "browser").
func (d *Daemon) GetBabaRuntime(babaID string) contracts.BabaRuntimeKind {
	snap, ok := d.babas.Get(babaID)
	if !ok {
		return contracts.BabaRuntimeClosed
	}
	return snap.Runtime
}

func (d *Daemon) isStopped() bool {
	d.stateMu.RLock()
	defer d.stateMu.RUnlock()
	return d.stopped
}

// Start binds 127.0.0.1:<port>, starts the HTTP/WS server and optional skill watcher, and writes daemon.json.
func (d *Daemon) Start(ctx context.Context) (contracts.DaemonInfo, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	addr := fmt.Sprintf("127.0.0.1:%d", d.requestedPort)
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return contracts.DaemonInfo{}, fmt.Errorf("listen %s: %w", addr, err)
	}

	tcpAddr, ok := ln.Addr().(*net.TCPAddr)
	if !ok {
		_ = ln.Close()
		return contracts.DaemonInfo{}, errors.New("unexpected non-TCP listener address")
	}

	startedAt := time.Now().UTC()
	srv := &http.Server{
		Handler:           http.HandlerFunc(d.serveHTTP),
		ReadHeaderTimeout: 10 * time.Second,
	}

	d.stateMu.Lock()
	d.ln = ln
	d.server = srv
	d.boundPort = tcpAddr.Port
	d.startedAt = startedAt
	d.stopped = false
	d.stateMu.Unlock()

	if d.watchEnabled {
		w, watchErr := watcher.NewSkillWatcher(
			d.handleWatchedDistChange,
			d.handleWatchedPromptwareChange,
		)
		if watchErr == nil {
			d.watcherMu.Lock()
			d.watcher = w
			d.watcherMu.Unlock()
		}
	}

	// Requests wait in the listener until every baba is where the store looks for it.
	stores.MigrateSaves(ctx, d.paths, d.saves, func(dir string) { d.touchHomeIfDir(ctx, dir, "") }, d.logf)
	d.tidyAll(ctx)

	go func() {
		err := srv.Serve(ln)
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			select {
			case d.serveErr <- err:
			default:
			}
		}
	}()
	go d.bearUnborn()
	go d.rest()

	info := contracts.DaemonInfo{
		PID:       os.Getpid(),
		Port:      tcpAddr.Port,
		Version:   DaemonVersion,
		Token:     d.token,
		StartedAt: startedAt.Format(isoMillisFormat),
		DataDir:   d.paths.Root,
	}

	if err := stores.WriteDaemonInfo(d.paths, info); err != nil {
		_ = d.Stop(context.Background())
		return contracts.DaemonInfo{}, fmt.Errorf("write daemon info: %w", err)
	}

	if d.mode == contracts.HostRunModeEphemeral && d.defaultHomeDir != "" {
		d.touchHomeIfDir(ctx, d.defaultHomeDir, "")
	}

	return info, nil
}

// Stop gracefully shuts down watchers, SSE streams, headless VMs, WebSocket clients, HTTP server, and removes daemon.json.
func (d *Daemon) Stop(ctx context.Context) error {
	if ctx == nil {
		ctx = context.Background()
	}

	var stopErr error
	d.stopOnce.Do(func() {
		defer close(d.doneCh)
		close(d.closingCh)

		d.stateMu.Lock()
		d.stopped = true
		srv := d.server
		ln := d.ln
		d.server = nil
		d.ln = nil
		d.stateMu.Unlock()

		d.watcherMu.Lock()
		w := d.watcher
		d.watcher = nil
		d.watcherMu.Unlock()
		if w != nil {
			_ = w.Close()
		}

		d.closeAllSSE()

		// Snapshot and drain all slots.
		d.slotsMu.Lock()
		slots := make([]*babaRuntimeSlot, 0, len(d.slots))
		for _, s := range d.slots {
			slots = append(slots, s)
		}
		d.slots = make(map[string]*babaRuntimeSlot)
		d.slotsMu.Unlock()

		stopTimeoutCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()

		for _, slot := range slots {
			slot.cancelTimers()
			slot.mu.Lock()
			waiters := slot.waitingRunners
			slot.waitingRunners = nil
			slot.mu.Unlock()
			for _, ch := range waiters {
				close(ch)
			}
			// A baba at rest also saves what its quiet actions changed. A busy one keeps its last save, which holds every
			// acknowledged change.
			free := slot.acquireWithTimeout(100 * time.Millisecond)
			if runner := d.runner(slot); free && runner != nil && d.changed(slot) {
				snap, _ := d.babas.Get(slot.babaID)
				saveCtx, saved := context.WithTimeout(stopTimeoutCtx, 2*time.Second)
				_ = d.persistCheckpoint(saveCtx, slot, runner, snap.Gen)
				saved()
			}
			d.stopSlotRuntimes(stopTimeoutCtx, slot, "daemon shutdown")
			if free || slot.acquireWithTimeout(500*time.Millisecond) { // an operation cut off just now may still be saving
				d.babas.Sleep(slot.babaID, contracts.BabaTransitionShutdown)
				d.settle(stopTimeoutCtx, slot)
				slot.release()
			}
		}

		if srv != nil {
			shutdownCtx, shutdownCancel := context.WithTimeout(ctx, 500*time.Millisecond)
			if err := srv.Shutdown(shutdownCtx); err != nil {
				_ = srv.Close()
			}
			shutdownCancel()
		} else if ln != nil {
			_ = ln.Close()
		}

		if err := stores.RemoveDaemonInfo(d.paths); err != nil {
			stopErr = err
		}
	})

	return stopErr
}

// --- Studio Event SSE ---

// scopedEvent is a Studio event with the home it concerns, or "" when it concerns all of them.
type scopedEvent struct {
	contracts.StudioEvent
	homeDir string
}

func (d *Daemon) emitStudioEvent(kind contracts.StudioEventKind, payload any) {
	ev := scopedEvent{StudioEvent: contracts.StudioEvent{Type: kind, At: nowISO(), Payload: payload}}
	switch p := payload.(type) {
	case map[string]any:
		if babaID, ok := p["babaId"].(string); ok {
			ev.homeDir = d.babaHomeDir(context.Background(), babaID)
		}
	case contracts.AuditEvent:
		ev.homeDir = p.HomeDir
	}

	d.sseMu.RLock()
	defer d.sseMu.RUnlock()
	for ch, scopeDir := range d.sseListeners {
		if scopeDir != "" && ev.homeDir != "" && scopeDir != ev.homeDir {
			continue
		}
		select {
		case ch <- ev:
		default:
			// Drop if listener is stalled to avoid blocking daemon operations.
		}
	}
}

// addSSEListener subscribes to the events of one home, or of all when homeDir is empty.
func (d *Daemon) addSSEListener(homeDir string) chan scopedEvent {
	ch := make(chan scopedEvent, 64)
	d.sseMu.Lock()
	d.sseListeners[ch] = homeDir
	d.sseMu.Unlock()
	return ch
}

func (d *Daemon) removeSSEListener(ch chan scopedEvent) {
	d.sseMu.Lock()
	delete(d.sseListeners, ch)
	d.sseMu.Unlock()
}

func (d *Daemon) closeAllSSE() {
	d.sseMu.Lock()
	for ch := range d.sseListeners {
		delete(d.sseListeners, ch)
	}
	d.sseMu.Unlock()
}

func (d *Daemon) handleEventsStream(w http.ResponseWriter, r *http.Request, scopeDir string) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeJSON(w, http.StatusInternalServerError, apiErrorBody(contracts.E_INTERNAL, "streaming unsupported"))
		return
	}

	w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.WriteHeader(http.StatusOK)

	if _, err := fmt.Fprint(w, ": connected\n\n"); err != nil {
		return
	}
	flusher.Flush()

	ch := d.addSSEListener(scopeDir)
	defer d.removeSSEListener(ch)

	ticker := time.NewTicker(sseHeartbeatInterval)
	defer ticker.Stop()

	ctx := r.Context()
	for {
		select {
		case <-ctx.Done():
			return
		case <-d.closingCh:
			return
		case <-d.doneCh:
			return
		case ev := <-ch:
			if ev.Type == contracts.StudioEventCallsChanged {
				ev.Payload = d.waitingCalls()
			}
			raw, err := json.Marshal(ev.StudioEvent)
			if err != nil {
				continue
			}
			if _, err := fmt.Fprintf(w, "data: %s\n\n", raw); err != nil {
				return
			}
			flusher.Flush()
		case <-ticker.C:
			if _, err := fmt.Fprint(w, ": ping\n\n"); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

// --- HTTP Routing ---

func (d *Daemon) serveHTTP(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/__api/") {
		d.handleAPI(w, r)
		return
	}

	if strings.HasPrefix(r.URL.Path, "/__open/") {
		d.serveOpenRedirect(w, r)
		return
	}

	parsedHost := core.ParseHostHeader(r.Host)

	if r.URL.Path == "/__baba/rpc" {
		d.handleWS(w, r, parsedHost)
		return
	}

	if parsedHost.Kind == core.HostRouteStudio {
		if strings.HasPrefix(r.URL.Path, avatarPath) {
			d.serveAvatar(w, r)
			return
		}
		d.serveStudio(w, r)
		return
	}

	if parsedHost.Kind == core.HostRouteBaba {
		if r.URL.Path == "/__baba/ping" { // a page that lost its host asks here until one answers
			w.Header().Set("Cache-Control", "no-store")
			w.WriteHeader(http.StatusNoContent)
			return
		}
		d.serveBabaAsset(w, r, parsedHost.Skill, parsedHost.BabaID)
		return
	}

	http.Error(w, fmt.Sprintf("Invalid Host header: %s", parsedHost.Host), http.StatusBadRequest)
}

func (d *Daemon) serveOpenRedirect(w http.ResponseWriter, r *http.Request) {
	rest := strings.TrimPrefix(r.URL.Path, "/__open/")
	rawParts := strings.Split(rest, "/")
	parts := make([]string, 0, len(rawParts))
	for _, p := range rawParts {
		if p != "" {
			parts = append(parts, p)
		}
	}
	var babaID, skill string
	if len(parts) > 0 {
		babaID = parts[0]
	}
	if len(parts) > 1 {
		skill = parts[1]
	}

	if !core.IsValidSlug(babaID) || !core.IsValidSlug(skill) {
		http.Error(w, "Invalid babaId or skill name", http.StatusBadRequest)
		return
	}

	target := fmt.Sprintf("http://%s.%s.localhost:%d/", skill, babaID, d.Port())
	http.Redirect(w, r, target, http.StatusFound)
}

func toEmbedSettings(s contracts.StudioSettings) *studioembed.StudioSettings {
	return &studioembed.StudioSettings{
		SchemaVersion: s.SchemaVersion,
		Mode:          string(s.Mode),
		Theme:         string(s.Theme),
		Hue:           s.Hue,
		Tint:          s.Tint,
		Vivid:         s.Vivid,
		Side:          string(s.Side),
		Motion:        string(s.Motion),
		Scale:         s.Scale,
	}
}

// studioInitialState hydrates one browser tab: one home when HomeSlug is set, the voss's own page otherwise.
type studioInitialState struct {
	HomeSlug        string                             `json:"homeSlug,omitempty"`
	UnknownHome     string                             `json:"unknownHome,omitempty"`
	Homes           []contracts.ApiHomeSummary         `json:"homes"`
	Skills          []contracts.ApiSkillSummary        `json:"skills"`
	Babas           []contracts.ApiBabaSummary         `json:"babas"`
	HeldCalls       []contracts.HeldCall               `json:"heldCalls"`
	Status          *contracts.ApiStatusResponse       `json:"status,omitempty"`
	LayeredSettings *contracts.LayeredSettingsSnapshot `json:"layeredSettings,omitempty"`
	Promptware      *salience.SkillsView               `json:"promptware,omitempty"`
}

func findHomeBySlug(homes []contracts.ApiHomeSummary, slug string) *contracts.ApiHomeSummary {
	for i := range homes {
		if homes[i].Slug == slug {
			return &homes[i]
		}
	}
	return nil
}

// homeSlug reads the home from the first segment of a Studio path. Only the URL decides which home a tab hosts.
func homeSlug(urlPath string) string {
	first, _, _ := strings.Cut(strings.TrimPrefix(urlPath, "/"), "/")
	return first
}

// vossName is what the person calls this voss: the machine's name, without its domain.
func vossName() string {
	name, _ := os.Hostname()
	if short, _, _ := strings.Cut(name, "."); short != "" {
		return short
	}
	return "This computer"
}

func (d *Daemon) serveStudio(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/__studio/") {
		rel := strings.TrimPrefix(r.URL.Path, "/__studio/")
		data, contentType, cacheControl, ok := studioembed.ServeAsset(rel)
		if !ok {
			http.Error(w, fmt.Sprintf("Studio asset not found: %s", rel), http.StatusNotFound)
			return
		}
		w.Header().Set("Content-Type", contentType)
		w.Header().Set("Cache-Control", cacheControl)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(data)
		return
	}

	ctx := r.Context()
	homesRes, _ := d.ListHomes(ctx)
	slug := homeSlug(r.URL.Path)
	home := findHomeBySlug(homesRes.Homes, slug)

	initial := &studioInitialState{}
	homeDir := ""
	if home == nil {
		// The voss's own page: every home, and the babas awake in each.
		initial.UnknownHome = slug
		initial.Homes = homesRes.Homes
		awake, _ := d.ListBabas(ctx, false, false)
		initial.Babas = awake.Babas
		if initial.Babas == nil {
			initial.Babas = []contracts.ApiBabaSummary{}
		}
		initial.Skills = []contracts.ApiSkillSummary{}
	} else {
		homeDir = absCleanPath(home.Path)
		initial.HomeSlug = home.Slug
		initial.Homes = []contracts.ApiHomeSummary{*home}
		babasRes, _ := d.ListBabas(ctx, true, false)
		initial.Babas = babasIn(babasRes.Babas, homeDir)
		skillsRes, _ := d.ListSkills(ctx, homeDir, "home")
		initial.Skills = skillsRes.Skills
		if statusRes, statusErr := d.GetStatus(ctx); statusErr == nil {
			initial.Status = &statusRes
		}
		pw := salience.ListPromptwareHome(homeDir, d.promptwareExtraUserHomeDir(), salience.ScopeHome)
		initial.Promptware = &pw
	}
	initial.HeldCalls = d.waitingCalls().Calls

	settings := contracts.DefaultStudioSettings
	if layered, err := d.GetLayeredSettings(ctx, homeDir); err == nil {
		settings = layered.Effective
		initial.LayeredSettings = &layered
	}

	if homeDir == "" {
		homeDir = d.defaultHomeDir
	}
	html := studioembed.RenderStudioHTML(studioembed.RenderOptions{
		Port:        d.Port(),
		Token:       d.token,
		BootID:      d.bootID,
		HomeDir:     homeDir,
		VossName:    vossName(),
		VossAddress: vossAddress(),
		Version:     DaemonVersion,
		Settings:    toEmbedSettings(settings),
		Initial:     initial,
	})
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(html))
}

func (d *Daemon) serveBabaAsset(w http.ResponseWriter, r *http.Request, skillName, babaID string) {
	ctx := r.Context()

	isSettingsRoute := r.URL.Query().Get("__view") == "settings" || isSettingsBabaID(babaID)
	originKey := skillName + ":" + babaID

	homeDir := d.defaultHomeDir
	if isSettingsRoute {
		if r.URL.Query().Has("__view") || r.URL.Query().Has("__home") || r.URL.Query().Has("__homeDir") {
			homeDir = d.resolveHomeDirFromParams(ctx, r.URL.Query().Get("__home"), r.URL.Query().Get("__homeDir"))
			d.settingsOriginMu.Lock()
			d.settingsOriginDir[originKey] = homeDir
			d.settingsOriginMu.Unlock()
		} else {
			d.settingsOriginMu.RLock()
			if stored, ok := d.settingsOriginDir[originKey]; ok {
				homeDir = stored
			} else {
				homeDir = ""
			}
			d.settingsOriginMu.RUnlock()
		}
	}

	// The settings page of a skill belongs to no baba, so it comes from the skill itself.
	var program *contracts.DiscoveredSkill
	var status int
	var err error
	if isSettingsRoute {
		program, status, err = d.settingsProgram(ctx, homeDir, skillName)
	} else {
		isPage := r.URL.Path == "/" || r.URL.Path == "" || strings.HasSuffix(r.URL.Path, ".html")
		program, homeDir, status, err = d.babaProgram(ctx, babaID, skillName, isPage)
	}
	if err != nil {
		http.Error(w, err.Error(), status)
		return
	}
	serveDir := program.DistDir

	rawPath := r.URL.Path
	relPath := "index.html"
	if rawPath != "/" && rawPath != "" {
		relPath = strings.TrimLeft(rawPath, "/")
	}

	fullPath := filepath.Clean(filepath.Join(serveDir, filepath.FromSlash(relPath)))
	relCheck, relErr := filepath.Rel(serveDir, fullPath)
	if relErr != nil || relCheck == ".." || strings.HasPrefix(relCheck, ".."+string(filepath.Separator)) || filepath.IsAbs(relCheck) {
		http.Error(w, "Forbidden", http.StatusForbidden)
		return
	}

	info, statErr := os.Stat(fullPath)
	if statErr != nil || !info.Mode().IsRegular() {
		http.Error(w, fmt.Sprintf("Asset not found: %s", r.URL.Path), http.StatusNotFound)
		return
	}

	// Ensure resolved symlinks remain inside distDir.
	if realServeDir, err1 := filepath.EvalSymlinks(serveDir); err1 == nil {
		if realFullPath, err2 := filepath.EvalSymlinks(fullPath); err2 == nil {
			realRel, err3 := filepath.Rel(realServeDir, realFullPath)
			if err3 != nil || realRel == ".." || strings.HasPrefix(realRel, ".."+string(filepath.Separator)) || filepath.IsAbs(realRel) {
				http.Error(w, "Forbidden", http.StatusForbidden)
				return
			}
		}
	}

	ext := strings.ToLower(filepath.Ext(fullPath))
	contentType, ok := mimeTypes[ext]
	if !ok {
		contentType = "application/octet-stream"
	}

	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "no-store")

	if program.Manifest.CoopCoep != nil && *program.Manifest.CoopCoep {
		w.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
		w.Header().Set("Cross-Origin-Embedder-Policy", "require-corp")
	}

	if ext == ".html" {
		rawHTML, readErr := os.ReadFile(fullPath)
		if readErr != nil {
			http.Error(w, fmt.Sprintf("Failed to read asset: %s", r.URL.Path), http.StatusInternalServerError)
			return
		}

		launchToken := d.mintLaunchToken(launchTokenRecord{BabaID: babaID, Skill: skillName, HomeDir: homeDir, SettingsView: isSettingsRoute})

		hostHeader := r.Host
		if hostHeader == "" {
			hostHeader = fmt.Sprintf("%s.%s.localhost:%d", skillName, babaID, d.Port())
		}
		// connect-src keeps every outside connection on host.*, where it is measured. data: and blob: never leave the page.
		w.Header().Set("Content-Security-Policy", fmt.Sprintf(
			"frame-ancestors http://localhost:%d http://127.0.0.1:%d; connect-src 'self' ws://%s data: blob:",
			d.Port(), d.Port(), hostHeader,
		))
		rpcURL := fmt.Sprintf("ws://%s/__baba/rpc?token=%s", hostHeader, url.QueryEscape(launchToken))
		settings, err := d.GetSettings(ctx, homeDir)
		if err != nil {
			settings = contracts.DefaultStudioSettings
		}
		var skillSettingsPtr *contracts.LayeredSkillSettingsSnapshot
		if skillSnap, ssErr := d.GetLayeredSkillSettings(ctx, skillName, homeDir); ssErr == nil {
			skillSnapCopy := skillSnap
			skillSettingsPtr = &skillSnapCopy
		}

		viewMode := "ui"
		if isSettingsRoute {
			viewMode = "settings"
		}
		injected := InjectBootstrapIntoHTML(string(rawHTML), BootstrapConfig{
			View:          viewMode,
			RPCURL:        rpcURL,
			LaunchToken:   launchToken,
			Skill:         skillName,
			BabaID:        babaID,
			Settings:      &settings,
			SkillSettings: skillSettingsPtr,
		})

		w.Header().Set("X-Baba-Launch-Token", launchToken)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(injected))
		return
	}

	if relPath == "blueprint.js" || relPath == "surface.js" {
		// The program runs in the host. A page built to load it gets an empty module, and stays a screen.
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("export {}\n"))
		return
	}

	data, readErr := os.ReadFile(fullPath)
	if readErr != nil {
		http.Error(w, fmt.Sprintf("Failed to read asset: %s", r.URL.Path), http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(data)
}

func notBuiltPage(skillName string) error {
	return fmt.Errorf(`Skill "%s" has not built dist/ yet — build dist/blueprint.js and dist/index.html with your skill toolchain first.`, skillName)
}

func (d *Daemon) settingsProgram(ctx context.Context, homeDir, skillName string) (*contracts.DiscoveredSkill, int, error) {
	skill, err := d.resolveSkillForRuntime(ctx, homeDir, skillName)
	if err != nil || skill == nil {
		return nil, http.StatusNotFound, fmt.Errorf(`Skill "%s" not found`, skillName)
	}
	if skill.Mode == contracts.SkillBundleDev {
		return nil, http.StatusServiceUnavailable, notBuiltPage(skillName)
	}
	return skill, 0, nil
}

// babaProgram returns the baba's own code and its home. A page about to load wakes the baba first.
func (d *Daemon) babaProgram(ctx context.Context, babaID, skillName string, isPage bool) (*contracts.DiscoveredSkill, string, int, error) {
	slot, err := d.knownBaba(ctx, babaID)
	if err != nil {
		return nil, "", http.StatusInternalServerError, err
	}
	if slot == nil && isPage {
		if skill, err := d.resolveSkillForRuntime(ctx, d.defaultHomeDir, skillName); err == nil && skill != nil {
			slot = d.getOrCreateSlot(babaID, skillName, d.defaultHomeDir)
		}
	}
	if slot == nil || slot.skill != skillName {
		return nil, "", http.StatusNotFound, fmt.Errorf(`Skill "%s" not found`, skillName)
	}
	if isPage {
		if err := d.prepareForPage(ctx, slot); errors.Is(err, errNotBuilt) {
			return nil, "", http.StatusServiceUnavailable, notBuiltPage(skillName)
		} else if err != nil {
			status := http.StatusInternalServerError
			if errorShape(err).Code == contracts.E_LEASE_LOST {
				status = http.StatusConflict
			}
			return nil, "", status, err
		}
	}
	program := d.ownProgram(slot)
	if program == nil {
		return nil, "", http.StatusNotFound, fmt.Errorf(`Baba "%s" is not open`, babaID)
	}
	return program, slot.getHomeDir(), 0, nil
}

// --- Tokens & Helpers ---

func (d *Daemon) mintLaunchToken(record launchTokenRecord) string {
	record.Token = randomHex(16)
	record.CreatedAt = time.Now()
	d.tokensMu.Lock()
	d.launchTokens[record.Token] = record
	d.tokensMu.Unlock()
	return record.Token
}

func (d *Daemon) dropLaunchToken(token string) {
	d.tokensMu.Lock()
	delete(d.launchTokens, token)
	d.tokensMu.Unlock()
}

func (d *Daemon) getLaunchToken(token string) (launchTokenRecord, bool) {
	d.tokensMu.RLock()
	rec, ok := d.launchTokens[token]
	d.tokensMu.RUnlock()
	return rec, ok
}

func (d *Daemon) nextRPCID(prefix string) string {
	return fmt.Sprintf("%s-%d", prefix, d.rpcSeq.Add(1))
}

func (d *Daemon) getSlot(babaID string) *babaRuntimeSlot {
	d.slotsMu.RLock()
	slot := d.slots[babaID]
	d.slotsMu.RUnlock()
	return slot
}

// getOrCreateSlot returns the slot of a baba. A baba that has one stays in its home.
func (d *Daemon) getOrCreateSlot(babaID, skill, homeDir string) *babaRuntimeSlot {
	d.slotsMu.Lock()
	if existing, ok := d.slots[babaID]; ok {
		d.slotsMu.Unlock()
		d.babas.Register(babaID, skill, existing.getHomeDir(), 0)
		return existing
	}

	d.babas.Register(babaID, skill, homeDir, 0)
	slot := newBabaRuntimeSlot(babaID, skill, homeDir)
	d.slots[babaID] = slot
	d.slotsMu.Unlock()
	return slot
}

func (d *Daemon) logf(format string, args ...any) {
	if d.logWriter == nil {
		return
	}
	msg := fmt.Sprintf(format, args...)
	d.logMu.Lock()
	_, _ = fmt.Fprintf(d.logWriter, "[babastudio] %s %s\n", time.Now().UTC().Format(time.RFC3339), msg)
	d.logMu.Unlock()
}

func (d *Daemon) invalidateSkillRegistryCache() {
	if fr, ok := d.registry.(*stores.FileSkillRegistry); ok {
		fr.InvalidateAll()
	}
}

func (d *Daemon) invalidateServiceCache() {
	d.serviceCacheMu.Lock()
	d.cachedServiceAt = time.Time{}
	d.serviceCacheMu.Unlock()
}

func nowISO() string {
	return time.Now().UTC().Format(isoMillisFormat)
}

func randomHex(numBytes int) string {
	buf := make([]byte, numBytes)
	if _, err := rand.Read(buf); err != nil {
		return fmt.Sprintf("%016x", time.Now().UnixNano())
	}
	return hex.EncodeToString(buf)
}

func jsonByteLength(value any) int {
	raw, err := json.Marshal(value)
	if err != nil {
		return 0
	}
	return len(raw)
}

func absCleanPath(p string) string {
	if p == "" {
		return ""
	}
	if abs, err := filepath.Abs(p); err == nil {
		return filepath.Clean(abs)
	}
	return filepath.Clean(p)
}
