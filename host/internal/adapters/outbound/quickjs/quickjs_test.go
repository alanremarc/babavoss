// Tests of whole programs in real VMs: what they are asked, what they may call, and how they are stopped.
package quickjs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// fakeCalls answers the host calls of a program.
type fakeCalls func(ctx context.Context, name domain.HostCallName, params json.RawMessage, cause ports.CallCause) (any, error)

func (f fakeCalls) Call(ctx context.Context, _ ports.VM, name domain.HostCallName, params json.RawMessage, cause ports.CallCause) (any, error) {
	return f(ctx, name, params, cause)
}

// program is a program.js whose parts can be replaced. members replace its members, and before runs ahead of it.
func program(before, members string) string {
	return before + `
		window.__babavossProgram = Object.assign({
			schemas: ["test/1"],
			about: { name: "test", description: "A test" },
			boot() {},
			view(route) { return { route, title: "Test", facts: {}, actions: [] } },
			act() { return { ok: true } },
			dump() { return null },
		}, {` + members + `});`
}

type testVM struct {
	ports.VM
	t *testing.T
}

func within(t *testing.T, limit time.Duration) context.Context {
	ctx, cancel := context.WithTimeout(context.Background(), limit)
	t.Cleanup(cancel)
	return ctx
}

func launchSpec(t *testing.T, runner *Runner, spec ports.VMSpec) testVM {
	t.Helper()
	started, err := runner.Launch(within(t, 60*time.Second), spec)
	if err != nil {
		t.Fatalf("launch: %v", err)
	}
	t.Cleanup(func() {
		if err := started.Stop(within(t, 10*time.Second)); err != nil {
			t.Errorf("stop: %v", err)
		}
	})
	return testVM{VM: started, t: t}
}

func launch(t *testing.T, runner *Runner, code string, calls fakeCalls) testVM {
	t.Helper()
	spec := ports.VMSpec{SessionID: "s1", Skill: "test", Code: code, StartedAt: time.UnixMilli(1000)}
	if calls != nil {
		spec.Calls = calls
	}
	return launchSpec(t, runner, spec)
}

func turnAt(ms int64) ports.VMTurn { return ports.VMTurn{At: time.UnixMilli(ms)} }

func (v testVM) boot(found *domain.BootFound) {
	v.t.Helper()
	if err := v.Boot(within(v.t, 20*time.Second), turnAt(2000), found); err != nil {
		v.t.Fatalf("boot: %v", err)
	}
}

func (v testVM) view(route string) domain.SessionView {
	v.t.Helper()
	view, err := v.View(within(v.t, 20*time.Second), turnAt(3000), route)
	if err != nil {
		v.t.Fatalf("view: %v", err)
	}
	return view
}

func (v testVM) act(action string, payload any) domain.ActResult {
	v.t.Helper()
	result, err := v.Act(within(v.t, 20*time.Second), turnAt(4000), action, payload, "")
	if err != nil {
		v.t.Fatalf("act %s: %v", action, err)
	}
	return result
}

func (v testVM) dump() string {
	v.t.Helper()
	state, err := v.Dump(within(v.t, 20*time.Second))
	if err != nil {
		v.t.Fatalf("dump: %v", err)
	}
	return string(state)
}

// wantCode checks that err is a domain.Error with a code, whose message holds every part.
func wantCode(t *testing.T, err error, code domain.ErrorCode, parts ...string) {
	t.Helper()
	var failure *domain.Error
	if !errors.As(err, &failure) || failure.Code != code {
		t.Fatalf("error = %v, want %s", err, code)
	}
	for _, part := range parts {
		if !strings.Contains(failure.Message, part) {
			t.Fatalf("message %q does not hold %q", failure.Message, part)
		}
	}
}

