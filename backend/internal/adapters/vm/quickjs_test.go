// Integration and unit tests for QuickJS and bundle preparation.
package vm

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

// mockRPCServer is an in-process httptest WebSocket server speaking the exact /__baba/rpc protocol.
type mockRPCServer struct {
	t      *testing.T
	server *httptest.Server

	mu             sync.Mutex
	conn           *websocket.Conn
	readyReceived  chan struct{}
	readyOnce      sync.Once
	pendingReplies map[string]chan rpcReplyFrame
	callHandler    func(method contracts.HostCallName, params json.RawMessage) (any, *contracts.HostErrorShape)
	seq            int
	disconnected   chan struct{}
	disconnectOnce sync.Once
	readDone       chan struct{}
	writeMu        sync.Mutex
}

type rpcReplyFrame struct {
	OK     bool
	Result json.RawMessage
	Error  *contracts.HostErrorShape
}

func newMockRPCServer(t *testing.T) *mockRPCServer {
	t.Helper()
	m := &mockRPCServer{
		t:              t,
		readyReceived:  make(chan struct{}),
		pendingReplies: make(map[string]chan rpcReplyFrame),
		disconnected:   make(chan struct{}),
		readDone:       make(chan struct{}),
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/__baba/rpc", m.handleWS)
	m.server = httptest.NewServer(mux)
	t.Cleanup(func() {
		m.server.Close()
	})
	return m
}

func (m *mockRPCServer) wsURL() string {
	return "ws" + strings.TrimPrefix(m.server.URL, "http") + "/__baba/rpc"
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
			Type   string                    `json:"type"`
			ID     string                    `json:"id"`
			OK     bool                      `json:"ok"`
			Result json.RawMessage           `json:"result"`
			Error  *contracts.HostErrorShape `json:"error"`
			Method contracts.HostCallName    `json:"method"`
			Params json.RawMessage           `json:"params"`
		}
		if err := json.Unmarshal(data, &frame); err != nil {
			continue
		}

		switch frame.Type {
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
		case "call":
			m.mu.Lock()
			handler := m.callHandler
			m.mu.Unlock()

			var reply contracts.VossToVM
			if handler == nil {
				reply = contracts.VossToVM{
					Type: "call_result",
					ID:   frame.ID,
					OK:   false,
					Error: &contracts.HostErrorShape{
						Code:    contracts.E_NOT_DECLARED,
						Message: "no call handler configured",
					},
				}
			} else {
				res, errShape := handler(frame.Method, frame.Params)
				if errShape != nil {
					reply = contracts.VossToVM{
						Type:  "call_result",
						ID:    frame.ID,
						OK:    false,
						Error: errShape,
					}
				} else {
					reply = contracts.VossToVM{
						Type:   "call_result",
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

func (m *mockRPCServer) sendFrame(ctx context.Context, msg contracts.VossToVM) error {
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
	case <-m.readyReceived:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for ready frame")
	}
}

func (m *mockRPCServer) callVM(t *testing.T, msg contracts.VossToVM) rpcReplyFrame {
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

func (m *mockRPCServer) vmView(t *testing.T, route string) contracts.BabaView {
	t.Helper()
	reply := m.callVM(t, contracts.VossToVM{Type: "view", Route: route})
	if !reply.OK {
		t.Fatalf("view(%q) failed: %+v", route, reply.Error)
	}
	var snap contracts.BabaView
	if err := json.Unmarshal(reply.Result, &snap); err != nil {
		t.Fatalf("unmarshal BabaView: %v (raw=%s)", err, string(reply.Result))
	}
	return snap
}

func (m *mockRPCServer) vmAct(t *testing.T, action string, payload any) contracts.ActResult {
	t.Helper()
	reply := m.callVM(t, contracts.VossToVM{Type: "act", Action: action, Payload: payload})
	if !reply.OK {
		t.Fatalf("act(%q) failed: %+v", action, reply.Error)
	}
	var res contracts.ActResult
	if err := json.Unmarshal(reply.Result, &res); err != nil {
		t.Fatalf("unmarshal ActResult: %v (raw=%s)", err, string(reply.Result))
	}
	return res
}

func (m *mockRPCServer) vmDump(t *testing.T) any {
	t.Helper()
	reply := m.callVM(t, contracts.VossToVM{Type: "dump"})
	if !reply.OK {
		t.Fatalf("dump failed: %+v", reply.Error)
	}
	var out any
	if err := json.Unmarshal(reply.Result, &out); err != nil {
		t.Fatalf("unmarshal dump: %v (raw=%s)", err, string(reply.Result))
	}
	return out
}

func (m *mockRPCServer) vmLoad(t *testing.T, state any) {
	t.Helper()
	reply := m.callVM(t, contracts.VossToVM{Type: "load", State: state})
	if !reply.OK {
		t.Fatalf("load failed: %+v", reply.Error)
	}
}

// notesDist is the test program in tests/fixtures/notes, built by `bun run build:skills`.
var notesDist = filepath.Join("..", "..", "..", "..", "tests", "fixtures", "notes", "dist")

// builtProgram reads a dist folder as the voss does before it starts a VM.
func builtProgram(t *testing.T, distDir string) string {
	t.Helper()
	code, err := LoadBundle(distDir)
	if err != nil {
		t.Fatalf("LoadBundle: %v", err)
	}
	return code
}

func TestQuickJS_BuiltSkillRoundTrips(t *testing.T) {
	rt := NewQuickJS()
	if rt.Name() != "qjs" {
		t.Fatalf("expected Name() == qjs, got %q", rt.Name())
	}

	type skillCase struct {
		name      string
		distDir   string
		actAction string
		actArgs   map[string]any
		verifyAct func(t *testing.T, res contracts.ActResult, view contracts.BabaView)
	}

	cases := []skillCase{
		{
			name:      "notes",
			distDir:   notesDist,
			actAction: "add",
			actArgs:   map[string]any{"text": "Where is the VM?"},
			verifyAct: func(t *testing.T, res contracts.ActResult, view contracts.BabaView) {
				if !res.OK || !strings.Contains(res.Summary, "Where is the VM?") {
					t.Fatalf("notes act: %+v", res)
				}
				if view.Title != "Notes (1)" || len(view.Actions) == 0 || fmt.Sprint(view.Facts["own"]) != "[Where is the VM?]" {
					t.Fatalf("unexpected notes view: %+v", view)
				}
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			// Start a VM from a real dist/blueprint.js: view, act, view, dump.
			srv1 := newMockRPCServer(t)
			spec1 := contracts.VMSpec{
				BabaID:      "baba-" + tc.name + "-1",
				RPCURL:      srv1.wsURL(),
				LaunchToken: "tok-1",
				Skill: contracts.DiscoveredSkill{
					Name: tc.name,
				},
				EntryBundleCode: builtProgram(t, tc.distDir),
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

			actRes := srv1.vmAct(t, tc.actAction, tc.actArgs)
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

			// A fresh VM starts clean and takes the state back through load.
			srv2 := newMockRPCServer(t)
			spec2 := contracts.VMSpec{
				BabaID:      "baba-" + tc.name + "-2",
				RPCURL:      srv2.wsURL(),
				LaunchToken: "tok-2",
				Skill: contracts.DiscoveredSkill{
					Name: tc.name,
				},
				EntryBundleCode: builtProgram(t, tc.distDir),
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

			srv2.vmLoad(t, dumped)
			reloadedView := srv2.vmView(t, "/")
			if !reflect.DeepEqual(afterActView, reloadedView) {
				t.Fatalf("%s view after load differs from the view before dump", tc.name)
			}
		})
	}
}

func TestQuickJS_SandboxIsolationAndBrowserGlobals(t *testing.T) {
	srv := newMockRPCServer(t)
	rt := NewQuickJS()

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
			skill: window.__BABA_SKILL,
			babaId: window.__BABA_ID,
			globals: Object.keys(globalThis).filter((key) => /baba/i.test(key)).sort().join(" "),
			windowIsGlobal: window === globalThis && self === globalThis,
			uuid1: crypto.randomUUID(),
			uuid2: crypto.randomUUID(),
			clonedNested: structuredClone({ a: [1, 2], nested: { ok: true } }),
			b64RoundTrip: atob(btoa("hello qjs")),
			bridgeLeaked: typeof globalThis.__qjsEmitCall !== "undefined" || typeof globalThis.__qjsSendReply !== "undefined",
		};
		console.log("isolated log should not break anything", probe.skill);

		window.__baba = {
			view(route) {
				return { route, title: "Probe", facts: probe, actions: [] };
			},
			async act(action) {
				if (action === "wait_timer") {
					const fired = await new Promise((resolve) => setTimeout(() => resolve("tick"), 15));
					return { ok: true, summary: fired };
				}
				return { ok: false, status: 422, reason: "unknown" };
			},
			dump() { return probe; },
			load() {},
		};
	`

	inst, err := rt.Launch(context.Background(), contracts.VMSpec{
		BabaID:          "pg-iso-1",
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
	assertFact("skill", "iso-probe")
	assertFact("babaId", "pg-iso-1")
	assertFact("globals", "__BABA_ID __BABA_SKILL __baba __babaHost")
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

func TestQuickJS_AsyncHostCallsAndErrorShapePropagation(t *testing.T) {
	srv := newMockRPCServer(t)

	srv.callHandler = func(method contracts.HostCallName, params json.RawMessage) (any, *contracts.HostErrorShape) {
		switch method {
		case contracts.CallFsRead:
			var p contracts.FsReadParams
			_ = json.Unmarshal(params, &p)
			if p.Path == "secret.env" {
				return nil, &contracts.HostErrorShape{
					Code:    contracts.E_NOT_DECLARED,
					Message: "path secret.env is denied by policy",
					Details: map[string]any{"path": p.Path},
				}
			}
			content := "hello from " + p.Path
			return contracts.FsReadResult{Path: p.Path, Content: &content}, nil
		case contracts.CallExec:
			return contracts.ExecResult{ExitCode: 0, Stdout: "abc1234\n"}, nil
		case contracts.CallFsWatch:
			return map[string]any{"watchId": "watch-42"}, nil
		default:
			return nil, &contracts.HostErrorShape{
				Code:    contracts.E_NOT_DECLARED,
				Message: "no host call " + string(method),
			}
		}
	}

	bundle := `
		let lastWatchEvent = null;
		window.__baba = {
			view(route) {
				return { route, title: "CallTest", facts: { lastWatchEvent }, actions: [] };
			},
			async act(action, payload) {
				if (action === "read_multi") {
					const [a, b] = await Promise.all([
						window.__babaHost.fs.read({ path: "a.txt" }),
						window.__babaHost.fs.read({ path: "b.txt" }),
					]);
					const git = await window.__babaHost.exec({ command: "git", args: ["rev-parse", "HEAD"] });
					return { ok: true, summary: a.content + "|" + b.content + "|" + git.stdout.trim() };
				}
				if (action === "read_denied_caught") {
					try {
						await window.__babaHost.fs.read({ path: "secret.env" });
						return { ok: true, summary: "unexpectedly allowed" };
					} catch (err) {
						return {
							ok: false,
							status: 422,
							reason: err.shape.code + ":" + err.shape.message + ":" + err.shape.details.path,
						};
					}
				}
				if (action === "read_denied_uncaught") {
					await window.__babaHost.fs.read({ path: "secret.env" });
					return { ok: true };
				}
				if (action === "start_watch") {
					const watching = await window.__babaHost.fs.watch({ path: "." }, (ev) => {
						lastWatchEvent = ev;
					});
					return { ok: true, summary: watching.watchId };
				}
				return { ok: false, status: 422, reason: "unknown" };
			},
			dump() { return { lastWatchEvent }; },
			load() {},
		};
	`

	rt := NewQuickJS()
	inst, err := rt.Launch(context.Background(), contracts.VMSpec{
		BabaID:          "pg-sys-1",
		RPCURL:          srv.wsURL(),
		LaunchToken:     "tok-sys",
		EntryBundleCode: bundle,
		Skill:           contracts.DiscoveredSkill{Name: "call-test"},
	})
	if err != nil {
		t.Fatalf("launch call test: %v", err)
	}
	defer func() {
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = inst.Stop(c)
	}()

	srv.waitReady(t)

	// 1. Concurrent + sequential async host calls resolve cleanly.
	multiRes := srv.vmAct(t, "read_multi", nil)
	wantSummary := "hello from a.txt|hello from b.txt|abc1234"
	if !multiRes.OK || multiRes.Summary != wantSummary {
		t.Fatalf("read_multi: got %+v, want summary %q", multiRes, wantSummary)
	}

	// 2. Denied host call rejects JS Promise with err.shape preserved.
	caughtRes := srv.vmAct(t, "read_denied_caught", nil)
	wantReason := "E_NOT_DECLARED:path secret.env is denied by policy:secret.env"
	if caughtRes.OK || caughtRes.Reason != wantReason {
		t.Fatalf("read_denied_caught: got %+v, want reason %q", caughtRes, wantReason)
	}

	// 3. Uncaught denied host call propagates exact HostErrorShape in RPC reply.
	uncaughtReply := srv.callVM(t, contracts.VossToVM{
		Type:   "act",
		Action: "read_denied_uncaught",
	})
	if uncaughtReply.OK || uncaughtReply.Error == nil {
		t.Fatalf("expected error reply for uncaught denied host call, got %+v", uncaughtReply)
	}
	if uncaughtReply.Error.Code != contracts.E_NOT_DECLARED {
		t.Fatalf("expected error code %q, got %q", contracts.E_NOT_DECLARED, uncaughtReply.Error.Code)
	}
	if !strings.Contains(uncaughtReply.Error.Message, "secret.env") {
		t.Fatalf("unexpected error message: %q", uncaughtReply.Error.Message)
	}

	// 4. fs.watch registers callback and receives watch_event from the voss.
	watchRes := srv.vmAct(t, "start_watch", nil)
	if !watchRes.OK || watchRes.Summary != "watch-42" {
		t.Fatalf("start_watch failed: %+v", watchRes)
	}
	if err := srv.sendFrame(context.Background(), contracts.VossToVM{
		Type: "watch_event",
		Event: &contracts.FsWatchEvent{
			WatchID:   "watch-42",
			Path:      "notes.md",
			EventType: "change",
		},
	}); err != nil {
		t.Fatalf("send watch_event: %v", err)
	}
	view := srv.vmView(t, "/")
	evMap, ok := view.Facts["lastWatchEvent"].(map[string]any)
	if !ok || evMap["path"] != "notes.md" || evMap["eventType"] != "change" {
		t.Fatalf("expected watch_event delivered to skill, got %#v", view.Facts["lastWatchEvent"])
	}
}

func TestQuickJS_BuiltSkillCallsTheHostSeveralTimesInOneAct(t *testing.T) {
	srv := newMockRPCServer(t)
	srv.callHandler = func(method contracts.HostCallName, params json.RawMessage) (any, *contracts.HostErrorShape) {
		if method != contracts.CallExec {
			return nil, &contracts.HostErrorShape{Code: contracts.E_NOT_DECLARED, Message: "only exec allowed"}
		}
		var p contracts.ExecParams
		_ = json.Unmarshal(params, &p)
		key := p.Command + " " + strings.Join(p.Args, " ")
		switch {
		case strings.Contains(key, "rev-parse --short"):
			return contracts.ExecResult{ExitCode: 0, Stdout: "deadbee\n"}, nil
		case strings.Contains(key, "rev-parse --abbrev-ref"):
			return contracts.ExecResult{ExitCode: 0, Stdout: "feat/picker\n"}, nil
		case strings.Contains(key, "status --porcelain"):
			return contracts.ExecResult{ExitCode: 0, Stdout: ""}, nil
		default:
			return contracts.ExecResult{ExitCode: 0, Stdout: "main.go\n"}, nil
		}
	}

	rt := NewQuickJS()
	inst, err := rt.Launch(context.Background(), contracts.VMSpec{
		BabaID:      "pg-notes-git",
		RPCURL:      srv.wsURL(),
		LaunchToken: "tok-git",
		Skill: contracts.DiscoveredSkill{
			Name: "notes",
		},
		EntryBundleCode: builtProgram(t, notesDist),
	})
	if err != nil {
		t.Fatalf("launch notes: %v", err)
	}
	defer func() {
		c, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = inst.Stop(c)
	}()

	srv.waitReady(t)
	res := srv.vmAct(t, "where", nil)
	if !res.OK {
		t.Fatalf("notes where failed: %+v", res)
	}
	view := srv.vmView(t, "/")
	if tree, _ := view.Facts["tree"].(string); tree != "deadbee on feat/picker" {
		t.Fatalf("unexpected tree fact after three host calls in one act: %#v", view.Facts)
	}
}

func TestQuickJS_StopCleanTeardownAndConcurrency(t *testing.T) {
	rt := NewQuickJS()
	const workers = 3
	var wg sync.WaitGroup
	errCh := make(chan error, workers)

	for i := range workers {
		wg.Add(1)
		go func(idx int) {
			defer wg.Done()
			srv := newMockRPCServer(t)
			inst, err := rt.Launch(context.Background(), contracts.VMSpec{
				BabaID:      fmt.Sprintf("pg-race-%d", idx),
				RPCURL:      srv.wsURL(),
				LaunchToken: fmt.Sprintf("tok-%d", idx),
				EntryBundleCode: `
					let count = 0;
					window.__baba = {
						view(route) { return { route, title: "Counter", facts: { count }, actions: [] }; },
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
	entry := "import { greeting } from \"./chunk-a.js\";\nwindow.__baba = { view() { return greeting; } };\nexport { greeting };\n"

	if err := os.WriteFile(filepath.Join(dir, "chunk-a.js"), []byte(chunk), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "blueprint.js"), []byte(entry), 0o600); err != nil {
		t.Fatal(err)
	}

	raw, err := LoadBundle(dir)
	if err != nil {
		t.Fatalf("LoadBundle: %v", err)
	}
	prepared := prepareModuleForSandbox(raw)
	if strings.Contains(prepared, "export ") || strings.Contains(prepared, "import ") {
		t.Fatalf("expected imports/exports stripped, got:\n%s", prepared)
	}
	if !strings.Contains(prepared, `const greeting = "hello chunk"`) {
		t.Fatalf("expected inlined chunk code, got:\n%s", prepared)
	}

	// Traversal outside dist dir must be rejected.
	badDir := t.TempDir()
	if err := os.WriteFile(filepath.Join(badDir, "blueprint.js"), []byte(`import { x } from "./../outside.js";`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := LoadBundle(badDir); err == nil {
		t.Fatal("expected error for escaping relative import")
	}
}

func TestQjsInfiniteLoopAbort(t *testing.T) {
	dir := t.TempDir()
	distDir := filepath.Join(dir, "dist")
	if err := os.MkdirAll(distDir, 0o755); err != nil {
		t.Fatalf("mkdir dist: %v", err)
	}
	bundle := `
window.__baba = {
  view() { return { title: "Loop", facts: {}, actions: [{ name: "spin", description: "spin" }] }; },
  act(h) { if (h === "spin") { while (true) {} } return { ok: true }; },
  dump() { return {}; },
  load() {}
};
`
	if err := os.WriteFile(filepath.Join(distDir, "blueprint.js"), []byte(bundle), 0o644); err != nil {
		t.Fatalf("write blueprint.js: %v", err)
	}

	rt := NewQuickJS(WithExecTimeout(350 * time.Millisecond))
	srv := newMockRPCServer(t)
	inst, err := rt.Launch(context.Background(), contracts.VMSpec{
		BabaID:      "p-loop",
		RPCURL:      srv.wsURL(),
		LaunchToken: "tok-loop",
		Skill: contracts.DiscoveredSkill{
			Name: "infloop",
		},
		EntryBundleCode: builtProgram(t, distDir),
	})
	if err != nil {
		t.Fatalf("launch infloop: %v", err)
	}
	srv.waitReady(t)

	// Send act(spin) directly and expect disconnect within 2s once watchdog cancels WASM.
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := srv.sendFrame(ctx, contracts.VossToVM{
		Type:   "act",
		ID:     "spin-1",
		Action: "spin",
	}); err != nil {
		t.Fatalf("send act spin: %v", err)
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
	inst2, err := rt.Launch(context.Background(), contracts.VMSpec{
		BabaID:      "p-loop-ok",
		RPCURL:      srv2.wsURL(),
		LaunchToken: "tok-loop-ok",
		Skill: contracts.DiscoveredSkill{
			Name: "infloop",
		},
		EntryBundleCode: builtProgram(t, distDir),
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
	// Allocate until stopped (capped at 1M strings of 1KB so test can never use up the memory).
	bundle := `
window.__baba = {
  view() { return { title: "Mem", facts: {}, actions: [{ name: "alloc", description: "alloc" }] }; },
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
	if err := os.WriteFile(filepath.Join(distDir, "blueprint.js"), []byte(bundle), 0o644); err != nil {
		t.Fatalf("write blueprint.js: %v", err)
	}

	rt := NewQuickJS(
		WithMemoryLimit(16*1024*1024),
		WithExecTimeout(5*time.Second),
	)
	srv := newMockRPCServer(t)
	inst, err := rt.Launch(context.Background(), contracts.VMSpec{
		BabaID:      "p-membomb",
		RPCURL:      srv.wsURL(),
		LaunchToken: "tok-membomb",
		Skill: contracts.DiscoveredSkill{
			Name: "membomb",
		},
		EntryBundleCode: builtProgram(t, distDir),
	})
	if err != nil {
		t.Fatalf("launch membomb: %v", err)
	}
	srv.waitReady(t)

	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := srv.sendFrame(ctx, contracts.VossToVM{
		Type:   "act",
		ID:     "alloc-1",
		Action: "alloc",
	}); err != nil {
		t.Fatalf("send act alloc: %v", err)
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

// A baba that stores nothing must not grow with the traffic through it, in any direction: act payloads in, results out,
// host call params out, and host call results in.
func TestQuickJS_TrafficDoesNotGrowMemory(t *testing.T) {
	distDir := filepath.Join(t.TempDir(), "dist")
	if err := os.MkdirAll(distDir, 0o755); err != nil {
		t.Fatalf("mkdir dist: %v", err)
	}
	bundle := `
window.__baba = {
  view() { return { title: "Echo", facts: {}, actions: [{ name: "echo", description: "echo" }] }; },
  async act(h, p, ctx) {
    const res = await window.__babaHost.exec({ command: "echo", args: [p.text] });
    return { ok: true, summary: res.stdout };
  },
  dump() { return {}; },
  load() {}
};
`
	if err := os.WriteFile(filepath.Join(distDir, "blueprint.js"), []byte(bundle), 0o644); err != nil {
		t.Fatalf("write blueprint.js: %v", err)
	}
	srv := newMockRPCServer(t)
	srv.callHandler = func(_ contracts.HostCallName, params json.RawMessage) (any, *contracts.HostErrorShape) {
		var p contracts.ExecParams
		_ = json.Unmarshal(params, &p)
		return contracts.ExecResult{Stdout: p.Args[0]}, nil
	}
	// The VM is aborted past twice this limit. The traffic below is several times that.
	inst, err := NewQuickJS(WithMemoryLimit(16*1024*1024)).Launch(context.Background(), contracts.VMSpec{
		BabaID:          "p-traffic",
		RPCURL:          srv.wsURL(),
		LaunchToken:     "tok-traffic",
		Skill:           contracts.DiscoveredSkill{Name: "traffic"},
		EntryBundleCode: builtProgram(t, distDir),
	})
	if err != nil {
		t.Fatalf("launch: %v", err)
	}
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = inst.Stop(ctx)
	}()
	srv.waitReady(t)

	// Two-byte letters and a quote prove the text also survives the trip unchanged.
	filler := strings.Repeat("ї\"", 65_000)
	for i := range 80 {
		text := fmt.Sprintf("%d%s", i, filler)
		if res := srv.vmAct(t, "echo", map[string]any{"text": text}); res.Summary != text {
			t.Fatalf("round %d came back changed: got %d bytes, want %d", i, len(res.Summary), len(text))
		}
	}
}

func TestLaunchNeedsABuiltProgram(t *testing.T) {
	srv := newMockRPCServer(t)
	_, err := NewQuickJS().Launch(context.Background(), contracts.VMSpec{
		RPCURL: srv.wsURL(), Skill: contracts.DiscoveredSkill{Name: "unbuilt"},
	})
	if err == nil || !strings.Contains(err.Error(), "has no built program") {
		t.Fatalf("launch without a program: %v", err)
	}
}
