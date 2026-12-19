// Integration and unit tests for QjsRuntime, LightpandaRuntime, CompositeRuntime, and bundle preparation.
package headless

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// mockRPCServer is an in-process httptest WebSocket server speaking the exact /__surface/rpc protocol.
type mockRPCServer struct {
	t      *testing.T
	server *httptest.Server

	mu             sync.Mutex
	conn           *websocket.Conn
	helloReceived  chan contracts.RpcClientToDaemon
	readyReceived  chan struct{}
	readyOnce      sync.Once
	pendingReplies map[string]chan rpcReplyFrame
	syscallHandler func(method contracts.CapabilityName, params json.RawMessage) (any, *contracts.SurfaceErrorShape)
	onHello        func(conn *websocket.Conn)
	seq            int
	disconnected   chan struct{}
	disconnectOnce sync.Once
	readDone       chan struct{}
	writeMu        sync.Mutex
}

type rpcReplyFrame struct {
	OK     bool
	Result json.RawMessage
	Error  *contracts.SurfaceErrorShape
}

func newMockRPCServer(t *testing.T) *mockRPCServer {
	t.Helper()
	m := &mockRPCServer{
		t:              t,
		helloReceived:  make(chan contracts.RpcClientToDaemon, 1),
		readyReceived:  make(chan struct{}),
		pendingReplies: make(map[string]chan rpcReplyFrame),
		disconnected:   make(chan struct{}),
		readDone:       make(chan struct{}),
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/__surface/rpc", m.handleWS)
	m.server = httptest.NewServer(mux)
	t.Cleanup(func() {
		m.server.Close()
	})
	return m
}

func (m *mockRPCServer) wsURL() string {
	return "ws" + strings.TrimPrefix(m.server.URL, "http") + "/__surface/rpc"
}

func (m *mockRPCServer) handleWS(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	conn.SetReadLimit(defaultQjsWSReadLimit)

	m.mu.Lock()
	m.conn = conn
	m.mu.Unlock()

	defer func() {
		_ = conn.Close(websocket.StatusNormalClosure, "server close")
		m.disconnectOnce.Do(func() { close(m.disconnected) })
		close(m.readDone)
	}()

	ctx := r.Context()
	for {
		_, data, err := conn.Read(ctx)
		if err != nil {
			return
		}
		var frame struct {
			Type   string                       `json:"type"`
			Role   contracts.ClientRole         `json:"role"`
			ID     string                       `json:"id"`
			OK     bool                         `json:"ok"`
			Result json.RawMessage              `json:"result"`
			Error  *contracts.SurfaceErrorShape `json:"error"`
			Method contracts.CapabilityName     `json:"method"`
			Params json.RawMessage              `json:"params"`
		}
		if err := json.Unmarshal(data, &frame); err != nil {
			continue
		}

		switch frame.Type {
		case "hello":
			select {
			case m.helloReceived <- contracts.RpcClientToDaemon{Type: frame.Type, Role: frame.Role}:
			default:
			}
			m.mu.Lock()
			cb := m.onHello
			m.mu.Unlock()
			if cb != nil {
				cb(conn)
			}
		case "ready":
			m.readyOnce.Do(func() { close(m.readyReceived) })
		case "reply":
			m.mu.Lock()
			ch, ok := m.pendingReplies[frame.ID]
			if ok {
				delete(m.pendingReplies, frame.ID)
			}
			m.mu.Unlock()
			if ok {
				ch <- rpcReplyFrame{OK: frame.OK, Result: frame.Result, Error: frame.Error}
			}
		case "syscall":
			m.mu.Lock()
			handler := m.syscallHandler
			m.mu.Unlock()

			var reply contracts.RpcDaemonToClient
			if handler == nil {
				reply = contracts.RpcDaemonToClient{
					Type: "syscall_result",
					ID:   frame.ID,
					OK:   false,
					Error: &contracts.SurfaceErrorShape{
						Code:    contracts.E_CAPABILITY_DENIED,
						Message: "no syscall handler configured",
					},
				}
			} else {
				res, errShape := handler(frame.Method, frame.Params)
				if errShape != nil {
					reply = contracts.RpcDaemonToClient{
						Type:  "syscall_result",
						ID:    frame.ID,
						OK:    false,
						Error: errShape,
					}
				} else {
					reply = contracts.RpcDaemonToClient{
						Type:   "syscall_result",
						ID:     frame.ID,
						OK:     true,
						Result: res,
					}
				}
			}
			_ = m.sendFrame(ctx, reply)
		}
	}
}

func (m *mockRPCServer) sendFrame(ctx context.Context, msg contracts.RpcDaemonToClient) error {
	m.mu.Lock()
	conn := m.conn
	m.mu.Unlock()
	if conn == nil {
		return errors.New("no connected client")
	}
	raw, err := json.Marshal(msg)
	if err != nil {
		return err
	}
	m.writeMu.Lock()
	defer m.writeMu.Unlock()
	return conn.Write(ctx, websocket.MessageText, raw)
}

func (m *mockRPCServer) waitReady(t *testing.T) {
	t.Helper()
	select {
	case hello := <-m.helloReceived:
		if hello.Role != contracts.ClientRoleHeadless {
			t.Fatalf("expected hello role %q, got %q", contracts.ClientRoleHeadless, hello.Role)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for hello frame")
	}
	select {
	case <-m.readyReceived:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for ready frame")
	}
}

func (m *mockRPCServer) callVM(t *testing.T, msg contracts.RpcDaemonToClient) rpcReplyFrame {
	t.Helper()
	m.mu.Lock()
	m.seq++
	id := fmt.Sprintf("req-%d", m.seq)
	ch := make(chan rpcReplyFrame, 1)
	m.pendingReplies[id] = ch
	m.mu.Unlock()

	msg.ID = id
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := m.sendFrame(ctx, msg); err != nil {
		t.Fatalf("send %s frame: %v", msg.Type, err)
	}
	select {
	case reply := <-ch:
		return reply
	case <-ctx.Done():
		t.Fatalf("timed out waiting for reply to %s (%s)", msg.Type, id)
		return rpcReplyFrame{}
	}
}

func (m *mockRPCServer) vmView(t *testing.T, route string) contracts.ViewSnapshot {
	t.Helper()
	reply := m.callVM(t, contracts.RpcDaemonToClient{Type: "vm_view", Route: route})
	if !reply.OK {
		t.Fatalf("vm_view(%q) failed: %+v", route, reply.Error)
	}
	var snap contracts.ViewSnapshot
	if err := json.Unmarshal(reply.Result, &snap); err != nil {
		t.Fatalf("unmarshal ViewSnapshot: %v (raw=%s)", err, string(reply.Result))
	}
	return snap
}

func (m *mockRPCServer) vmAct(t *testing.T, handle string, payload any) contracts.ActResult {
	t.Helper()
	reply := m.callVM(t, contracts.RpcDaemonToClient{Type: "vm_act", Handle: handle, Payload: payload})
	if !reply.OK {
		t.Fatalf("vm_act(%q) failed: %+v", handle, reply.Error)
	}
	var res contracts.ActResult
	if err := json.Unmarshal(reply.Result, &res); err != nil {
		t.Fatalf("unmarshal ActResult: %v (raw=%s)", err, string(reply.Result))
	}
	return res
}

func (m *mockRPCServer) vmDump(t *testing.T) any {
	t.Helper()
	reply := m.callVM(t, contracts.RpcDaemonToClient{Type: "vm_dump"})
	if !reply.OK {
		t.Fatalf("vm_dump failed: %+v", reply.Error)
	}
	var out any
	if err := json.Unmarshal(reply.Result, &out); err != nil {
		t.Fatalf("unmarshal dump: %v (raw=%s)", err, string(reply.Result))
	}
	return out
}

func (m *mockRPCServer) vmLoad(t *testing.T, snapshot any) {
	t.Helper()
	reply := m.callVM(t, contracts.RpcDaemonToClient{Type: "vm_load", Snapshot: snapshot})
	if !reply.OK {
		t.Fatalf("vm_load failed: %+v", reply.Error)
	}
}

func TestQjsRuntime_AllFourRealSkillsRoundTrip(t *testing.T) {
	rt := NewQjsRuntime()
	if rt.Name() != "qjs" {
		t.Fatalf("expected Name() == qjs, got %q", rt.Name())
	}
	if !rt.IsAvailable(context.Background()) {
		t.Fatal("expected QjsRuntime.IsAvailable() == true")
	}

	type skillCase struct {
		name      string
		distDir   string
		actHandle string
		actArgs   map[string]any
		verifyAct func(t *testing.T, res contracts.ActResult, view contracts.ViewSnapshot)
	}

	cases := []skillCase{
		{
			name:      "explorer",
			distDir:   filepath.Join("..", "..", "..", "..", "skills", "explorer", "dist"),
			actHandle: "explore",
			actArgs:   map[string]any{"question": "Where is headless runtime implemented?"},
			verifyAct: func(t *testing.T, res contracts.ActResult, view contracts.ViewSnapshot) {
				if !res.OK {
					t.Fatalf("explorer act failed: %+v", res)
				}
				if !strings.Contains(res.Summary, "#1") {
					t.Fatalf("unexpected explorer summary: %q", res.Summary)
				}
				if view.Route == "" || len(view.Handles) == 0 {
					t.Fatalf("unexpected explorer view: %+v", view)
				}
			},
		},
		{
			name:      "imagine",
			distDir:   filepath.Join("..", "..", "..", "..", "skills", "imagine", "dist"),
			actHandle: "create_board",
			actArgs: map[string]any{
				"source":   "local",
				"name":     "qjs-arch",
				"title":    "QuickJS Architecture",
				"subtitle": "Headless runtime flow",
			},
			verifyAct: func(t *testing.T, res contracts.ActResult, view contracts.ViewSnapshot) {
				if !res.OK {
					t.Fatalf("imagine act failed: %+v", res)
				}
				if !strings.Contains(res.Summary, "local/qjs-arch") {
					t.Fatalf("unexpected imagine summary: %q", res.Summary)
				}
				if view.Title == "" || len(view.Handles) == 0 {
					t.Fatalf("unexpected imagine view: %+v", view)
				}
			},
		},
		{
			name:      "review",
			distDir:   filepath.Join("..", "..", "..", "..", "skills", "review", "dist"),
			actHandle: "open_review",
			actArgs: map[string]any{
				"title":        "Wave 2C headless runtime",
				"base":         "main",
				"head":         "feat/go-host",
				"perspectives": "security,cleanliness",
			},
			verifyAct: func(t *testing.T, res contracts.ActResult, view contracts.ViewSnapshot) {
				if !res.OK {
					t.Fatalf("review act failed: %+v", res)
				}
				if !strings.Contains(res.Summary, "review #1") {
					t.Fatalf("unexpected review summary: %q", res.Summary)
				}
				if view.Title == "" || len(view.Handles) == 0 {
					t.Fatalf("unexpected review view: %+v", view)
				}
			},
		},
		{
			name:      "verification",
			distDir:   filepath.Join("..", "..", "..", "..", "skills", "verification", "dist"),
			actHandle: "add_case",
			actArgs: map[string]any{
				"path": ".local/verification/qjs-smoke.md",
				"markdown": "---\nid: qjs-smoke\n---\n\n" +
					"# QJS Smoke Check\n\n" +
					"## Steps\n\n" +
					"1. Boot skill bundle inside QuickJS. **Expect:** window.__surface is registered.\n" +
					"2. Round-trip dump and load snapshot. **Expect:** view matches identically.\n",
			},
			verifyAct: func(t *testing.T, res contracts.ActResult, view contracts.ViewSnapshot) {
				if !res.OK {
					t.Fatalf("verification act failed: %+v", res)
				}
				if !strings.Contains(res.Summary, "added case") {
					t.Fatalf("unexpected verification summary: %q", res.Summary)
				}
				if view.Title == "" || len(view.Handles) == 0 {
					t.Fatalf("unexpected verification view: %+v", view)
				}
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			// Phase 1: launch first instance from real dist/surface.js, view, act, view, dump.
			srv1 := newMockRPCServer(t)
			spec1 := contracts.HeadlessLaunchSpec{
				TaskID:      "task-" + tc.name + "-1",
				RPCURL:      srv1.wsURL(),
				LaunchToken: "tok-1",
				Skill: contracts.DiscoveredSkill{
					Name:    tc.name,
					DistDir: tc.distDir,
					Mode:    contracts.SkillBundlePacked,
				},
			}

			inst1, err := rt.Launch(context.Background(), spec1)
			if err != nil {
				t.Fatalf("launch %s #1: %v", tc.name, err)
			}
			srv1.waitReady(t)

			initialView := srv1.vmView(t, "/")
			if initialView.Title == "" {
				t.Fatalf("%s initial view missing title: %+v", tc.name, initialView)
			}

			actRes := srv1.vmAct(t, tc.actHandle, tc.actArgs)
			afterActView := srv1.vmView(t, "/")
			tc.verifyAct(t, actRes, afterActView)

			dumped := srv1.vmDump(t)
			if dumped == nil {
				t.Fatalf("%s dump returned nil", tc.name)
			}

			stopCtx, stopCancel := context.WithTimeout(context.Background(), 5*time.Second)
			if err := inst1.Stop(stopCtx); err != nil {
				stopCancel()
				t.Fatalf("stop %s #1: %v", tc.name, err)
			}
			stopCancel()

			// Phase 2: launch a fresh QjsRuntime instance and hydrate via lease_assigned(hasSnapshot=true).
			srv2 := newMockRPCServer(t)
			srv2.onHello = func(conn *websocket.Conn) {
				_ = srv2.sendFrame(context.Background(), contracts.RpcDaemonToClient{
					Type:        "lease_assigned",
					Role:        contracts.LeaseRoleLeader,
					ClientID:    "client-2",
					Gen:         2,
					HasSnapshot: true,
					Snapshot:    dumped,
				})
			}

			spec2 := contracts.HeadlessLaunchSpec{
				TaskID:      "task-" + tc.name + "-2",
				RPCURL:      srv2.wsURL(),
				LaunchToken: "tok-2",
				Skill: contracts.DiscoveredSkill{
					Name:    tc.name,
					DistDir: tc.distDir,
					Mode:    contracts.SkillBundlePacked,
				},
			}

			inst2, err := rt.Launch(context.Background(), spec2)
			if err != nil {
				t.Fatalf("launch %s #2: %v", tc.name, err)
			}
			defer func() {
				c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				defer cancel()
				_ = inst2.Stop(c)
			}()
			srv2.waitReady(t)

			hydratedView := srv2.vmView(t, "/")
			if !reflect.DeepEqual(afterActView, hydratedView) {
				gotJSON, _ := json.MarshalIndent(hydratedView, "", "  ")
				wantJSON, _ := json.MarshalIndent(afterActView, "", "  ")
				t.Fatalf("%s hydrated view after lease_assigned differs:\ngot:\n%s\nwant:\n%s", tc.name, gotJSON, wantJSON)
			}

			// Also verify explicit vm_load round-trip produces the identical view.
			srv2.vmLoad(t, dumped)
			reloadedView := srv2.vmView(t, "/")
			if !reflect.DeepEqual(afterActView, reloadedView) {
				t.Fatalf("%s view after explicit vm_load differs from pre-dump view", tc.name)
			}
		})
	}
}

func TestQjsRuntime_SandboxIsolationAndBrowserGlobals(t *testing.T) {
	srv := newMockRPCServer(t)
	rt := NewQjsRuntime()

	bundle := `
		const probe = {
			typeofBun: typeof Bun,
			typeofProcess: typeof process,
			typeofRequire: typeof require,
			typeofStd: typeof std,
			typeofOs: typeof os,
			typeofBjson: typeof bjson,
			typeofFetch: typeof fetch,
			typeofWebSocket: typeof WebSocket,
			headless: window.__SURFACE_HEADLESS,
			skill: window.__SURFACE_SKILL,
			taskId: window.__SURFACE_TASK_ID,
			launchToken: window.__SURFACE_LAUNCH_TOKEN,
			rpcUrlSet: typeof window.__SURFACE_RPC_URL === "string" && window.__SURFACE_RPC_URL.length > 0,
			windowIsGlobal: window === globalThis && self === globalThis,
			uuid1: crypto.randomUUID(),
			uuid2: crypto.randomUUID(),
			clonedNested: structuredClone({ a: [1, 2], nested: { ok: true } }),
			b64RoundTrip: atob(btoa("hello qjs")),
			bridgeLeaked: typeof globalThis.__qjsEmitSyscall !== "undefined" || typeof globalThis.__qjsSendReply !== "undefined",
		};
		console.log("isolated log should not break anything", probe.skill);

		window.__surface = {
			view(route) {
				return { route, title: "Probe", facts: probe, handles: [] };
			},
			async act(handle) {
				if (handle === "wait_timer") {
					const fired = await new Promise((resolve) => setTimeout(() => resolve("tick"), 15));
					return { ok: true, summary: fired };
				}
				return { ok: false, status: 422, reason: "unknown" };
			},
			dump() { return probe; },
			load() {},
		};
	`

	inst, err := rt.Launch(context.Background(), contracts.HeadlessLaunchSpec{
		TaskID:          "pg-iso-1",
		RPCURL:          srv.wsURL(),
		LaunchToken:     "secret-tok",
		EntryBundleCode: bundle,
		Skill:           contracts.DiscoveredSkill{Name: "iso-probe"},
	})
	if err != nil {
		t.Fatalf("launch isolation probe: %v", err)
	}
	defer func() {
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = inst.Stop(c)
	}()

	srv.waitReady(t)
	view := srv.vmView(t, "/")

	assertFact := func(key string, want any) {
		t.Helper()
		got, ok := view.Facts[key]
		if !ok {
			t.Fatalf("missing fact %q", key)
		}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("fact %q: got %#v, want %#v", key, got, want)
		}
	}

	assertFact("typeofBun", "undefined")
	assertFact("typeofProcess", "undefined")
	assertFact("typeofRequire", "undefined")
	assertFact("typeofStd", "undefined")
	assertFact("typeofOs", "undefined")
	assertFact("typeofBjson", "undefined")
	assertFact("typeofFetch", "undefined")
	assertFact("typeofWebSocket", "undefined")
	assertFact("headless", true)
	assertFact("skill", "iso-probe")
	assertFact("taskId", "pg-iso-1")
	assertFact("launchToken", "secret-tok")
	assertFact("rpcUrlSet", true)
	assertFact("windowIsGlobal", true)
	assertFact("b64RoundTrip", "hello qjs")
	assertFact("bridgeLeaked", false)

	uuid1, _ := view.Facts["uuid1"].(string)
	uuid2, _ := view.Facts["uuid2"].(string)
	if len(uuid1) != 36 || len(uuid2) != 36 || uuid1 == uuid2 {
		t.Fatalf("expected distinct v4 UUIDs, got %q and %q", uuid1, uuid2)
	}

	timerRes := srv.vmAct(t, "wait_timer", nil)
	if !timerRes.OK || timerRes.Summary != "tick" {
		t.Fatalf("expected timer act to resolve 'tick', got %+v", timerRes)
	}
}

func TestQjsRuntime_AsyncSyscallsAndErrorShapePropagation(t *testing.T) {
	srv := newMockRPCServer(t)

	srv.syscallHandler = func(method contracts.CapabilityName, params json.RawMessage) (any, *contracts.SurfaceErrorShape) {
		switch method {
		case contracts.CapFsRead:
			var p contracts.FsReadParams
			_ = json.Unmarshal(params, &p)
			if p.Path == "secret.env" {
				return nil, &contracts.SurfaceErrorShape{
					Code:    contracts.E_CAPABILITY_DENIED,
					Message: "path secret.env is denied by policy",
					Details: map[string]any{"path": p.Path},
				}
			}
			content := "hello from " + p.Path
			return contracts.FsReadResult{Path: p.Path, Content: &content}, nil
		case contracts.CapExec:
			return contracts.ExecResult{ExitCode: 0, Stdout: "abc1234\n"}, nil
		case contracts.CapFsWatch:
			return map[string]any{"watchId": "watch-42"}, nil
		default:
			return nil, &contracts.SurfaceErrorShape{
				Code:    contracts.E_CAPABILITY_DENIED,
				Message: "unsupported capability " + string(method),
			}
		}
	}

	bundle := `
		let lastWatchEvent = null;
		window.__surface = {
			view(route) {
				return { route, title: "SyscallTest", facts: { lastWatchEvent }, handles: [] };
			},
			async act(handle, payload) {
				if (handle === "read_multi") {
					const [a, b] = await Promise.all([
						window.__surfaceHost.fs.read({ path: "a.txt" }),
						window.__surfaceHost.fs.read({ path: "b.txt" }),
					]);
					const git = await window.__surfaceHost.exec({ command: "git", args: ["rev-parse", "HEAD"] });
					return { ok: true, summary: a.content + "|" + b.content + "|" + git.stdout.trim() };
				}
				if (handle === "read_denied_caught") {
					try {
						await window.__surfaceHost.fs.read({ path: "secret.env" });
						return { ok: true, summary: "unexpectedly allowed" };
					} catch (err) {
						return {
							ok: false,
							status: 422,
							reason: err.shape.code + ":" + err.shape.message + ":" + err.shape.details.path,
						};
					}
				}
				if (handle === "read_denied_uncaught") {
					await window.__surfaceHost.fs.read({ path: "secret.env" });
					return { ok: true };
				}
				if (handle === "start_watch") {
					const handleObj = await window.__surfaceHost.fs.watch({ path: "." }, (ev) => {
						lastWatchEvent = ev;
					});
					return { ok: true, summary: handleObj.watchId };
				}
				return { ok: false, status: 422, reason: "unknown" };
			},
			dump() { return { lastWatchEvent }; },
			load() {},
		};
	`

	rt := NewQjsRuntime()
	inst, err := rt.Launch(context.Background(), contracts.HeadlessLaunchSpec{
		TaskID:          "pg-sys-1",
		RPCURL:          srv.wsURL(),
		LaunchToken:     "tok-sys",
		EntryBundleCode: bundle,
		Skill:           contracts.DiscoveredSkill{Name: "syscall-test"},
	})
	if err != nil {
		t.Fatalf("launch syscall test: %v", err)
	}
	defer func() {
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = inst.Stop(c)
	}()

	srv.waitReady(t)

	// 1. Concurrent + sequential async syscalls resolve cleanly.
	multiRes := srv.vmAct(t, "read_multi", nil)
	wantSummary := "hello from a.txt|hello from b.txt|abc1234"
	if !multiRes.OK || multiRes.Summary != wantSummary {
		t.Fatalf("read_multi: got %+v, want summary %q", multiRes, wantSummary)
	}

	// 2. Denied syscall rejects JS Promise with err.shape preserved.
	caughtRes := srv.vmAct(t, "read_denied_caught", nil)
	wantReason := "E_CAPABILITY_DENIED:path secret.env is denied by policy:secret.env"
	if caughtRes.OK || caughtRes.Reason != wantReason {
		t.Fatalf("read_denied_caught: got %+v, want reason %q", caughtRes, wantReason)
	}

	// 3. Uncaught denied syscall propagates exact SurfaceErrorShape in RPC reply.
	uncaughtReply := srv.callVM(t, contracts.RpcDaemonToClient{
		Type:   "vm_act",
		Handle: "read_denied_uncaught",
	})
	if uncaughtReply.OK || uncaughtReply.Error == nil {
		t.Fatalf("expected error reply for uncaught denied syscall, got %+v", uncaughtReply)
	}
	if uncaughtReply.Error.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("expected error code %q, got %q", contracts.E_CAPABILITY_DENIED, uncaughtReply.Error.Code)
	}
	if !strings.Contains(uncaughtReply.Error.Message, "secret.env") {
		t.Fatalf("unexpected error message: %q", uncaughtReply.Error.Message)
	}

	// 4. fs.watch registers callback and receives daemon fs_watch_event push.
	watchRes := srv.vmAct(t, "start_watch", nil)
	if !watchRes.OK || watchRes.Summary != "watch-42" {
		t.Fatalf("start_watch failed: %+v", watchRes)
	}
	if err := srv.sendFrame(context.Background(), contracts.RpcDaemonToClient{
		Type: "fs_watch_event",
		Event: &contracts.FsWatchEvent{
			WatchID:   "watch-42",
			Path:      "notes.md",
			EventType: "change",
		},
	}); err != nil {
		t.Fatalf("send fs_watch_event: %v", err)
	}
	view := srv.vmView(t, "/")
	evMap, ok := view.Facts["lastWatchEvent"].(map[string]any)
	if !ok || evMap["path"] != "notes.md" || evMap["eventType"] != "change" {
		t.Fatalf("expected fs_watch_event delivered to skill, got %#v", view.Facts["lastWatchEvent"])
	}
}