const notesProgram = `
	let state = { notes: [] };
	window.__babavossProgram = {
		schemas: ["notes/1", "notes/2"],
		about: {
			name: "notes", description: "Keeps notes", source: "github:o/r/skills/notes",
			paths: { read: ["docs/**"] }, calls: [{ call: "host.fs.read", label: "read a note", sensitive: true }],
		},
		boot(found) {
			if (!found) return;
			if (found.state === "broken") throw new Error("the state is not mine");
			state = found.schema === "notes/1" ? { notes: found.state } : found.state;
		},
		view(route) {
			return {
				route, title: "Notes", facts: { notes: state.notes }, links: ["/all"], text: "ignored".length ? undefined : 0,
				actions: [{ name: "add", description: "Add a note", params: { text: { type: "string", required: true } } }],
			};
		},
		async text(view) { return [{ key: "notes", text: view.facts.notes.join(", "), actions: ["add"] }] },
		act(action, payload, context) {
			if (action !== "add" || !payload?.text) return { ok: false, status: 422, reason: "text is missing" };
			state.notes.push(payload.text);
			return { ok: true, summary: "added " + payload.text, route: context?.route };
		},
		dump() { return state },
	};`

func TestAProgramFromLaunchToDump(t *testing.T) {
	v := launch(t, NewRunner(), notesProgram, nil)
	said := v.Describe()
	if !slices.Equal(said.Schemas, []string{"notes/1", "notes/2"}) || said.About.Name != "notes" ||
		said.About.Source != "github:o/r/skills/notes" || !said.About.Calls[0].Sensitive || said.About.Paths.Read[0] != "docs/**" {
		t.Fatalf("description = %+v", said)
	}

	v.boot(&domain.BootFound{Schema: "notes/1", Hash: "abc", State: json.RawMessage(`["ї \"old\""]`)})
	result, err := v.Act(within(t, 20*time.Second), turnAt(1), "add", map[string]any{"text": "new"}, "/all")
	if want := (domain.ActResult{OK: true, Status: 200, Summary: "added new", Route: "/all"}); err != nil || result != want {
		t.Fatalf("act = %+v, %v", result, err)
	}
	if got := v.act("add", nil); got.OK || got.Status != 422 || got.Reason != "text is missing" {
		t.Fatalf("refusal = %+v", got)
	}

	view := v.view("/all")
	if view.Route != "/all" || view.Title != "Notes" || view.Text != nil || view.Links[0] != "/all" ||
		!view.Actions[0].Params["text"].Required || !reflect.DeepEqual(view.Facts["notes"], []any{`ї "old"`, "new"}) {
		t.Fatalf("view = %+v", view)
	}
	parts, err := v.Text(within(t, 20*time.Second), view)
	if err != nil || !reflect.DeepEqual(parts, []domain.TextPart{{Key: "notes", Text: `ї "old", new`, Actions: []string{"add"}}}) {
		t.Fatalf("text = %+v, %v", parts, err)
	}
	if got := v.dump(); got != `{"notes":["ї \"old\"","new"]}` {
		t.Fatalf("dump = %s", got)
	}

	refusing := launch(t, NewRunner(), notesProgram, nil)
	err = refusing.Boot(within(t, 20*time.Second), turnAt(1), &domain.BootFound{Schema: "notes/2", State: json.RawMessage(`"broken"`)})
	wantCode(t, err, domain.E_PROGRAM, "boot()", "the state is not mine")
}

func TestAProgramGetsExactlyWhatItWasAsked(t *testing.T) {
	v := launch(t, NewRunner(), program(`
		const seen = [];
		const note = (...args) => { seen.push(args.map((arg) => arg === undefined ? "undefined" : JSON.stringify(arg)).join(" ")) };`, `
		boot(found) { note("boot", found) },
		act(...args) { note(...args); return { ok: true } },
		dump() { return seen },`), nil)
	v.boot(nil)
	v.boot(&domain.BootFound{Schema: "test/1", Hash: "abc", State: json.RawMessage(`{"n":1}`)})
	v.act("bare", nil)
	v.act("falsy", 0)
	if _, err := v.Act(within(t, 20*time.Second), turnAt(1), "full", json.RawMessage(`{"n":1}`), "/x"); err != nil {
		t.Fatal(err)
	}
	want, _ := json.Marshal([]string{
		`"boot" null`, `"boot" {"schema":"test/1","hash":"abc","state":{"n":1}}`,
		`"bare" undefined undefined`, `"falsy" 0 undefined`, `"full" {"n":1} {"route":"/x"}`,
	})
	if got := v.dump(); got != string(want) {
		t.Fatalf("the program saw %s\nwant %s", got, want)
	}
	if parts, err := v.Text(within(t, 20*time.Second), v.view("/")); parts != nil || err != nil {
		t.Fatalf("text without text() = %v, %v", parts, err)
	}
}

