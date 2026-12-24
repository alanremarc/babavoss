// Integration and unit tests for QuickJS and bundle preparation.
package vm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// fakeCalls answers the host calls of a program in a test.
type fakeCalls func(name contracts.HostCallName, params json.RawMessage) (any, error)

func (f fakeCalls) Call(_ context.Context, _ contracts.VM, name contracts.HostCallName, params json.RawMessage, _ *contracts.CallCause) (any, error) {
	if f == nil {
		return nil, contracts.HostErrorShape{Code: contracts.E_NOT_DECLARED, Message: "no call handler configured"}
	}
	return f(name, params)
}

// testVM is a VM whose requests must succeed within 5 seconds.
type testVM struct {
	contracts.VM
	t *testing.T
}

// launch starts a program and stops it when the test ends.
func launch(t *testing.T, rt *QuickJS, skill, code string, calls contracts.VMCalls) testVM {
	t.Helper()
	if calls == nil {
		calls = fakeCalls(nil)
	}
	started, err := rt.Launch(context.Background(), contracts.VMSpec{
		ID: "vm-" + skill, BabaID: "baba-" + skill, Skill: contracts.DiscoveredSkill{Name: skill}, Code: code, Calls: calls,
	})
	if err != nil {
		t.Fatalf("launch %s: %v", skill, err)
	}
	v := testVM{VM: started, t: t}
	t.Cleanup(func() { _ = started.Stop(within(t, 5*time.Second)) })
	return v
}

func within(t *testing.T, limit time.Duration) context.Context {
	ctx, cancel := context.WithTimeout(context.Background(), limit)
	t.Cleanup(cancel)
	return ctx
}

func (v testVM) view(route string) contracts.BabaView {
	v.t.Helper()
	view, _, err := v.View(within(v.t, 5*time.Second), route, nil)
	if err != nil {
		v.t.Fatalf("view(%q): %v", route, err)
	}
	return view
}

func (v testVM) act(action string, payload any) contracts.ActResult {
	v.t.Helper()
	res, _, err := v.Act(within(v.t, 5*time.Second), action, payload, "", nil)
	if err != nil {
		v.t.Fatalf("act(%q): %v", action, err)
	}
	return res
}

func (v testVM) dump() any {
	v.t.Helper()
	state, err := v.Dump(within(v.t, 5*time.Second))
	if err != nil {
		v.t.Fatalf("dump: %v", err)
	}
	return state
}

func (v testVM) boot(found *contracts.Found) {
	v.t.Helper()
	if err := v.Boot(within(v.t, 5*time.Second), found); err != nil {
		v.t.Fatalf("boot: %v", err)
	}
}

func (v testVM) stop() {
	v.t.Helper()
	if err := v.Stop(within(v.t, 5*time.Second)); err != nil {
		v.t.Fatalf("stop: %v", err)
	}
}

// aborted waits for a VM to end by itself while it runs action, whose request must fail with it.
func (v testVM) aborted(action string, limit time.Duration) {
	v.t.Helper()
	_, _, err := v.Act(within(v.t, limit), action, nil, "", nil)
	select {
	case <-v.Done():
	case <-time.After(limit):
		v.t.Fatalf("%s did not abort the VM within %s (act: %v)", action, limit, err)
	}
	if err == nil {
		v.t.Fatalf("act(%q) succeeded in a VM that was aborted", action)
	}
	if _, _, err := v.View(within(v.t, limit), "/", nil); err == nil || !strings.Contains(err.Error(), "ended") {
		v.t.Fatalf("a view of an ended VM = %v", err)
	}
}

// notesSkill is the test program in tests/fixtures/notes, built by `bun run build:skills`.
var notesSkill = filepath.Join("..", "..", "..", "..", "tests", "fixtures", "notes")