func TestQjsRuntime_RealReviewSkillMultiSyscallSyncGit(t *testing.T) {
	srv := newMockRPCServer(t)
	srv.syscallHandler = func(method contracts.CapabilityName, params json.RawMessage) (any, *contracts.SurfaceErrorShape) {
		if method != contracts.CapExec {
			return nil, &contracts.SurfaceErrorShape{Code: contracts.E_CAPABILITY_DENIED, Message: "only exec allowed"}
		}
		var p contracts.ExecParams
		_ = json.Unmarshal(params, &p)
		key := p.Command + " " + strings.Join(p.Args, " ")
		switch {
		case strings.Contains(key, "rev-parse --short"):
			return contracts.ExecResult{ExitCode: 0, Stdout: "deadbee\n"}, nil
		case strings.Contains(key, "rev-parse --abbrev-ref"):
			return contracts.ExecResult{ExitCode: 0, Stdout: "feat/go-host\n"}, nil
		case strings.Contains(key, "status --porcelain"):
			return contracts.ExecResult{ExitCode: 0, Stdout: ""}, nil
		default:
			return contracts.ExecResult{ExitCode: 0, Stdout: "internal/headless/qjs_runtime.go\n"}, nil
		}
	}

	rt := NewQjsRuntime()
	inst, err := rt.Launch(context.Background(), contracts.HeadlessLaunchSpec{
		TaskID:      "pg-review-git",
		RPCURL:      srv.wsURL(),
		LaunchToken: "tok-git",
		Skill: contracts.DiscoveredSkill{
			Name:    "review",
			DistDir: filepath.Join("..", "..", "..", "..", "skills", "review", "dist"),
			Mode:    contracts.SkillBundlePacked,
		},
	})
	if err != nil {
		t.Fatalf("launch review: %v", err)
	}
	defer func() {
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = inst.Stop(c)
	}()

	srv.waitReady(t)
	res := srv.vmAct(t, "sync_git", map[string]any{"base": "main"})
	if !res.OK {
		t.Fatalf("review sync_git failed: %+v", res)
	}
	view := srv.vmView(t, "/")
	if tree, _ := view.Facts["tree"].(string); !strings.HasPrefix(tree, "deadbee on feat/go-host") {
		t.Fatalf("unexpected tree fact after multi-syscall sync_git: %#v", view.Facts)
	}
}