func TestLaunchAndDescribeNameEveryGap(t *testing.T) {
	for name, test := range map[string]struct {
		code string
		want []string
	}{
		"empty":        {" \n", []string{"is empty"}},
		"unregistered": {`1;`, []string{"must set window.__babavossProgram"}},
		"throws":       {program("", "") + `throw new Error("no luck")`, []string{"failed to load", "no luck"}},
		"syntax":       {`let = ;`, []string{"failed to load"}},
		"import":       {`import { x } from "./chunk.js";` + program("", ""), []string{`it imports "./chunk.js"`}},
		"bare":         {`window.__babavossProgram = { text: 1 }`, []string{"boot must", "view must", "act must", "dump must", "text must", "schemas must", "about must"}},
		"wrong about":  {program("", `schemas: ["a", "a"], about: { name: "Not It", description: "", paths: { read: ["/etc"] } }`), []string{"repeats", "about.name", "about.description", "about.paths.read[0]"}},
		"wrong types":  {program("", `schemas: "a", about: 1`), []string{"schemas must be a list", "about cannot be read"}},
	} {
		t.Run(name, func(t *testing.T) {
			_, err := NewRunner().Launch(within(t, 60*time.Second), ports.VMSpec{Skill: "test", Code: test.code})
			wantCode(t, err, domain.E_PROGRAM, test.want...)
			_, err = DescribeCode(within(t, 60*time.Second), "test", test.code)
			wantCode(t, err, domain.E_PROGRAM, test.want...)
		})
	}
	// An export, and the words of an import in a string, are no problem.
	exporting := program("const help = `\nimport { x } from \"./x.js\"\n`;\n", "") + "\nexport { help };\n"
	if said, err := DescribeCode(within(t, 60*time.Second), "test", exporting); err != nil || said.About.Name != "test" || said.Schemas[0] != "test/1" {
		t.Fatalf("describe = %+v, %v", said, err)
	}
}

func TestLoadingMakesNoHostCalls(t *testing.T) {
	code := program(`window.__babavossHost.fs.read({ path: "a" });`, "")
	_, err := DescribeCode(within(t, 60*time.Second), "test", code)
	wantCode(t, err, domain.E_PROGRAM, "failed to load")

	called := false
	_, err = NewRunner().Launch(within(t, 60*time.Second), ports.VMSpec{Skill: "test", Code: code,
		Calls: fakeCalls(func(context.Context, domain.HostCallName, json.RawMessage, ports.CallCause) (any, error) {
			called = true
			return nil, nil
		})})
	wantCode(t, err, domain.E_PROGRAM, "host.fs.read", "while it loads")
	if called {
		t.Fatal("the call was made")
	}
	if _, err := DescribeCode(within(t, 60*time.Second), "test", program(`if ("__babavossHost" in window) throw new Error("not sealed");`, "")); err != nil {
		t.Fatal(err)
	}
}