// builtProgram reads the firmware of a skill as the voss does before it starts a VM.
func builtProgram(t *testing.T, skillDir string) string {
	t.Helper()
	code, err := os.ReadFile(filepath.Join(skillDir, contracts.FirmwareFile))
	if err != nil {
		t.Fatal(err)
	}
	return string(code)
}

func TestQuickJS_BuiltSkillRoundTrips(t *testing.T) {
	rt := NewQuickJS()
	if rt.Name() != "qjs" {
		t.Fatalf("expected Name() == qjs, got %q", rt.Name())
	}

	type skillCase struct {
		name      string
		skillDir  string
		actAction string
		actArgs   map[string]any
		verifyAct func(t *testing.T, res contracts.ActResult, view contracts.BabaView)
	}

	cases := []skillCase{
		{
			name:      "notes",
			skillDir:  notesSkill,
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
			// Start a VM from a real firmware.js: view, act, view, dump.
			code := builtProgram(t, tc.skillDir)
			first := launch(t, rt, tc.name, code, nil)
			first.boot(nil)
			if view := first.view("/"); view.Title == "" {
				t.Fatalf("%s initial view missing title: %+v", tc.name, view)
			}
			actRes := first.act(tc.actAction, tc.actArgs)
			afterActView := first.view("/")
			tc.verifyAct(t, actRes, afterActView)
			dumped := first.dump()
			if dumped == nil {
				t.Fatalf("%s dump returned nil", tc.name)
			}
			first.stop()

			// A fresh VM starts clean and takes the state back at boot.
			second := launch(t, rt, tc.name, code, nil)
			second.boot(&contracts.Found{Form: first.Describe().Form, Body: dumped})
			if reloadedView := second.view("/"); !reflect.DeepEqual(afterActView, reloadedView) {
				t.Fatalf("%s view after boot differs from the view before dump", tc.name)
			}
		})
	}
}