func TestQjsRuntime_StopCleanTeardownAndConcurrency(t *testing.T) {
	rt := NewQjsRuntime()
	const workers = 3
	var wg sync.WaitGroup
	errCh := make(chan error, workers)

	for i := range workers {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			srv := newMockRPCServer(t)
			inst, err := rt.Launch(context.Background(), contracts.HeadlessLaunchSpec{
				TaskID:      fmt.Sprintf("pg-race-%d", idx),
				RPCURL:      srv.wsURL(),
				LaunchToken: fmt.Sprintf("tok-%d", idx),
				EntryBundleCode: `
					let count = 0;
					window.__surface = {
						view(route) { return { route, title: "Counter", facts: { count }, handles: [] }; },
						act(h) { count += 1; return { ok: true, summary: String(count) }; },
						dump() { return { count }; },
						load(s) { count = s.count || 0; },
					};
				`,
				Skill: contracts.DiscoveredSkill{Name: fmt.Sprintf("counter-%d", idx)},
			})
			if err != nil {
				errCh <- err
				return
			}

			srv.waitReady(t)
			for range 5 {
				res := srv.vmAct(t, "inc", nil)
				if !res.OK {
					errCh <- fmt.Errorf("inc failed: %+v", res)
					return
				}
			}

			// Stop must be clean and idempotent.
			stopCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			if err := inst.Stop(stopCtx); err != nil {
				errCh <- fmt.Errorf("first stop: %w", err)
				return
			}
			if err := inst.Stop(stopCtx); err != nil {
				errCh <- fmt.Errorf("second stop: %w", err)
				return
			}

			// Verify server observed WS disconnect.
			select {
			case <-srv.disconnected:
			case <-time.After(3 * time.Second):
				errCh <- errors.New("server did not observe WS disconnect after Stop")
			}
		}(i)
	}

	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatal(err)
	}
}

