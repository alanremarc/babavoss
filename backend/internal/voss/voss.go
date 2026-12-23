// Package voss is the program that keeps babas alive on one machine. This file holds the voss itself: what it knows, how it starts, and how it stops.
package voss

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"maps"
	"net"
	"net/http"
	"os"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// vossVersion is the version the voss tells of itself.
const vossVersion = "0.95.0"

// Voss runs babas. It serves Baba Studio, the pages of its babas (*.localhost), their screens, and /__api/*.
type Voss struct {
	dataDir        string
	defaultHomeDir string
	requestedPort  int
	mode           contracts.VossRunMode
	token          string // protects /__api/*
	bootID         string

	files         contracts.Files
	machine       contracts.Machine
	inspectGit    contracts.InspectCheckout
	checkouts     contracts.ListCheckouts
	history       contracts.FirmwareHistory
	vms           contracts.VMRunner
	hostCalls     contracts.HostCalls
	saves         contracts.BabaStore
	homes         contracts.HomeStore
	settings      contracts.SettingsStore
	auditSettings contracts.AuditSettingsStore
	audit         contracts.AuditLog
	journal       contracts.JournalStore
	self          contracts.VossStore
	skills        contracts.SkillRegistry
	given         contracts.GivenStore
	promptware    promptware
	watchSkills   contracts.WatchSkills // nil when nothing is watched
	newService    contracts.NewServiceManager
	restart       func()
	exit          func(code int)

	babas    *core.BabaRegistry
	cursors  *core.RouteCursorStore
	friction *core.FrictionStreaks
	held     heldCalls
	pages    servedPages
	open     openBabas
	studio   studioListeners

	liveMu sync.RWMutex
	live   map[string]*liveBaba

	birthMu          sync.Mutex
	bearing          atomic.Bool // one bearUnborn at a time
	withoutBirthRule sync.Map    // by skill, the version of its last program known to have no birth rule
	stillborn        sync.Map    // ids of babas that could not be given a birth

	settingsPagesMu sync.Mutex
	settingsPages   map[*screen]bool

	runMu     sync.RWMutex
	server    *http.Server
	ln        net.Listener
	watcher   contracts.SkillWatcher
	boundPort int
	startedAt time.Time
	stopped   bool

	cpu     cpuMeter
	service serviceCache

	logMu     sync.Mutex
	logWriter io.Writer

	stopOnce sync.Once
	closing  chan struct{} // closed when the voss begins to stop
	done     chan struct{} // closed when it has stopped
	// endsItself is set when the voss stops in order to start again or to hand over to the service:
	// then the code that stopped it ends the process, and RunForeground must not return before.
	endsItself atomic.Bool
	serveErr   chan error
	seq        atomic.Uint64

	askTimeout time.Duration // how long a VM may take to answer
	pageWait   time.Duration // how long a page the voss asked to load again may take to come back
	restAfter  time.Duration // how long a baba stays awake on no screen with nothing asked of it
	// how long a baba counts as shown after its last screen left, so a browser reload does not read as closing and opening it
	screenGrace time.Duration
}

func (v *Voss) port() int {
	v.runMu.RLock()
	defer v.runMu.RUnlock()
	if v.boundPort > 0 {
		return v.boundPort
	}
	return v.requestedPort
}

func (v *Voss) isStopped() bool {
	v.runMu.RLock()
	defer v.runMu.RUnlock()
	return v.stopped
}

// Start listens on 127.0.0.1, takes up what an earlier voss left, and writes where it runs.
func (v *Voss) Start(ctx context.Context) (contracts.VossInfo, error) {
	addr := fmt.Sprintf("127.0.0.1:%d", v.requestedPort)
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return contracts.VossInfo{}, fmt.Errorf("listen %s: %w", addr, err)
	}
	tcpAddr, ok := ln.Addr().(*net.TCPAddr)
	if !ok {
		_ = ln.Close()
		return contracts.VossInfo{}, errors.New("unexpected non-TCP listener address")
	}

	startedAt := time.Now().UTC()
	srv := &http.Server{Handler: v.handler(), ReadHeaderTimeout: 10 * time.Second}

	v.runMu.Lock()
	v.ln = ln
	v.server = srv
	v.boundPort = tcpAddr.Port
	v.startedAt = startedAt
	if v.watchSkills != nil {
		if watcher, err := v.watchSkills(v.codeChanged, v.promptwareChanged); err == nil {
			v.watcher = watcher
		}
	}
	v.runMu.Unlock()

	// Requests wait in the listener until what an earlier voss left is cleared.
	v.tidyAll(ctx)

	go func() {
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			v.serveErr <- err
		}
	}()
	go v.bearUnborn()
	go v.rest()

	info := contracts.VossInfo{
		PID:       os.Getpid(),
		Port:      tcpAddr.Port,
		Version:   vossVersion,
		Token:     v.token,
		StartedAt: startedAt.Format(contracts.TimeLayout),
		DataDir:   v.dataDir,
	}
	if err := v.self.SetRunning(info); err != nil {
		_ = v.Stop(context.Background())
		return contracts.VossInfo{}, fmt.Errorf("write voss info: %w", err)
	}
	if v.mode == contracts.VossRunModeTemporary && v.defaultHomeDir != "" {
		v.touchHomeIfDir(ctx, v.defaultHomeDir)
	}
	return info, nil
}

// Stop puts every baba to sleep, ends every connection, and removes the note of where the voss runs.
func (v *Voss) Stop(ctx context.Context) error {
	var stopErr error
	v.stopOnce.Do(func() {
		defer close(v.done)
		close(v.closing)

		v.runMu.Lock()
		v.stopped = true
		srv, watcher := v.server, v.watcher
		v.server, v.ln, v.watcher = nil, nil, nil
		v.runMu.Unlock()
		if watcher != nil {
			_ = watcher.Close()
		}

		// Take every baba, so no request finds one any more.
		v.liveMu.Lock()
		babas := slices.Collect(maps.Values(v.live))
		v.live = make(map[string]*liveBaba)
		v.liveMu.Unlock()

		babasCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		for _, baba := range babas {
			v.stopBaba(babasCtx, baba)
		}

		if srv != nil {
			serverCtx, cancel := context.WithTimeout(ctx, 500*time.Millisecond)
			if err := srv.Shutdown(serverCtx); err != nil {
				_ = srv.Close()
			}
			cancel()
		}
		stopErr = v.self.ClearRunning()
	})
	return stopErr
}

// nextID names a request of a VM ("rpc") or a held host call ("call").
func (v *Voss) nextID(prefix string) string {
	return fmt.Sprintf("%s-%d", prefix, v.seq.Add(1))
}

// abs makes a path absolute and clean. No path stays none.
func (v *Voss) abs(path string) string {
	if path == "" {
		return ""
	}
	return v.files.Abs(path)
}

func (v *Voss) logf(format string, args ...any) {
	v.logMu.Lock()
	defer v.logMu.Unlock()
	_, _ = fmt.Fprintf(v.logWriter, "[voss] %s %s\n", time.Now().UTC().Format(time.RFC3339), fmt.Sprintf(format, args...))
}

func nowISO() string { return iso(time.Now()) }

func iso(at time.Time) string { return at.UTC().Format(contracts.TimeLayout) }

// newSeed chooses the chance of one run.
func newSeed() string { return randomHex(16) }

func randomHex(numBytes int) string {
	buf := make([]byte, numBytes)
	_, _ = rand.Read(buf) // never fails
	return hex.EncodeToString(buf)
}