func TestQuickJS_SandboxIsolationAndBrowserGlobals(t *testing.T) {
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
			form: "test/1", about: { name: "test", description: "A test" },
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
			boot() {},
		};
	`

	inst := launch(t, NewQuickJS(), "iso-probe", bundle, nil)
	view := inst.view("/")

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
	assertFact("babaId", "baba-iso-probe")
	assertFact("globals", "__BABA_ID __BABA_SKILL __baba __babaHost")
	assertFact("windowIsGlobal", true)
	assertFact("b64RoundTrip", "hello qjs")
	assertFact("bridgeLeaked", false)

	uuid1, _ := view.Facts["uuid1"].(string)
	uuid2, _ := view.Facts["uuid2"].(string)
	if len(uuid1) != 36 || len(uuid2) != 36 || uuid1 == uuid2 {
		t.Fatalf("expected distinct v4 UUIDs, got %q and %q", uuid1, uuid2)
	}

	timerRes := inst.act("wait_timer", nil)
	if !timerRes.OK || timerRes.Summary != "tick" {
		t.Fatalf("expected timer act to resolve 'tick', got %+v", timerRes)
	}
}

func TestQuickJS_AsyncHostCallsAndErrorShapePropagation(t *testing.T) {
	calls := fakeCalls(func(method contracts.HostCallName, params json.RawMessage) (any, error) {
		switch method {
		case contracts.CallFsRead:
			var p contracts.FsReadParams
			_ = json.Unmarshal(params, &p)
			if p.Path == "secret.env" {
				return nil, contracts.HostErrorShape{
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
			return nil, contracts.HostErrorShape{
				Code:    contracts.E_NOT_DECLARED,
				Message: "no host call " + string(method),
			}
		}
	})

	bundle := `
		let lastWatchEvent = null;
		window.__baba = {
			form: "test/1", about: { name: "test", description: "A test" },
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
			boot() {},
		};
	`

	inst := launch(t, NewQuickJS(), "call-test", bundle, calls)

	// 1. Concurrent + sequential async host calls resolve cleanly.
	multiRes := inst.act("read_multi", nil)
	wantSummary := "hello from a.txt|hello from b.txt|abc1234"
	if !multiRes.OK || multiRes.Summary != wantSummary {
		t.Fatalf("read_multi: got %+v, want summary %q", multiRes, wantSummary)
	}

	// 2. Denied host call rejects JS Promise with err.shape preserved.
	caughtRes := inst.act("read_denied_caught", nil)
	wantReason := "E_NOT_DECLARED:path secret.env is denied by policy:secret.env"
	if caughtRes.OK || caughtRes.Reason != wantReason {
		t.Fatalf("read_denied_caught: got %+v, want reason %q", caughtRes, wantReason)
	}

	// 3. Uncaught denied host call fails the act with exactly its HostErrorShape.
	_, _, err := inst.Act(within(t, 5*time.Second), "read_denied_uncaught", nil, "", nil)
	var failed contracts.ProgramError
	if !errors.As(err, &failed) {
		t.Fatalf("expected a program error for an uncaught denied host call, got %v", err)
	}
	if failed.Shape.Code != contracts.E_NOT_DECLARED {
		t.Fatalf("expected error code %q, got %q", contracts.E_NOT_DECLARED, failed.Shape.Code)
	}
	if !strings.Contains(failed.Shape.Message, "secret.env") || failed.Shape.Details["path"] != "secret.env" {
		t.Fatalf("unexpected error shape: %+v", failed.Shape)
	}

	// 4. fs.watch registers callback and hears of changes.
	watchRes := inst.act("start_watch", nil)
	if !watchRes.OK || watchRes.Summary != "watch-42" {
		t.Fatalf("start_watch failed: %+v", watchRes)
	}
	inst.WatchEvent(contracts.FsWatchEvent{WatchID: "watch-42", Path: "notes.md", EventType: "change"})
	view := inst.view("/")
	evMap, ok := view.Facts["lastWatchEvent"].(map[string]any)
	if !ok || evMap["path"] != "notes.md" || evMap["eventType"] != "change" {
		t.Fatalf("expected the watch event to reach the program, got %#v", view.Facts["lastWatchEvent"])
	}
}

func TestQuickJS_BuiltSkillCallsTheHostSeveralTimesInOneAct(t *testing.T) {
	calls := fakeCalls(func(method contracts.HostCallName, params json.RawMessage) (any, error) {
		if method != contracts.CallExec {
			return nil, contracts.HostErrorShape{Code: contracts.E_NOT_DECLARED, Message: "only exec allowed"}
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
	})

	inst := launch(t, NewQuickJS(), "notes", builtProgram(t, notesSkill), calls)
	res := inst.act("where", nil)
	if !res.OK {
		t.Fatalf("notes where failed: %+v", res)
	}
	view := inst.view("/")
	if tree, _ := view.Facts["tree"].(string); tree != "deadbee on feat/picker" {
		t.Fatalf("unexpected tree fact after three host calls in one act: %#v", view.Facts)
	}
}

func TestQuickJS_StopCleanTeardownAndConcurrency(t *testing.T) {
	rt := NewQuickJS()
	const program = `
		let count = 0;
		window.__baba = {
			form: "test/1", about: { name: "test", description: "A test" },
			view(route) { return { route, title: "Counter", facts: { count }, actions: [] }; },
			act(h) { count += 1; return { ok: true, summary: String(count) }; },
			dump() { return { count }; },
			boot(found) { count = found?.body.count || 0; },
		};
	`
	const workers = 3
	var wg sync.WaitGroup
	errCh := make(chan error, workers)

	for i := range workers {
		wg.Go(func() {
			ctx := within(t, 5*time.Second)
			inst, err := rt.Launch(ctx, contracts.VMSpec{
				ID: fmt.Sprintf("vm-%d", i), BabaID: fmt.Sprintf("pg-race-%d", i), Calls: fakeCalls(nil),
				Skill: contracts.DiscoveredSkill{Name: fmt.Sprintf("counter-%d", i)}, Code: program,
			})
			if err != nil {
				errCh <- err
				return
			}
			for n := range 5 {
				res, _, err := inst.Act(ctx, "inc", nil, "", nil)
				if err != nil || !res.OK || res.Summary != fmt.Sprint(n+1) {
					errCh <- fmt.Errorf("inc %d: %+v, %w", n+1, res, err)
					return
				}
			}

			// Stop must be clean and idempotent.
			if err := inst.Stop(ctx); err != nil {
				errCh <- fmt.Errorf("first stop: %w", err)
				return
			}
			if err := inst.Stop(ctx); err != nil {
				errCh <- fmt.Errorf("second stop: %w", err)
				return
			}
			select {
			case <-inst.Done():
			default:
				errCh <- errors.New("a stopped VM is not done")
			}
		})
	}

	wg.Wait()
	close(errCh)
	for err := range errCh {
		t.Fatal(err)
	}
}

func TestProgramIsOneFile(t *testing.T) {
	program := `window.__baba = ` + quietProgram + ";\n"
	for _, line := range []string{
		`import { greeting } from "./chunk-a.js";`,
		`import "./chunk-a.js"`,
		`import*as x from'./chunk-a.js';`,
		`export { greeting } from "./chunk-a.js";`,
		"import {\n  greeting,\n} from \"./chunk-a.js\"",
	} {
		_, err := NewQuickJS().Launch(context.Background(), contracts.VMSpec{
			Skill: contracts.DiscoveredSkill{Name: "split"}, Calls: fakeCalls(nil), Code: line + "\n" + program,
		})
		if err == nil || !strings.Contains(err.Error(), `it imports "./chunk-a.js"`) {
			t.Errorf("launch of a program with %s: %v", line, err)
		}
	}
	// The same words in a string are no import.
	launch(t, NewQuickJS(), "quoting", "const help = `\nimport { x } from \"./x.js\"\n`;\n"+program+"export { help };\n", nil)
}