func TestBundleLoader_InlinesLocalChunksAndGuardsTraversal(t *testing.T) {
	dir := t.TempDir()
	chunk := "export const greeting = \"hello chunk\";\n"
	entry := "import { greeting } from \"./chunk-a.js\";\nwindow.__surface = { view() { return greeting; } };\nexport { greeting };\n"

	if err := os.WriteFile(filepath.Join(dir, "chunk-a.js"), []byte(chunk), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "surface.js"), []byte(entry), 0o600); err != nil {
		t.Fatal(err)
	}

	raw, err := LoadHeadlessBundleFromDir(dir)
	if err != nil {
		t.Fatalf("LoadHeadlessBundleFromDir: %v", err)
	}
	prepared := PrepareModuleForSandbox(raw)
	if strings.Contains(prepared, "export ") || strings.Contains(prepared, "import ") {
		t.Fatalf("expected imports/exports stripped, got:\n%s", prepared)
	}
	if !strings.Contains(prepared, `const greeting = "hello chunk"`) {
		t.Fatalf("expected inlined chunk code, got:\n%s", prepared)
	}

	// Traversal outside dist dir must be rejected.
	badDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(badDir, "surface.js"), []byte(`import { x } from "./../outside.js";`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadHeadlessBundleFromDir(badDir); err == nil {
		t.Fatal("expected error for escaping relative import")
	}
}