func TestProgramFailuresAndMalformedAnswers(t *testing.T) {
	v := launch(t, NewRunner(), program("", `
		view(route) {
			if (route === "/throw") return null.x;
			if (route === "/string") throw "just words";
			if (route === "/none") return;
			if (route === "/type") return { route, title: 5 };
			if (route === "/cycle") { const a = {}; a.a = a; return a; }
			return { route, title: "Fine", facts: {}, actions: [] };
		},
		text(view) { return view.route === "/none" ? undefined : [{ key: 5 }] },
		act(action) { return action === "none" ? undefined : { ok: false, status: 200, reason: "no" } },
		dump() {},`), nil)
	ctx := within(t, 30*time.Second)
	for route, want := range map[string]string{
		"/throw": "TypeError", "/string": "just words", "/none": "must return", "/type": "title", "/cycle": "circular",
	} {
		_, err := v.View(ctx, turnAt(1), route)
		wantCode(t, err, domain.E_PROGRAM, "view()", want)
	}
	_, err := v.Text(ctx, domain.SessionView{Route: "/none"})
	wantCode(t, err, domain.E_PROGRAM, "text() must return a list")
	_, err = v.Text(ctx, domain.SessionView{Route: "/"})
	wantCode(t, err, domain.E_PROGRAM, "text()", "key")
	_, err = v.Act(ctx, turnAt(1), "none", nil, "")
	wantCode(t, err, domain.E_PROGRAM, "act() must return")
	_, err = v.Act(ctx, turnAt(1), "x", func() {}, "")
	wantCode(t, err, domain.E_INVALID)
	_, err = v.Dump(ctx)
	wantCode(t, err, domain.E_PROGRAM, "dump() must return")
	if got := v.act("refuse", nil); got.Status != 422 || got.Reason != "no" {
		t.Fatalf("refusal = %+v", got)
	}
	if v.view("/").Title != "Fine" {
		t.Fatal("a failed request must not end the VM")
	}
}

func TestHostCalls(t *testing.T) {
	var mu sync.Mutex
	var seen []string
	calls := func(_ context.Context, name domain.HostCallName, params json.RawMessage, _ ports.CallCause) (any, error) {
		mu.Lock()
		seen = append(seen, string(name)+" "+string(params))
		mu.Unlock()
		content, written := "hello", 5
		switch name {
		case domain.CallFsRead:
			if strings.Contains(string(params), "secret") {
				return nil, domain.NewError(domain.E_NOT_DECLARED, "secret is not declared")
			}
			return domain.FsReadResult{Path: "a", Content: &content}, nil
		case domain.CallFsWrite:
			return domain.FsWriteResult{Path: "a", BytesWritten: &written}, nil
		case domain.CallExec:
			return domain.ExecResult{ExitCode: 3, Stdout: "out"}, nil
		case domain.CallNet:
			return domain.NetResult{Status: 204, Headers: map[string]string{"x": "y"}}, nil
		}
		return nil, errors.New("a failure without a code")
	}
	v := launch(t, NewRunner(), program("const host = window.__babavossHost;", `
		async act(action) {
			if (action === "uncaught") await host.fs.read({ path: "secret" });
			if (action === "caught") {
				const errs = await Promise.all([host.fs.read({ path: "secret" }), host.fs.watch({ path: "b" })].map((call) => call.catch((err) => err)));
				return { ok: true, summary: errs.map((err) => (err instanceof Error) + " " + err.code + " " + err.message).join("; ") };
			}
			const read = await host.fs.read({ label: "read", path: "a" });
			const wrote = await host.fs.write({ path: "a", content: "ї" });
			const [ran, got] = await Promise.all([host.exec({ command: "ls", args: ["-l"] }), host.net({ url: "http://x" })]);
			return { ok: true, summary: [read.content, wrote.bytesWritten, ran.exitCode, ran.stdout, got.status, got.headers.x].join(" ") };
		},`), calls)
	if got := v.act("all", nil).Summary; got != "hello 5 3 out 204 y" {
		t.Fatalf("summary = %q", got)
	}
	want := []string{
		`host.exec {"command":"ls","args":["-l"]}`, `host.fs.read {"label":"read","path":"a"}`,
		`host.fs.write {"path":"a","content":"ї"}`, `host.net {"url":"http://x"}`,
	}
	mu.Lock()
	slices.Sort(seen)
	if !slices.Equal(seen, want) {
		t.Fatalf("calls = %q", seen)
	}
	mu.Unlock()
	if got := v.act("caught", nil).Summary; got != "true E_NOT_DECLARED secret is not declared; true undefined a failure without a code" {
		t.Fatalf("caught = %q", got)
	}
	_, err := v.Act(within(t, 20*time.Second), turnAt(1), "uncaught", nil, "")
	wantCode(t, err, domain.E_PROGRAM, "act()", "E_NOT_DECLARED: secret is not declared")

	off := launch(t, NewRunner(), program("", `
		act: () => window.__babavossHost.exec({ command: "ls" }).then(() => ({ ok: true }), (err) => ({ ok: true, summary: err.code })),`), nil)
	if got := off.act("x", nil).Summary; got != "E_OFF" {
		t.Fatalf("a VM without calls = %q", got)
	}
}