func TestQjsInfiniteLoopAbort(t *testing.T) {
	dir := t.TempDir()
	skillDir := filepath.Join(dir, "skill")
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatalf("mkdir skill: %v", err)
	}
	bundle := `
window.__baba = {
  form: "test/1", about: { name: "test", description: "A test" },
  view() { return { title: "Loop", facts: {}, actions: [{ name: "spin", description: "spin" }] }; },
  act(h) { if (h === "spin") { while (true) {} } return { ok: true }; },
  dump() { return {}; },
  boot() {}
};
`
	if err := os.WriteFile(filepath.Join(skillDir, "firmware.js"), []byte(bundle), 0o644); err != nil {
		t.Fatalf("write firmware.js: %v", err)
	}

	rt := NewQuickJS(WithExecTimeout(350 * time.Millisecond))
	code := builtProgram(t, skillDir)
	inst := launch(t, rt, "infloop", code, nil)
	inst.aborted("spin", 2*time.Second)
	inst.stop()

	// A fresh VM still launches cleanly after the previous context cancellation.
	next := launch(t, rt, "infloop", code, nil)
	if view := next.view("/"); view.Title != "Loop" {
		t.Fatalf("unexpected view title from fresh VM: %q", view.Title)
	}
	next.stop()
}

func TestQjsMemoryBombAbort(t *testing.T) {
	dir := t.TempDir()
	skillDir := filepath.Join(dir, "skill")
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatalf("mkdir skill: %v", err)
	}
	// Allocate until stopped (capped at 1M strings of 1KB so test can never use up the memory).
	bundle := `
window.__baba = {
  form: "test/1", about: { name: "test", description: "A test" },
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
  boot() {}
};
`
	if err := os.WriteFile(filepath.Join(skillDir, "firmware.js"), []byte(bundle), 0o644); err != nil {
		t.Fatalf("write firmware.js: %v", err)
	}

	rt := NewQuickJS(
		WithMemoryLimit(16*1024*1024),
		WithExecTimeout(5*time.Second),
	)
	inst := launch(t, rt, "membomb", builtProgram(t, skillDir), nil)
	inst.aborted("alloc", 4*time.Second)
	inst.stop()
}

