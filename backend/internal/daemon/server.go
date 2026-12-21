// Package daemon implements the Baba Studio Host Daemon: multi-route Studio viewer, *.localhost task hosting, WS RPC, live reload, permissions, and audit.
package daemon

import (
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
	DaemonVersion        = "0.92.0"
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
	TaskID       string
	Skill        string
	ProjectDir   string
	Headless     bool
	SettingsView bool
	CreatedAt    time.Time
}

type settingsSocketClient struct {
	clientID   string
	skill      string
	projectDir string
	conn       *websocket.Conn
	ctx        context.Context
	cancel     context.CancelFunc
	writeMu    sync.Mutex
	closeOnce  sync.Once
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

func isSettingsTaskID(taskID string) bool {
	return taskID == "baba-settings" || strings.HasPrefix(taskID, "baba-settings-")
}

type taskRuntimeSlot struct {
	taskID string
	skill  string

	// opSem serializes high-level task operations (view, act, reload, browser connect/disconnect) without holding a mutex across I/O.
	opSem chan struct{}

	mu               sync.Mutex
	projectDir       string
	title            string
	skillSource      contracts.SkillSourceKind
	clients          map[string]*connectedClient
	headlessInstance contracts.HeadlessInstance
	loadedFromDisk   bool
	waitingLeaders   []chan struct{}
	reloading        bool
	disconnectTimer  *time.Timer
}

func (s *taskRuntimeSlot) cancelDisconnectTimer() {
	s.mu.Lock()
	if s.disconnectTimer != nil {
		s.disconnectTimer.Stop()
		s.disconnectTimer = nil
	}
	s.mu.Unlock()
}

func newTaskRuntimeSlot(taskID, skill, projectDir string) *taskRuntimeSlot {
	return &taskRuntimeSlot{
		taskID:     taskID,
		skill:      skill,
		projectDir: projectDir,
		opSem:      make(chan struct{}, 1),
		clients:    make(map[string]*connectedClient),
	}
}

func (s *taskRuntimeSlot) getProjectDir() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.projectDir
}

func (s *taskRuntimeSlot) getTitle() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.title
}

func (s *taskRuntimeSlot) setTitle(t string) {
	trimmed := strings.TrimSpace(t)
	if trimmed == "" {
		return
	}
	s.mu.Lock()
	s.title = trimmed
	s.mu.Unlock()
}

func (s *taskRuntimeSlot) clearTitle() {
	s.mu.Lock()
	s.title = ""
	s.mu.Unlock()
}

func (s *taskRuntimeSlot) isReloading() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.reloading
}

func (s *taskRuntimeSlot) setProjectDir(dir string) {
	if dir == "" {
		return
	}
	s.mu.Lock()
	s.projectDir = dir
	s.mu.Unlock()
}

func (s *taskRuntimeSlot) getSkillSource() contracts.SkillSourceKind {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.skillSource
}

func (s *taskRuntimeSlot) setSkillSource(src contracts.SkillSourceKind) {
	if src == "" {
		return
	}
	s.mu.Lock()
	s.skillSource = src
	s.mu.Unlock()
}