func TestLightpandaCDPClientAndNavigation(t *testing.T) {
	var methodsMu sync.Mutex
	var methods []string
	var navigatedURL string

	cdpServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer conn.Close(websocket.StatusNormalClosure, "done")

		for {
			_, data, err := conn.Read(r.Context())
			if err != nil {
				return
			}
			var req struct {
				ID        int64          `json:"id"`
				Method    string         `json:"method"`
				Params    map[string]any `json:"params"`
				SessionID string         `json:"sessionId"`
			}
			if err := json.Unmarshal(data, &req); err != nil {
				continue
			}

			methodsMu.Lock()
			methods = append(methods, req.Method)
			if req.Method == "Page.navigate" {
				navigatedURL, _ = req.Params["url"].(string)
			}
			methodsMu.Unlock()

			result := map[string]any{}
			switch req.Method {
			case "Target.createTarget":
				result["targetId"] = "target-1"
			case "Target.attachToTarget":
				result["sessionId"] = "session-1"
			}
			resp, _ := json.Marshal(map[string]any{
				"id":     req.ID,
				"result": result,
			})
			_ = conn.Write(r.Context(), websocket.MessageText, resp)
		}
	}))
	defer cdpServer.Close()

	wsURL := "ws" + strings.TrimPrefix(cdpServer.URL, "http")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	client, err := dialCDPClient(ctx, wsURL)
	if err != nil {
		t.Fatalf("dialCDPClient: %v", err)
	}
	defer client.close()

	err = navigateLightpandaCDP(ctx, client, contracts.HeadlessLaunchSpec{
		TaskURL:     "http://explorer.p1.localhost:7777/?foo=bar",
		LaunchToken: "tok+123",
	})
	if err != nil {
		t.Fatalf("navigateLightpandaCDP: %v", err)
	}

	wantMethods := []string{
		"Target.createTarget",
		"Target.attachToTarget",
		"Page.enable",
		"Runtime.enable",
		"Page.addScriptToEvaluateOnNewDocument",
		"Page.navigate",
	}
	methodsMu.Lock()
	gotMethods := append([]string(nil), methods...)
	gotURL := navigatedURL
	methodsMu.Unlock()

	if !reflect.DeepEqual(gotMethods, wantMethods) {
		t.Fatalf("CDP method sequence mismatch: got %v, want %v", gotMethods, wantMethods)
	}
	wantURL := "http://explorer.p1.localhost:7777/?foo=bar&__headless=1&__token=tok%2B123"
	if gotURL != wantURL {
		t.Fatalf("navigated URL mismatch: got %q, want %q", gotURL, wantURL)
	}
}