func TestHostCallsCarryTheirCause(t *testing.T) {
	var mu sync.Mutex
	causes := map[string]ports.CallCause{}
	calls := func(_ context.Context, _ domain.HostCallName, params json.RawMessage, cause ports.CallCause) (any, error) {
		var p domain.ExecParams
		_ = json.Unmarshal(params, &p)
		mu.Lock()
		defer mu.Unlock()
		causes[p.Command] = cause
		return domain.ExecResult{}, nil
	}
	v := launch(t, NewRunner(), program(`
		const run = (command) => window.__babavossHost.exec({ command });
		const sleep = () => new Promise((resolve) => setTimeout(resolve, 1));`, `
		async boot() { await run("boot") },
		async act() { await Promise.all([run("one"), run("two")]); await sleep(); await run("three"); return { ok: true } },
		async view(route) { for (let i = 0; i < 500; i += 1) await null; await run("view"); return { route, title: "", facts: {}, actions: [] } },`), calls)
	ctx := within(t, 20*time.Second)
	person := ports.CallCause{Actor: domain.ActorPerson, Op: "act go"}
	agent := ports.CallCause{Actor: domain.ActorAgent, Op: "view /"}
	if err := v.Boot(ctx, turnAt(1), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := v.Act(ctx, ports.VMTurn{Cause: person}, "go", nil, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := v.View(ctx, ports.VMTurn{Cause: agent}, "/"); err != nil {
		t.Fatal(err)
	}
	want := map[string]ports.CallCause{"boot": {}, "one": person, "two": person, "three": person, "view": agent}
	mu.Lock()
	defer mu.Unlock()
	if !reflect.DeepEqual(causes, want) {
		t.Fatalf("causes = %+v", causes)
	}
}

// One request at a time: an act that waits for the host is over before the next request starts.
func TestRequestsAreAnsweredInOrder(t *testing.T) {
	arrived, release := make(chan struct{}), make(chan struct{})
	calls := func(ctx context.Context, _ domain.HostCallName, _ json.RawMessage, _ ports.CallCause) (any, error) {
		arrived <- struct{}{}
		<-release
		return domain.ExecResult{Stdout: "done"}, nil
	}
	v := launch(t, NewRunner(WithTurnTimeout(300*time.Millisecond)), program("let state = 'before';", `
		async act() { state = "half"; state = (await window.__babavossHost.exec({ command: "x" })).stdout; return { ok: true } },
		dump: () => state,`), calls)

	acted := make(chan error, 1)
	go func() {
		_, err := v.Act(within(t, 20*time.Second), turnAt(1), "go", nil, "")
		acted <- err
	}()
	<-arrived

	// A caller that leaves takes its request along.
	_, err := v.View(within(t, 20*time.Millisecond), turnAt(1), "/")
	wantCode(t, err, domain.E_TIMEOUT)

	dumped := make(chan string, 1)
	go func() { dumped <- v.dump() }()
	select {
	case state := <-dumped:
		t.Fatalf("a request was answered inside another one: %s", state)
	case <-time.After(600 * time.Millisecond): // longer than the turn limit, which a host call does not use up
	}
	close(release)
	if err := <-acted; err != nil {
		t.Fatal(err)
	}
	if state := <-dumped; state != `"done"` {
		t.Fatalf("state = %s", state)
	}
}

func TestWatchEventsReachTheProgramBeforeTheNextRequest(t *testing.T) {
	var v ports.VM
	watchSeq := 0
	content := "0"
	calls := func(_ context.Context, name domain.HostCallName, params json.RawMessage, _ ports.CallCause) (any, error) {
		if name == domain.CallFsRead {
			time.Sleep(20 * time.Millisecond)
			return domain.FsReadResult{Content: &content}, nil
		}
		watchSeq++
		id := fmt.Sprintf("w-%d", watchSeq)
		// This event comes before the program knows its watch.
		v.NotifyWatch(domain.FsWatchEvent{WatchID: id, Path: "early", EventType: "change"})
		return domain.FsWatchResult{WatchID: id}, nil
	}
	launched := launch(t, NewRunner(), program("const events = []; let content = null;", `
		async act() {
			const watching = await window.__babavossHost.fs.watch({ path: "a" }, async (event) => {
				events.push(event.watchId + " " + event.path + " " + event.eventType);
				content = (await window.__babavossHost.fs.read({ path: "a" })).content;
				if (event.path === "throws") throw new Error("ignored");
			});
			await window.__babavossHost.fs.watch({ path: "silent" });
			return { ok: true, summary: Object.keys(watching) + " " + watching.watchId };
		},
		view: (route) => ({ route, title: String(content), facts: { events }, actions: [] }),`), calls)
	v = launched.VM

	if got := launched.act("watch", nil).Summary; got != "watchId w-1" {
		t.Fatalf("summary = %q", got)
	}
	launched.view("/")
	content = "1"
	v.NotifyWatch(domain.FsWatchEvent{WatchID: "w-1", Path: "a", EventType: "rename"})
	v.NotifyWatch(domain.FsWatchEvent{WatchID: "w-1", Path: "throws", EventType: "change"})
	v.NotifyWatch(domain.FsWatchEvent{WatchID: "unknown", Path: "a", EventType: "change"})
	view := launched.view("/")
	if want := []any{"w-1 early change", "w-1 a rename", "w-1 throws change"}; !reflect.DeepEqual(view.Facts["events"], want) || view.Title != "1" {
		t.Fatalf("view = %+v", view)
	}
}

func TestTheClockStandsAtTheTurn(t *testing.T) {
	v := launch(t, NewRunner(), program("const loaded = Date.now();", `
		async view(route) {
			const before = Date.now();
			await new Promise((resolve) => setTimeout(resolve, 5));
			const facts = {
				loaded, before, now: Date.now(), made: new Date().getTime(), sub: new (class extends Date {})().getTime(),
				called: Date() === new Date().toString(), escaped: new (new Date(0).constructor)().getTime(), performance: performance.now(),
				fixed: new Date(5).getTime(), parsed: Date.parse("1970-01-01T00:00:02Z"), utc: Date.UTC(1970, 0, 2),
				is: new Date(2020, 1, 2) instanceof Date, name: Date.name, length: Date.length,
			};
			return { route, title: "", facts, actions: [] };
		},`), nil)
	want := map[string]any{
		"loaded": 1000.0, "before": 3000.0, "now": 3000.0, "made": 3000.0, "sub": 3000.0, "called": true, "escaped": 3000.0,
		"performance": 2000.0, "fixed": 5.0, "parsed": 2000.0, "utc": 86400000.0, "is": true, "name": "Date", "length": 7.0,
	}
	if got := v.view("/").Facts; !reflect.DeepEqual(got, want) {
		t.Fatalf("facts = %v", got)
	}
}

func TestChanceFollowsFromTheSeed(t *testing.T) {
	code := program("const loaded = Math.random();", `
		dump() {
			const draws = Array.from({ length: 1000 }, () => Math.random());
			return { loaded, draws, uuid: crypto.randomUUID() };
		},`)
	run := func(seed string) string {
		return launchSpec(t, NewRunner(), ports.VMSpec{Skill: "test", Code: code, Seed: seed}).dump()
	}
	one, same, other := run("seed"), run("seed"), run("other")
	if one != same || one == other {
		t.Fatal("draws must follow from the seed alone")
	}
	var drawn struct {
		Draws []float64 `json:"draws"`
		UUID  string    `json:"uuid"`
	}
	if err := json.Unmarshal([]byte(one), &drawn); err != nil {
		t.Fatal(err)
	}
	sum := 0.0
	for _, draw := range drawn.Draws {
		if draw < 0 || draw >= 1 {
			t.Fatalf("draw %v is out of range", draw)
		}
		sum += draw
	}
	if mean := sum / 1000; mean < 0.45 || mean > 0.55 {
		t.Fatalf("mean = %v", mean)
	}
	if !regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`).MatchString(drawn.UUID) {
		t.Fatalf("not a v4 UUID: %q", drawn.UUID)
	}
}

func TestTimersAndTheGlobalsOfABrowser(t *testing.T) {
	v := launch(t, NewRunner(), program("", `
		async act() {
			const log = [];
			clearTimeout(setTimeout(() => log.push("cleared"), 1));
			setTimeout(() => { throw new Error("ignored") }, 0);
			await new Promise((resolve) => {
				const id = setInterval((word) => { if (log.push(word) === 3) { clearInterval(id); resolve() } }, 1, "tick");
			});
			await new Promise((resolve) => setTimeout(resolve, 10));
			const copy = structuredClone({ at: new Date(5), map: new Map([["a", [1]]]) });
			console.log("quiet");
			log.push(copy.at.getTime(), copy.map.get("a")[0], atob(btoa("hi")), window === globalThis, self === window);
			return { ok: true, summary: log.join(" ") };
		},
		dump: () => ["std", "os", "print", "process", "require", "fetch", "WebSocket", "__qjsCall", "__qjsStart", "__qjsReply"].filter((name) => globalThis[name] !== undefined),`), nil)
	if got := v.act("go", nil).Summary; got != "tick tick tick 5 1 hi true true" {
		t.Fatalf("summary = %q", got)
	}
	if got := v.dump(); got != "[]" {
		t.Fatalf("a program can reach %s", got)
	}
}

func TestAProgramThatDoesNotComeBackIsStopped(t *testing.T) {
	for name, body := range map[string]string{
		"loop":       `while (true) {}`,
		"microtasks": `const spin = () => Promise.resolve().then(spin); spin(); return new Promise(() => {});`,
		"nothing":    `return new Promise(() => {});`,
	} {
		t.Run(name, func(t *testing.T) {
			v := launch(t, NewRunner(WithTurnTimeout(300*time.Millisecond)), program("", `act() { `+body+` },`), nil)
			v.view("/")
			_, err := v.Act(within(t, 20*time.Second), turnAt(1), "go", nil, "")
			wantCode(t, err, domain.E_TIMEOUT)
			select {
			case <-v.Done():
			case <-time.After(5 * time.Second):
				t.Fatal("the VM still runs")
			}
			_, err = v.View(within(t, time.Second), turnAt(1), "/")
			wantCode(t, err, domain.E_TIMEOUT)
		})
	}

	runner := NewRunner()
	runner.loadTimeout = 300 * time.Millisecond
	_, err := runner.Launch(within(t, 60*time.Second), ports.VMSpec{Skill: "test", Code: `while (true) {}`})
	wantCode(t, err, domain.E_TIMEOUT, "loading")
}

func TestTimeInHostCallsIsNotTheProgramsOwn(t *testing.T) {
	const limit = 500 * time.Millisecond
	release := make(chan struct{})
	calls := func(ctx context.Context, name domain.HostCallName, _ json.RawMessage, _ ports.CallCause) (any, error) {
		var wait <-chan struct{}
		switch name {
		case domain.CallExec: // slow
			slow, cancel := context.WithTimeout(ctx, 2*limit)
			defer cancel()
			wait = slow.Done()
		case domain.CallNet: // stuck
			wait = release
		default:
			return domain.FsReadResult{}, nil
		}
		select {
		case <-wait:
		case <-ctx.Done():
		}
		return domain.ExecResult{}, nil
	}
	code := program("const host = window.__babavossHost;", `
		async act(action) {
			if (action === "slow") await Promise.all([host.exec({ command: "x" }), host.fs.read({ path: "a" })]);
			if (action === "leave") host.net({ url: "http://x" });
			if (action === "hang") await new Promise(() => {});
			while (action === "busy") {
				await host.fs.read({ path: "a" });
				for (let i = 0; i < 1e4; i += 1);
			}
			return { ok: true };
		},`)

	v := launch(t, NewRunner(WithTurnTimeout(limit)), code, calls)
	for range 2 {
		began := time.Now()
		v.act("slow", nil)
		if took := time.Since(began); took < 2*limit {
			t.Fatalf("the slow call took only %s", took)
		}
	}
	_, err := v.Act(within(t, 20*time.Second), turnAt(1), "busy", nil, "")
	wantCode(t, err, domain.E_TIMEOUT, "did not answer within")

	// A call that an earlier request left behind buys a later one no time.
	defer close(release)
	v = launch(t, NewRunner(WithTurnTimeout(limit)), code, calls)
	v.act("leave", nil)
	_, err = v.Act(within(t, 20*time.Second), turnAt(1), "hang", nil, "")
	wantCode(t, err, domain.E_TIMEOUT, "did not answer within")
}

func TestAProgramCannotHoardMemory(t *testing.T) {
	v := launch(t, NewRunner(WithMemoryLimit(16<<20)), program("const kept = [];", `
		act() { for (let i = 0; i < 1e6; i += 1) kept.push(String(i) + "x".repeat(1024)); return { ok: true } },`), nil)
	_, err := v.Act(within(t, 60*time.Second), turnAt(1), "hoard", nil, "")
	wantCode(t, err, domain.E_PROGRAM, "memory")
}

// A program that keeps nothing must not grow with the traffic through it, in any direction.
func TestTrafficDoesNotGrowMemory(t *testing.T) {
	calls := func(_ context.Context, _ domain.HostCallName, params json.RawMessage, _ ports.CallCause) (any, error) {
		var p domain.ExecParams
		_ = json.Unmarshal(params, &p)
		return domain.ExecResult{Stdout: p.Args[0]}, nil
	}
	// The traffic below is several times this limit.
	v := launch(t, NewRunner(WithMemoryLimit(16<<20)), program("", `
		async act(_, payload) {
			const res = await window.__babavossHost.exec({ command: "echo", args: [payload.text] });
			return { ok: true, summary: res.stdout };
		},`), calls)
	filler := strings.Repeat("ї\"", 65_000)
	for i := range 40 {
		text := fmt.Sprintf("%d%s", i, filler)
		if got := v.act("echo", map[string]any{"text": text}).Summary; got != text {
			t.Fatalf("round %d came back changed: %d bytes, want %d", i, len(got), len(text))
		}
	}
}

func TestStopEndsWhatIsUnderWay(t *testing.T) {
	called, left := make(chan struct{}), make(chan struct{})
	calls := func(ctx context.Context, _ domain.HostCallName, _ json.RawMessage, _ ports.CallCause) (any, error) {
		close(called)
		<-ctx.Done()
		close(left)
		return nil, ctx.Err()
	}
	v := launch(t, NewRunner(), program("", `act: () => window.__babavossHost.exec({ command: "x" }),`), calls)
	acted := make(chan error, 1)
	go func() {
		_, err := v.Act(within(t, 20*time.Second), turnAt(1), "go", nil, "")
		acted <- err
	}()
	<-called
	for range 2 {
		if err := v.Stop(within(t, 10*time.Second)); err != nil {
			t.Fatal(err)
		}
	}
	<-v.Done()
	<-left
	if err := <-acted; !errors.Is(err, errStopped) {
		t.Fatalf("act in a stopped VM: %v", err)
	}
	v.NotifyWatch(domain.FsWatchEvent{WatchID: "w-1"}) // must not block
}

func TestSeveralVMsAtOnce(t *testing.T) {
	var wg sync.WaitGroup
	for range 4 {
		wg.Go(func() {
			started, err := NewRunner().Launch(within(t, 60*time.Second), ports.VMSpec{Skill: "test", Code: program("let n = 0;", `act() { n += 1; return { ok: true, summary: String(n) } },`)})
			if err != nil {
				t.Error(err)
				return
			}
			for n := range 5 {
				if got, err := started.Act(within(t, 20*time.Second), turnAt(1), "inc", nil, ""); err != nil || got.Summary != fmt.Sprint(n+1) {
					t.Errorf("act %d = %+v, %v", n+1, got, err)
				}
			}
			if err := started.Stop(within(t, 10*time.Second)); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
}