func (s *taskRuntimeSlot) acquire(ctx context.Context) error {
	if ctx == nil {
		s.opSem <- struct{}{}
		return nil
	}
	select {
	case s.opSem <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (s *taskRuntimeSlot) acquireWithTimeout(timeout time.Duration) bool {
	if timeout <= 0 {
		select {
		case s.opSem <- struct{}{}:
			return true
		default:
			return false
		}
	}
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	select {
	case s.opSem <- struct{}{}:
		return true
	case <-timer.C:
		return false
	}
}

func (s *taskRuntimeSlot) release() {
	<-s.opSem
}

// Options configures a Baba Studio Host Daemon instance.
type Options struct {
	Home              string
	Port              *int
	DefaultProjectDir string
	WatchSkills       *bool
	RunMode           contracts.HostRunMode
	ServiceManager    contracts.HostServiceManager
	HeadlessRuntime   contracts.HeadlessRuntime
	SkillRegistry     contracts.SkillRegistry
	SaveStore         contracts.SaveStore
	SnapshotStore     contracts.SnapshotStore
	PermissionStore   contracts.PermissionStore
	SettingsStore     contracts.SettingsStore
	ProjectStore      contracts.ProjectStore
	AuditLog          contracts.AuditLog
	JournalStore      contracts.JournalStore
	HostCapabilities  contracts.HostCapabilities
	LogWriter         io.Writer
	OnRestart         func()
}

type daemonAuditAdapter struct {
	d *Daemon
}

func (a *daemonAuditAdapter) Append(ctx context.Context, event contracts.AuditEvent) error {
	return a.d.appendAudit(ctx, event)
}

func (a *daemonAuditAdapter) Read(ctx context.Context, taskID string) ([]contracts.AuditEvent, error) {
	return a.d.audit.Read(ctx, taskID)
}

// Daemon is the Baba Studio Host Daemon serving Studio UI, *.localhost task origins, WS RPC, and /__api/* endpoints.
type Daemon struct {
	paths                stores.SurfaceHomePaths
	token                string
	bootID               string
	requestedPort        int
	defaultProjectDir    string
	watchEnabled         bool
	mode                 contracts.HostRunMode
	customServiceManager contracts.HostServiceManager
	onRestart            func()

	tasks         *core.TaskRegistry
	cursors       *core.RouteCursorStore
	saves         contracts.SaveStore
	snapshots     contracts.SnapshotStore
	permissions   contracts.PermissionStore
	settings      contracts.SettingsStore
	projects      contracts.ProjectStore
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
	slots   map[string]*taskRuntimeSlot

	openTasksMu   sync.RWMutex
	openTasks     map[string]contracts.OpenTaskRecord
	openTaskOrder []string

	settingsClientsMu sync.Mutex
	settingsClients   map[string]*settingsSocketClient

	settingsOriginMu  sync.RWMutex
	settingsOriginDir map[string]string

	sseMu        sync.RWMutex
	sseListeners map[chan contracts.StudioEvent]struct{}

	pendingMu          sync.RWMutex
	pendingPermissions []contracts.PendingPermissionAlert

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
}

// New constructs a Daemon configured from opts without binding a port yet.
func New(opts Options) *Daemon {
	paths := stores.ResolveSurfaceHome(opts.Home)
	_ = stores.MigrateLegacyHome(paths)
	requestedPort := stores.ResolveDaemonPort(opts.Port)

	defaultProjectDir := opts.DefaultProjectDir
	if strings.TrimSpace(defaultProjectDir) == "" {
		if cwd, err := os.Getwd(); err == nil {
			defaultProjectDir = cwd
		}
	}
	if defaultProjectDir != "" {
		if abs, err := filepath.Abs(defaultProjectDir); err == nil {
			defaultProjectDir = abs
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
		defaultProjectDir:    defaultProjectDir,
		watchEnabled:         watchEnabled,
		mode:                 mode,
		customServiceManager: opts.ServiceManager,
		logWriter:            opts.LogWriter,
		onRestart:            opts.OnRestart,
		tasks:                core.NewTaskRegistry(nowISO),
		cursors:              core.NewRouteCursorStore(),
		auditSettings:        stores.NewFileAuditSettingsStore(paths),
		launchTokens:         make(map[string]launchTokenRecord),
		slots:                make(map[string]*taskRuntimeSlot),
		openTasks:            make(map[string]contracts.OpenTaskRecord),
		openTaskOrder:        make([]string, 0),
		settingsClients:      make(map[string]*settingsSocketClient),
		settingsOriginDir:    make(map[string]string),
		sseListeners:         make(map[chan contracts.StudioEvent]struct{}),
		pendingPermissions:   make([]contracts.PendingPermissionAlert, 0),
		lastCPUTime:          sampleProcessCPUTime(),
		lastCPUAt:            time.Now(),
		closingCh:            make(chan struct{}),
		doneCh:               make(chan struct{}),
		serveErr:             make(chan error, 1),
	}

	if d.logWriter == nil {
		d.logWriter = os.Stderr
	}
	if opts.SaveStore != nil {
		d.saves = opts.SaveStore
	} else {
		d.saves = stores.NewFileSaveStore(paths)
	}
	if opts.SnapshotStore != nil {
		d.snapshots = opts.SnapshotStore
	} else {
		d.snapshots = stores.NewFileSnapshotStore(paths)
	}
	if opts.PermissionStore != nil {
		d.permissions = opts.PermissionStore
	} else {
		d.permissions = stores.NewFilePermissionStore(paths)
	}
	if opts.SettingsStore != nil {
		d.settings = opts.SettingsStore
	} else {
		d.settings = stores.NewFileSettingsStore(paths)
	}
	if opts.ProjectStore != nil {
		d.projects = opts.ProjectStore
	} else {
		d.projects = stores.NewFileProjectStore(paths)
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
	if restored, err := stores.ReadOpenTasks(paths); err == nil {
		for _, rec := range restored {
			d.openTasks[rec.TaskID] = rec
			d.openTaskOrder = append(d.openTaskOrder, rec.TaskID)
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
		caps := capabilities.NewDaemonHostCapabilities(
			d.permissions,
			&daemonAuditAdapter{d: d},
			d.recordPermissionAlert,
		)
		caps.SetGuardrailsProvider(func(ctx context.Context, projectDir string) contracts.GuardrailsMode {
			settings, err := d.GetSettings(ctx, projectDir)
			if err != nil || settings.Guardrails == "" {
				return contracts.GuardrailsAudit
			}
			return settings.Guardrails
		})
		d.capabilities = caps
	}
	if opts.HeadlessRuntime != nil {
		d.headless = opts.HeadlessRuntime
	} else {
		d.headless = headless.NewDefaultCompositeRuntime()
	}

	return d
}

// Paths returns the resolved SURFACE_HOME directory layout.
func (d *Daemon) Paths() stores.SurfaceHomePaths {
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

// GetTaskRuntime reports the live runtime kind for taskID ("closed", "headless", or "browser").
func (d *Daemon) GetTaskRuntime(taskID string) contracts.TaskRuntimeKind {
	snap, ok := d.tasks.Get(taskID)
	if !ok {
		return contracts.TaskRuntimeClosed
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

	go func() {
		err := srv.Serve(ln)
		if err != nil && !errors.Is(err, http.ErrServerClosed) {
			select {
			case d.serveErr <- err:
			default:
			}
		}
	}()

	info := contracts.DaemonInfo{
		PID:       os.Getpid(),
		Port:      tcpAddr.Port,
		Version:   DaemonVersion,
		Token:     d.token,
		StartedAt: startedAt.Format(isoMillisFormat),
		Home:      d.paths.Root,
	}

	if err := stores.WriteDaemonInfo(d.paths, info); err != nil {
		_ = d.Stop(context.Background())
		return contracts.DaemonInfo{}, fmt.Errorf("write daemon info: %w", err)
	}

	// Seed project registry from existing saves and (for ephemeral runs) defaultProjectDir.
	if saved, listErr := d.saves.List(ctx); listErr == nil {
		for _, s := range saved {
			if s.ProjectDir != "" {
				d.touchProjectIfDir(ctx, s.ProjectDir, "")
			}
		}
	}
	if d.mode == contracts.HostRunModeEphemeral && d.defaultProjectDir != "" {
		d.touchProjectIfDir(ctx, d.defaultProjectDir, "")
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
		slots := make([]*taskRuntimeSlot, 0, len(d.slots))
		for _, s := range d.slots {
			slots = append(slots, s)
		}
		d.slots = make(map[string]*taskRuntimeSlot)
		d.slotsMu.Unlock()

		stopTimeoutCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()

		for _, slot := range slots {
			slot.mu.Lock()
			inst := slot.headlessInstance
			slot.headlessInstance = nil
			clients := make([]*connectedClient, 0, len(slot.clients))
			for _, c := range slot.clients {
				clients = append(clients, c)
			}
			slot.clients = make(map[string]*connectedClient)
			waiters := slot.waitingLeaders
			slot.waitingLeaders = nil
			slot.mu.Unlock()

			for _, ch := range waiters {
				close(ch)
			}
			if inst != nil {
				_ = inst.Stop(stopTimeoutCtx)
			}
			for _, c := range clients {
				c.close(1001, "daemon shutdown")
			}
			if d.capabilities != nil {
				_ = d.capabilities.CloseWatches(stopTimeoutCtx, slot.taskID)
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

func (d *Daemon) emitStudioEvent(kind contracts.StudioEventKind, payload any) {
	ev := contracts.StudioEvent{
		Type:    kind,
		At:      nowISO(),
		Payload: payload,
	}

	d.sseMu.RLock()
	listeners := make([]chan contracts.StudioEvent, 0, len(d.sseListeners))
	for ch := range d.sseListeners {
		listeners = append(listeners, ch)
	}
	d.sseMu.RUnlock()

	for _, ch := range listeners {
		select {
		case ch <- ev:
		default:
			// Drop if listener is stalled to avoid blocking daemon operations.
		}
	}
}

func (d *Daemon) addSSEListener() chan contracts.StudioEvent {
	ch := make(chan contracts.StudioEvent, 64)
	d.sseMu.Lock()
	d.sseListeners[ch] = struct{}{}
	d.sseMu.Unlock()
	return ch
}

func (d *Daemon) removeSSEListener(ch chan contracts.StudioEvent) {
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

func (d *Daemon) handleEventsStream(w http.ResponseWriter, r *http.Request) {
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

	ch := d.addSSEListener()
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
			raw, err := json.Marshal(ev)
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

	if r.URL.Path == "/__surface/rpc" {
		d.handleWS(w, r, parsedHost)
		return
	}

	if parsedHost.Kind == core.HostRouteStudio {
		d.serveStudio(w, r)
		return
	}

	if parsedHost.Kind == core.HostRouteTask {
		d.serveTaskAsset(w, r, parsedHost.Skill, parsedHost.TaskID)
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
	var taskID, skill string
	if len(parts) > 0 {
		taskID = parts[0]
	}
	if len(parts) > 1 {
		skill = parts[1]
	}

	if !core.IsValidSlug(taskID) || !core.IsValidSlug(skill) {
		http.Error(w, "Invalid taskId or skill name", http.StatusBadRequest)
		return
	}

	target := fmt.Sprintf("http://%s.%s.localhost:%d/", skill, taskID, d.Port())
	http.Redirect(w, r, target, http.StatusFound)
}

func toEmbedSettings(s contracts.StudioSettings) *studioembed.StudioSettings {
	return &studioembed.StudioSettings{
		SchemaVersion:      s.SchemaVersion,
		Mode:               string(s.Mode),
		Theme:              string(s.Theme),
		Hue:                s.Hue,
		Tint:               s.Tint,
		Vivid:              s.Vivid,
		Side:               string(s.Side),
		Motion:             string(s.Motion),
		Scale:              s.Scale,
		Guardrails:         string(s.Guardrails),
		WorkspaceIcon:      s.WorkspaceIcon,
		WorkspaceColor:     s.WorkspaceColor,
		WorkspaceIconColor: s.WorkspaceIconColor,
	}
}

type studioInitialState struct {
	ProjectSlug        string                             `json:"projectSlug,omitempty"`
	Projects           []contracts.ApiProjectSummary      `json:"projects"`
	Skills             []contracts.ApiSkillSummary        `json:"skills"`
	Tasks              []contracts.ApiTaskSummary         `json:"tasks"`
	PendingPermissions []contracts.PendingPermissionAlert `json:"pendingPermissions"`
	Status             *contracts.ApiStatusResponse       `json:"status,omitempty"`
	LayeredSettings    *contracts.LayeredSettingsSnapshot `json:"layeredSettings,omitempty"`
	Promptware         *salience.SkillsView               `json:"promptware,omitempty"`
}

func findProjectBySlug(projects []contracts.ApiProjectSummary, slug string) *contracts.ApiProjectSummary {
	for i := range projects {
		if projects[i].Slug == slug {
			return &projects[i]
		}
	}
	return nil
}

func findProjectByDir(projects []contracts.ApiProjectSummary, dir string) *contracts.ApiProjectSummary {
	if strings.TrimSpace(dir) == "" {
		return nil
	}
	want := absCleanPath(dir)
	for i := range projects {
		if absCleanPath(projects[i].Path) == want {
			return &projects[i]
		}
	}
	return nil
}

func (d *Daemon) resolveStudioInitialProject(ctx context.Context, r *http.Request, projects []contracts.ApiProjectSummary) *contracts.ApiProjectSummary {
	parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	if len(parts) >= 2 && parts[0] == "w" && parts[1] != "" {
		slug, err := url.PathUnescape(parts[1])
		if err != nil {
			slug = parts[1]
		}
		if found := findProjectBySlug(projects, slug); found != nil {
			return found
		}
	}

	if len(parts) >= 2 && parts[0] == "tasks" && parts[1] != "" {
		taskID, err := url.PathUnescape(parts[1])
		if err != nil {
			taskID = parts[1]
		}
		var taskDir string
		if slot := d.getSlot(taskID); slot != nil {
			taskDir = slot.getProjectDir()
		} else if saved, sErr := d.saves.Load(ctx, taskID); sErr == nil && saved != nil {
			taskDir = saved.ProjectDir
		}
		if found := findProjectByDir(projects, taskDir); found != nil {
			return found
		}
	}

	if c, err := r.Cookie("baba_project"); err == nil {
		raw := c.Value
		if unescaped, uErr := url.QueryUnescape(raw); uErr == nil {
			raw = unescaped
		}
		slug := strings.TrimSpace(raw)
		if slug != "" {
			if found := findProjectBySlug(projects, slug); found != nil {
				return found
			}
		}
	}

	if len(projects) > 0 {
		return &projects[0]
	}
	return nil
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
	projectsRes, _ := d.ListProjects(ctx)
	projectsList := projectsRes.Projects
	if projectsList == nil {
		projectsList = []contracts.ApiProjectSummary{}
	}

	activeProj := d.resolveStudioInitialProject(ctx, r, projectsList)
	var activeSlug, activeDir string
	if activeProj != nil {
		activeSlug = activeProj.Slug
		activeDir = activeProj.Path
	}

	settings := contracts.DefaultStudioSettings
	var layeredPtr *contracts.LayeredSettingsSnapshot
	if layered, err := d.GetLayeredSettings(ctx, activeDir); err == nil {
		settings = layered.Effective
		layeredCopy := layered
		layeredPtr = &layeredCopy
	}

	tasksRes, _ := d.ListTasks(ctx, true, false)
	tasksList := tasksRes.Tasks
	if tasksList == nil {
		tasksList = []contracts.ApiTaskSummary{}
	}

	skillScope := "user"
	if activeDir != "" {
		skillScope = "project"
	}
	skillsRes, _ := d.ListSkills(ctx, activeDir, skillScope)
	skillsList := skillsRes.Skills
	if skillsList == nil {
		skillsList = []contracts.ApiSkillSummary{}
	}

	permsRes, _ := d.ListPermissions(ctx, activeDir, ListPermissionsOptions{ProjectSlug: activeSlug})
	pendingPerms := permsRes.Pending
	if pendingPerms == nil {
		pendingPerms = []contracts.PendingPermissionAlert{}
	}

	var statusPtr *contracts.ApiStatusResponse
	if statusRes, statusErr := d.GetStatus(ctx); statusErr == nil {
		statusCopy := statusRes
		statusPtr = &statusCopy
	}

	pwScope := salience.ScopeHome
	if activeDir != "" {
		pwScope = salience.ScopeProject
	}
	pw := salience.ListPromptwareWorkspace(activeDir, d.promptwareExtraHomeDir(), pwScope)

	initial := &studioInitialState{
		ProjectSlug:        activeSlug,
		Projects:           projectsList,
		Skills:             skillsList,
		Tasks:              tasksList,
		PendingPermissions: pendingPerms,
		Status:             statusPtr,
		LayeredSettings:    layeredPtr,
		Promptware:         &pw,
	}

	html := studioembed.RenderStudioHTML(studioembed.RenderOptions{
		Port:       d.Port(),
		Token:      d.token,
		BootID:     d.bootID,
		ProjectDir: d.defaultProjectDir,
		Version:    DaemonVersion,
		Settings:   toEmbedSettings(settings),
		Initial:    initial,
	})
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write([]byte(html))
}

func (d *Daemon) serveTaskAsset(w http.ResponseWriter, r *http.Request, skillName, taskID string) {
	ctx := r.Context()

	isSettingsRoute := r.URL.Query().Get("__view") == "settings" || isSettingsTaskID(taskID)
	originKey := skillName + ":" + taskID

	projectDir := d.defaultProjectDir
	if isSettingsRoute {
		if r.URL.Query().Has("__view") || r.URL.Query().Has("__project") || r.URL.Query().Has("__projectDir") {
			projectDir = d.resolveProjectDirFromParams(ctx, r.URL.Query().Get("__project"), r.URL.Query().Get("__projectDir"))
			d.settingsOriginMu.Lock()
			d.settingsOriginDir[originKey] = projectDir
			d.settingsOriginMu.Unlock()
		} else {
			d.settingsOriginMu.RLock()
			if stored, ok := d.settingsOriginDir[originKey]; ok {
				projectDir = stored
			} else {
				projectDir = ""
			}
			d.settingsOriginMu.RUnlock()
		}
	} else if existing := d.getSlot(taskID); existing != nil {
		if pd := existing.getProjectDir(); pd != "" {
			projectDir = pd
		}
	} else if saved, err := d.saves.Load(ctx, taskID); err == nil && saved != nil && saved.ProjectDir != "" {
		projectDir = saved.ProjectDir
	} else if openRec, ok := d.getOpenTask(taskID); ok && openRec.ProjectDir != "" {
		projectDir = openRec.ProjectDir
	}

	skill, err := d.resolveSkillForRuntime(ctx, projectDir, skillName)
	if err != nil || skill == nil {
		http.Error(w, fmt.Sprintf(`Skill "%s" not found`, skillName), http.StatusNotFound)
		return
	}

	if !isSettingsRoute {
		d.getOrCreateSlot(taskID, skillName, projectDir)
	}

	serveDir, err := filepath.Abs(skill.DistDir)
	if err != nil {
		http.Error(w, "Invalid skill dist directory", http.StatusInternalServerError)
		return
	}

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
		if (rawPath == "/" || rawPath == "") && skill.Mode == contracts.SkillBundleDev {
			http.Error(
				w,
				fmt.Sprintf(`Skill "%s" has not built dist/ yet — build dist/surface.js and dist/index.html with your skill toolchain first.`, skillName),
				http.StatusServiceUnavailable,
			)
			return
		}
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

	if skill.Manifest.CoopCoep != nil && *skill.Manifest.CoopCoep {
		w.Header().Set("Cross-Origin-Opener-Policy", "same-origin")
		w.Header().Set("Cross-Origin-Embedder-Policy", "require-corp")
	}

	if ext == ".html" {
		w.Header().Set("Content-Security-Policy", fmt.Sprintf("frame-ancestors http://localhost:%d http://127.0.0.1:%d", d.Port(), d.Port()))

		rawHTML, readErr := os.ReadFile(fullPath)
		if readErr != nil {
			http.Error(w, fmt.Sprintf("Failed to read asset: %s", r.URL.Path), http.StatusInternalServerError)
			return
		}

		isHeadless := !isSettingsRoute && r.URL.Query().Get("__headless") == "1"
		providedToken := r.URL.Query().Get("__token")
		launchToken := ""
		if isHeadless && providedToken != "" && d.hasLaunchToken(providedToken) {
			launchToken = providedToken
		} else {
			launchToken = d.mintLaunchToken(taskID, skillName, projectDir, isHeadless, isSettingsRoute)
		}

		hostHeader := r.Host
		if hostHeader == "" {
			hostHeader = fmt.Sprintf("%s.%s.localhost:%d", skillName, taskID, d.Port())
		}
		rpcURL := fmt.Sprintf("ws://%s/__surface/rpc?token=%s", hostHeader, url.QueryEscape(launchToken))
		settings, err := d.GetSettings(ctx, projectDir)
		if err != nil {
			settings = contracts.DefaultStudioSettings
		}
		var skillSettingsPtr *contracts.LayeredSkillSettingsSnapshot
		if skillSnap, ssErr := d.GetLayeredSkillSettings(ctx, skillName, projectDir); ssErr == nil {
			skillSnapCopy := skillSnap
			skillSettingsPtr = &skillSnapCopy
		}

		viewMode := "ui"
		if isSettingsRoute {
			viewMode = "settings"
		}
		injected := InjectBootstrapIntoHTML(string(rawHTML), BootstrapConfig{
			Headless:      isHeadless,
			View:          viewMode,
			RPCURL:        rpcURL,
			LaunchToken:   launchToken,
			Skill:         skillName,
			TaskID:        taskID,
			Settings:      &settings,
			SkillSettings: skillSettingsPtr,
		})

		w.Header().Set("X-Surface-Launch-Token", launchToken)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(injected))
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

// --- Tokens & Helpers ---

func (d *Daemon) mintLaunchToken(taskID, skill, projectDir string, isHeadless, settingsView bool) string {
	token := randomHex(16)
	d.tokensMu.Lock()
	d.launchTokens[token] = launchTokenRecord{
		Token:        token,
		TaskID:       taskID,
		Skill:        skill,
		ProjectDir:   projectDir,
		Headless:     isHeadless,
		SettingsView: settingsView,
		CreatedAt:    time.Now(),
	}
	d.tokensMu.Unlock()
	return token
}

func (d *Daemon) getLaunchToken(token string) (launchTokenRecord, bool) {
	d.tokensMu.RLock()
	rec, ok := d.launchTokens[token]
	d.tokensMu.RUnlock()
	return rec, ok
}

func (d *Daemon) hasLaunchToken(token string) bool {
	_, ok := d.getLaunchToken(token)
	return ok
}

func (d *Daemon) nextRPCID(prefix string) string {
	return fmt.Sprintf("%s-%d", prefix, d.rpcSeq.Add(1))
}

func (d *Daemon) getSlot(taskID string) *taskRuntimeSlot {
	d.slotsMu.RLock()
	slot := d.slots[taskID]
	d.slotsMu.RUnlock()
	return slot
}

func (d *Daemon) getOrCreateSlot(taskID, skill, projectDir string) *taskRuntimeSlot {
	d.slotsMu.Lock()
	if existing, ok := d.slots[taskID]; ok {
		d.slotsMu.Unlock()
		if projectDir != "" {
			existing.setProjectDir(projectDir)
		}
		d.tasks.Register(taskID, skill, existing.getProjectDir(), 0)
		return existing
	}

	d.tasks.Register(taskID, skill, projectDir, 0)
	slot := newTaskRuntimeSlot(taskID, skill, projectDir)
	d.slots[taskID] = slot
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