type stubRuntime struct {
	name      string
	available bool
	launchErr error
	launched  int
}

func (s *stubRuntime) Name() string                     { return s.name }
func (s *stubRuntime) IsAvailable(context.Context) bool { return s.available }
func (s *stubRuntime) Launch(_ context.Context, _ contracts.HeadlessLaunchSpec) (contracts.HeadlessInstance, error) {
	s.launched++
	if s.launchErr != nil {
		return nil, s.launchErr
	}
	return &stubInstance{id: s.name + "-1", backend: s.name}, nil
}

type stubInstance struct {
	id      string
	backend string
}

func (s *stubInstance) ID() string                 { return s.id }
func (s *stubInstance) Backend() string            { return s.backend }
func (s *stubInstance) Stop(context.Context) error { return nil }

func TestCompositeRuntime_SelectionAndFallback(t *testing.T) {
	t.Setenv("SURFACE_HEADLESS", "")

	// Lightpanda available -> Name() == "lightpanda|qjs" and launches primary.
	lpAvail := &stubRuntime{name: "lightpanda", available: true}
	qjsStub := &stubRuntime{name: "qjs", available: true}
	comp := NewCompositeRuntime(lpAvail, qjsStub)

	if got := comp.Name(); got != "lightpanda|qjs" {
		t.Fatalf("expected Name() == lightpanda|qjs, got %q", got)
	}
	inst, err := comp.Launch(context.Background(), contracts.HeadlessLaunchSpec{})
	if err != nil {
		t.Fatalf("composite launch: %v", err)
	}
	if inst.Backend() != "lightpanda" {
		t.Fatalf("expected lightpanda backend, got %q", inst.Backend())
	}

	// Lightpanda unavailable -> Name() == "qjs" and launches fallback.
	lpMissing := &stubRuntime{name: "lightpanda", available: false}
	qjsStub2 := &stubRuntime{name: "qjs", available: true}
	comp2 := NewCompositeRuntime(lpMissing, qjsStub2)
	if got := comp2.Name(); got != "qjs" {
		t.Fatalf("expected Name() == qjs when primary unavailable, got %q", got)
	}
	inst2, err := comp2.Launch(context.Background(), contracts.HeadlessLaunchSpec{})
	if err != nil {
		t.Fatalf("composite fallback launch: %v", err)
	}
	if inst2.Backend() != "qjs" {
		t.Fatalf("expected qjs fallback backend, got %q", inst2.Backend())
	}

	// Lightpanda available but Launch fails -> falls back to qjs.
	lpFail := &stubRuntime{name: "lightpanda", available: true, launchErr: errors.New("cdp boot failed")}
	qjsStub3 := &stubRuntime{name: "qjs", available: true}
	comp3 := NewCompositeRuntime(lpFail, qjsStub3)
	inst3, err := comp3.Launch(context.Background(), contracts.HeadlessLaunchSpec{})
	if err != nil {
		t.Fatalf("composite launch after primary error: %v", err)
	}
	if inst3.Backend() != "qjs" || lpFail.launched != 1 || qjsStub3.launched != 1 {
		t.Fatalf("expected primary attempt then qjs fallback, got backend=%q lp=%d qjs=%d", inst3.Backend(), lpFail.launched, qjsStub3.launched)
	}

	// SURFACE_HEADLESS=qjs forces fallback even when primary is available.
	t.Setenv("SURFACE_HEADLESS", "qjs")
	lpForced := &stubRuntime{name: "lightpanda", available: true}
	qjsForced := &stubRuntime{name: "qjs", available: true}
	comp4 := NewCompositeRuntime(lpForced, qjsForced)
	if got := comp4.Name(); got != "qjs" {
		t.Fatalf("expected Name() == qjs when SURFACE_HEADLESS=qjs, got %q", got)
	}
	inst4, err := comp4.Launch(context.Background(), contracts.HeadlessLaunchSpec{})
	if err != nil || inst4.Backend() != "qjs" || lpForced.launched != 0 {
		t.Fatalf("expected forced qjs without launching primary, got err=%v backend=%q lp=%d", err, inst4.Backend(), lpForced.launched)
	}
}