// A baba that stores nothing must not grow with the traffic through it, in any direction: act payloads in, results out,
// host call params out, and host call results in.
func TestQuickJS_TrafficDoesNotGrowMemory(t *testing.T) {
	skillDir := filepath.Join(t.TempDir(), "skill")
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatalf("mkdir skill: %v", err)
	}
	bundle := `
window.__baba = {
  form: "test/1", about: { name: "test", description: "A test" },
  view() { return { title: "Echo", facts: {}, actions: [{ name: "echo", description: "echo" }] }; },
  async act(h, p, ctx) {
    const res = await window.__babaHost.exec({ command: "echo", args: [p.text] });
    return { ok: true, summary: res.stdout };
  },
  dump() { return {}; },
  boot() {}
};
`
	if err := os.WriteFile(filepath.Join(skillDir, "firmware.js"), []byte(bundle), 0o644); err != nil {
		t.Fatalf("write firmware.js: %v", err)
	}
	calls := fakeCalls(func(_ contracts.HostCallName, params json.RawMessage) (any, error) {
		var p contracts.ExecParams
		_ = json.Unmarshal(params, &p)
		return contracts.ExecResult{Stdout: p.Args[0]}, nil
	})
	// The VM is aborted past twice this limit. The traffic below is several times that.
	inst := launch(t, NewQuickJS(WithMemoryLimit(16*1024*1024)), "traffic", builtProgram(t, skillDir), calls)

	// Two-byte letters and a quote prove the text also survives the trip unchanged.
	filler := strings.Repeat("ї\"", 65_000)
	for i := range 80 {
		text := fmt.Sprintf("%d%s", i, filler)
		if res := inst.act("echo", map[string]any{"text": text}); res.Summary != text {
			t.Fatalf("round %d came back changed: got %d bytes, want %d", i, len(res.Summary), len(text))
		}
	}
}

func TestLaunchNeedsAProgram(t *testing.T) {
	_, err := NewQuickJS().Launch(context.Background(), contracts.VMSpec{Skill: contracts.DiscoveredSkill{Name: "unbuilt"}})
	if err == nil || !strings.Contains(err.Error(), "is empty") {
		t.Fatalf("launch without a program: %v", err)
	}
}

const quietProgram = `{ form: "quiet/1", about: { name: "quiet", description: "Says nothing" }, view: (route) => ({ route, title: "Late", facts: {}, actions: [] }), act: () => ({ ok: true }), dump: () => null, boot: () => {} }`

func TestLaunchReturnsWhenTheProgramIsReady(t *testing.T) {
	late := launch(t, NewQuickJS(), "late", `setTimeout(() => { window.__baba = `+quietProgram+`; }, 20);`, nil)
	if view := late.view("/"); view.Title != "Late" {
		t.Fatalf("view after a late start: %+v", view)
	}

	_, err := NewQuickJS().Launch(context.Background(), contracts.VMSpec{
		Skill: contracts.DiscoveredSkill{Name: "broken"}, Calls: fakeCalls(nil),
		Code: `window.__baba = ` + quietProgram + `; throw new Error("no luck");`,
	})
	if err == nil || !strings.Contains(err.Error(), "no luck") {
		t.Fatalf("launch of a program that throws: %v", err)
	}

	_, err = NewQuickJS().Launch(within(t, 100*time.Millisecond), contracts.VMSpec{
		Skill: contracts.DiscoveredSkill{Name: "silent"}, Calls: fakeCalls(nil), Code: `1;`,
	})
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("launch of a program that sets no window.__baba: %v", err)
	}
}