func TestQjsInfiniteLoopAbort(t *testing.T) {
	dir := t.TempDir()
	distDir := filepath.Join(dir, "dist")
	if err := os.MkdirAll(distDir, 0o755); err != nil {
		t.Fatalf("mkdir dist: %v", err)
	}
	bundle := `
window.__surface = {
  view() { return { title: "Loop", facts: {}, handles: [{ name: "spin", description: "spin" }] }; },
  act(h) { if (h === "spin") { while (true) {} } return { ok: true }; },
  dump() { return {}; },
  load() {}
};
`
	if err := os.WriteFile(filepath.Join(distDir, "surface.js"), []byte(bundle), 0o644); err != nil {
		t.Fatalf("write surface.js: %v", err)
	}

	rt := NewQjsRuntime(WithExecTimeout(350 * time.Millisecond))
	srv := newMockRPCServer(t)
	inst, err := rt.Launch(context.Background(), contracts.HeadlessLaunchSpec{
		TaskID:      "p-loop",
		RPCURL:      srv.wsURL(),
		LaunchToken: "tok-loop",
		Skill: contracts.DiscoveredSkill{
			Name:    "infloop",
			DistDir: distDir,
			Mode:    contracts.SkillBundlePacked,
		},
	})
	if err != nil {
		t.Fatalf("launch infloop: %v", err)
	}
	srv.waitReady(t)

	// Send vm_act(spin) directly and expect disconnect within 2s once watchdog cancels WASM.
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := srv.sendFrame(ctx, contracts.RpcDaemonToClient{
		Type:   "vm_act",
		ID:     "spin-1",
		Handle: "spin",
	}); err != nil {
		t.Fatalf("send vm_act spin: %v", err)
	}

	select {
	case <-srv.disconnected:
	case <-time.After(2 * time.Second):
		t.Fatal("infinite loop VM was not aborted within 2s")
	}

	stopCtx, stopCancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer stopCancel()
	if err := inst.Stop(stopCtx); err != nil {
		t.Fatalf("Stop after infinite loop abort: %v", err)
	}

	// Verify a fresh QJS instance still launches cleanly after the previous context cancellation.
	srv2 := newMockRPCServer(t)
	inst2, err := rt.Launch(context.Background(), contracts.HeadlessLaunchSpec{
		TaskID:      "p-loop-ok",
		RPCURL:      srv2.wsURL(),
		LaunchToken: "tok-loop-ok",
		Skill: contracts.DiscoveredSkill{
			Name:    "infloop",
			DistDir: distDir,
			Mode:    contracts.SkillBundlePacked,
		},
	})
	if err != nil {
		t.Fatalf("launch subsequent VM after abort: %v", err)
	}
	srv2.waitReady(t)
	snap := srv2.vmView(t, "/")
	if snap.Title != "Loop" {
		t.Fatalf("unexpected view title from fresh VM: %q", snap.Title)
	}
	stopCtx2, stopCancel2 := context.WithTimeout(context.Background(), 2*time.Second)
	defer stopCancel2()
	if err := inst2.Stop(stopCtx2); err != nil {
		t.Fatalf("Stop subsequent VM: %v", err)
	}
}