func TestLaunchNeedsAFormAndAnAboutAndDescribesThem(t *testing.T) {
	for _, form := range []string{``, `form: "",`, `form: 1,`} {
		_, err := NewQuickJS().Launch(context.Background(), contracts.VMSpec{
			Skill: contracts.DiscoveredSkill{Name: "formless"}, Calls: fakeCalls(nil), Code: `window.__baba = { ` + form + ` view() {}, boot() {} }`,
		})
		if err == nil || !strings.Contains(err.Error(), "names no form") {
			t.Fatalf("launch of a program with %q: %v", form, err)
		}
	}
	for _, about := range []string{``, `about: 1,`, `about: { name: "quiet" },`, `about: { name: "Not Usable", description: "x" },`} {
		_, err := NewQuickJS().Launch(context.Background(), contracts.VMSpec{
			Skill: contracts.DiscoveredSkill{Name: "nameless"}, Calls: fakeCalls(nil), Code: `window.__baba = { form: "x/1", ` + about + ` view() {}, boot() {} }`,
		})
		if err == nil || !strings.Contains(err.Error(), "about") {
			t.Fatalf("launch of a program with %q: %v", about, err)
		}
	}
	inst := launch(t, NewQuickJS(), "quiet", `window.__baba = `+quietProgram, nil)
	if got := inst.Describe(); got.Form != "quiet/1" || got.About.Name != "quiet" || got.About.Description != "Says nothing" {
		t.Fatalf("description = %+v", got)
	}
}

func TestProgramGetsExactlyWhatItWasAsked(t *testing.T) {
	inst := launch(t, NewQuickJS(), "echo", `
		const seen = [];
		window.__baba = {
			form: "test/1", about: { name: "test", description: "A test" },
			view(route) { return { route, title: "Seen", facts: { seen }, actions: [] }; },
			act(...args) { seen.push(args.map((arg) => arg === undefined ? "undefined" : JSON.stringify(arg)).join(" ")); return { ok: true }; },
			dump() { return undefined; },
			boot(found) { seen.push("boot " + JSON.stringify(found)); },
			birth({ seed, taken }) { return { name: seed + taken.length }; },
		};
	`, nil)
	inst.boot(nil)
	inst.act("bare", nil)
	if _, _, err := inst.Act(within(t, 5*time.Second), "full", map[string]any{"n": 1}, "/x", nil); err != nil {
		t.Fatal(err)
	}
	inst.boot(&contracts.Found{Form: "echo/1", Version: "abc", Body: map[string]any{"n": 1}})
	want := []any{"boot null", `"bare" undefined undefined`, `"full" {"n":1} {"route":"/x"}`, `boot {"form":"echo/1","version":"abc","body":{"n":1}}`}
	if got := inst.view("/").Facts["seen"]; !reflect.DeepEqual(got, want) {
		t.Fatalf("the program saw %v, want %v", got, want)
	}
	if state := inst.dump(); state != nil {
		t.Fatalf("dump of undefined = %v", state)
	}
	birth, rule, err := inst.Birth(within(t, 5*time.Second), contracts.BirthInput{Seed: "s", Taken: []string{"a"}})
	if err != nil || !rule || birth.Name != "s1" {
		t.Fatalf("birth = %+v, %v, %v", birth, rule, err)
	}
}

// causeCalls holds the first call until a second one came, and notes the cause of each.
type causeCalls struct {
	second chan struct{}
	mu     sync.Mutex
	causes map[string]string
}

func (c *causeCalls) Call(ctx context.Context, _ contracts.VM, _ contracts.HostCallName, params json.RawMessage, cause *contracts.CallCause) (any, error) {
	var p contracts.ExecParams
	_ = json.Unmarshal(params, &p)
	c.mu.Lock()
	c.causes[p.Command] = "none"
	if cause != nil {
		c.causes[p.Command] = cause.ID
	}
	c.mu.Unlock()
	switch p.Command {
	case "first":
		select {
		case <-c.second:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	case "second":
		close(c.second)
	}
	return contracts.ExecResult{Stdout: p.Command}, nil
}

func TestSeveralHostCallsInFlightAndTheirCauses(t *testing.T) {
	calls := &causeCalls{second: make(chan struct{}), causes: map[string]string{}}
	inst := launch(t, NewQuickJS(), "parallel", `
		const run = (command) => window.__babaHost.exec({ command });
		window.__baba = {
			form: "test/1", about: { name: "test", description: "A test" },
			view(route) { return { route, title: "Still answers", facts: {}, actions: [] }; },
			async act() {
				const both = await Promise.all([run("first"), run("second")]);
				await run("third");
				await new Promise((resolve) => setTimeout(resolve, 1));
				await run("after-timer");
				return { ok: true, summary: both.map((res) => res.stdout).join(" ") };
			},
			dump() { return null; }, boot() {},
		};
	`, calls)
	res, _, err := inst.Act(within(t, 5*time.Second), "go", nil, "", &contracts.CallCause{ID: "a-1", Actor: contracts.AuditActorAgent})
	if err != nil || res.Summary != "first second" {
		t.Fatalf("act = %+v, %v", res, err)
	}
	want := map[string]string{"first": "a-1", "second": "a-1", "third": "a-1", "after-timer": "none"}
	if !reflect.DeepEqual(calls.causes, want) {
		t.Fatalf("causes = %v, want %v", calls.causes, want)
	}
}

const clockProgram = `
	const seen = { load: Date.now(), timers: 0, watched: null };
	const read = () => ({
		now: Date.now(), made: new Date().getTime(), called: Date().slice(0, 15) === new Date().toString().slice(0, 15),
		escaped: new (new Date(0).constructor)().getTime(), sub: new (class extends Date {})().getTime(),
		performance: typeof performance === "undefined" ? null : performance.now(),
	});
	setInterval(() => { seen.timers += 1; seen.timer = Date.now(); }, 1);
	window.__baba = {
		form: "test/1", about: { name: "clock", description: "A test" },
		view(route) { return { route, title: "Clock", facts: { ...seen, ...read() }, actions: [] }; },
		async act(action) {
			const before = Date.now();
			if (action === "call") await window.__babaHost.exec({ command: "x" });
			else for (let i = 0; i < 300000; i += 1) Math.sqrt(i);
			return { ok: true, summary: before + " " + Date.now() };
		},
		dump() {
			const d = new Date(2020, 1, 2, 3);
			return [
				new Date(5).getTime(), new Date("1970-01-01T00:00:01Z").getTime(), String(new Date(undefined).getTime()),
				Date.UTC(1970, 0, 2), Date.parse("1970-01-01T00:00:02Z"), d instanceof Date, d.getMonth(), Date.name, Date.length,
				Object.keys(globalThis).includes("Date"), typeof __qjsRunStart,
			].join(" ");
		},
		boot() { seen.boot = Date.now(); },
	};`

func TestTheClockStandsBetweenMessages(t *testing.T) {
	calls := fakeCalls(func(contracts.HostCallName, json.RawMessage) (any, error) {
		began := time.Now()
		for time.Since(began) < 3*time.Millisecond { // the answer comes in a later millisecond than the call
			runtime.Gosched()
		}
		return contracts.ExecResult{}, nil
	})
	loaded := time.UnixMilli(1_000_000)
	started, err := NewQuickJS().Launch(context.Background(), contracts.VMSpec{
		ID: "vm-clock", Skill: contracts.DiscoveredSkill{Name: "clock"}, Code: clockProgram, Calls: calls, StartedAt: loaded,
	})
	if err != nil {
		t.Fatal(err)
	}
	inst := testVM{VM: started, t: t}
	t.Cleanup(inst.stop)
	before := time.Now().UnixMilli()
	inst.boot(nil)

	view, at, err := inst.View(within(t, 5*time.Second), "/", nil)
	if err != nil {
		t.Fatal(err)
	}
	given := float64(at.UnixMilli())
	for _, key := range []string{"now", "made", "escaped", "sub"} {
		if view.Facts[key] != given {
			t.Errorf("%s = %v, the program was given %v", key, view.Facts[key], given)
		}
	}
	if view.Facts["called"] != true || view.Facts["load"] != float64(loaded.UnixMilli()) || view.Facts["boot"].(float64) < float64(before) {
		t.Fatalf("facts = %v", view.Facts)
	}
	if since := view.Facts["performance"]; since != nil && since != given-float64(loaded.UnixMilli()) {
		t.Fatalf("performance.now() = %v", since)
	}

	if res, at, err := inst.Act(within(t, 5*time.Second), "work", nil, "", nil); err != nil || res.Summary != fmt.Sprintf("%d %d", at.UnixMilli(), at.UnixMilli()) {
		t.Fatalf("the clock moved inside an act given %d: %+v, %v", at.UnixMilli(), res, err)
	}
	var from, to int64
	res, at, err := inst.Act(within(t, 5*time.Second), "call", nil, "", nil)
	if _, scanErr := fmt.Sscan(res.Summary, &from, &to); err != nil || scanErr != nil || from != at.UnixMilli() || to <= from {
		t.Fatalf("the answer of a host call must bring its own time: %+v, %v", res, err)
	}

	// Timers still fire, each at its own time.
	deadline := time.Now().Add(5 * time.Second)
	for first := inst.view("/").Facts["timer"]; ; {
		facts := inst.view("/").Facts
		if facts["timers"].(float64) > 1 && facts["timer"] != first {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("no timer moved the clock: %v", facts)
		}
	}
	if got := inst.dump(); got != "5 1000 NaN 86400000 2000 true 1 Date 7 false undefined" {
		t.Fatalf("the rest of Date changed: %v", got)
	}
}

func TestChanceFollowsFromTheSeed(t *testing.T) {
	program := `
		const loaded = Math.random();
		const draws = () => [Math.random(), crypto.randomUUID(), Math.random()];
		window.__baba = {
			form: "test/1", about: { name: "chance", description: "A test" },
			view(route) { return { route, title: "Chance", facts: { loaded, draws: draws() }, actions: [] }; },
			act() { return { ok: true, summary: draws().join(" ") }; },
			dump() { let sum = 0; for (let i = 0; i < 10000; i += 1) { const x = Math.random(); if (x < 0 || x >= 1) return -1; sum += x; } return sum / 10000; },
			boot() {},
		};`
	run := func(seed string) (said []any, mean float64) {
		started, err := NewQuickJS().Launch(context.Background(), contracts.VMSpec{
			ID: "vm-" + seed, Skill: contracts.DiscoveredSkill{Name: "chance"}, Code: program, Calls: fakeCalls(nil), Seed: seed,
		})
		if err != nil {
			t.Fatal(err)
		}
		inst := testVM{VM: started, t: t}
		defer inst.stop()
		inst.boot(nil)
		first := inst.view("/").Facts
		return []any{first["loaded"], first["draws"], inst.act("go", nil).Summary, inst.view("/").Facts["draws"]}, inst.dump().(float64)
	}
	one, mean := run("seed")
	same, _ := run("seed")
	other, _ := run("other")
	if !reflect.DeepEqual(one, same) {
		t.Fatalf("one seed gave %v and %v", one, same)
	}
	if reflect.DeepEqual(one, other) || reflect.DeepEqual(one[1], one[3]) || one[0] == other[0] {
		t.Fatalf("chance repeats: %v and %v", one, other)
	}
	if mean < 0.47 || mean > 0.53 {
		t.Fatalf("the mean of many draws = %v", mean)
	}
	uuid, _ := one[1].([]any)[1].(string)
	if !regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`).MatchString(uuid) {
		t.Fatalf("not a v4 UUID: %q", uuid)
	}
}