func TestQjsMemoryBombAbort(t *testing.T) {
	dir := t.TempDir()
	distDir := filepath.Join(dir, "dist")
	if err := os.MkdirAll(distDir, 0o755); err != nil {
		t.Fatalf("mkdir dist: %v", err)
	}
	// Allocate until stopped (capped at 1M strings of 1KB so test can never OOM the host).
	bundle := `
window.__surface = {
  view() { return { title: "Mem", facts: {}, handles: [{ name: "alloc", description: "alloc" }] }; },
  act(h) {
    if (h === "alloc") {
      const a = [];
      for (let i = 0; i < 1000000; i++) {
        a.push(String(i) + "x".repeat(1024));
      }
      return { ok: true };
    }
    return { ok: true };
  },
  dump() { return {}; },
  load() {}
};
`
	if err := os.WriteFile(filepath.Join(distDir, "surface.js"), []byte(bundle), 0o644); err != nil {
		t.Fatalf("write surface.js: %v", err)
	}

	rt := NewQjsRuntime(
		WithMemoryLimit(16*1024*1024),
		WithExecTimeout(5*time.Second),
	)
	srv := newMockRPCServer(t)
	inst, err := rt.Launch(context.Background(), contracts.HeadlessLaunchSpec{
		TaskID:      "p-membomb",
		RPCURL:      srv.wsURL(),
		LaunchToken: "tok-membomb",
		Skill: contracts.DiscoveredSkill{
			Name:    "membomb",
			DistDir: distDir,
			Mode:    contracts.SkillBundlePacked,
		},
	})
	if err != nil {
		t.Fatalf("launch membomb: %v", err)
	}
	srv.waitReady(t)

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := srv.sendFrame(ctx, contracts.RpcDaemonToClient{
		Type:   "vm_act",
		ID:     "alloc-1",
		Handle: "alloc",
	}); err != nil {
		t.Fatalf("send vm_act alloc: %v", err)
	}

	select {
	case <-srv.disconnected:
	case <-time.After(4 * time.Second):
		t.Fatal("memory bomb VM was not aborted within 4s")
	}

	stopCtx, stopCancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer stopCancel()
	if err := inst.Stop(stopCtx); err != nil {
		t.Fatalf("Stop after memory bomb abort: %v", err)
	}
}

func TestResolveEntryCodeRejectsRawTS(t *testing.T) {
	dir := t.TempDir()
	tsEntry := filepath.Join(dir, "surface.ts")
	if err := os.WriteFile(tsEntry, []byte("const x: number = 1;\n"), 0o644); err != nil {
		t.Fatalf("write surface.ts: %v", err)
	}

	_, err := resolveEntryCode(contracts.HeadlessLaunchSpec{
		Skill: contracts.DiscoveredSkill{
			Name:      "tsonly",
			DistDir:   filepath.Join(dir, "dist"),
			EntryPath: tsEntry,
			Mode:      contracts.SkillBundleDev,
		},
	})
	if err == nil {
		t.Fatal("expected resolveEntryCode to reject raw .ts entry")
	}
	if !strings.Contains(err.Error(), "has not built dist/surface.js yet") {
		t.Fatalf("unexpected error message: %v", err)
	}
}
