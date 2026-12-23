// Integration tests for the life of a baba: own code, following its blueprint, one voss at a time, names, last change, and what is left of it.
package voss

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// counterJS is a program that says which version it is. load can be replaced to make a version that refuses its state.
func counterJS(version, load string) string {
	return fmt.Sprintf(`let n = 0;
window.__baba = {
  view: (route) => ({ route, title: "Counter", facts: { n, version: %q }, actions: [{ name: "inc" }, { name: "peek" }] }),
  act: (name) => { n += 1; return { ok: true, quiet: name === "peek", summary: "now " + n }; },
  dump: () => ({ n }),
  load: (s) => { %s },
};`, version, load)
}

const loadsState = `n = s.n`

type counterBench struct {
	t    *testing.T
	home string
	dist string
	logs *syncBuffer
	opts Options
	d    *Voss
	info contracts.VossInfo
}

func newCounterBench(t *testing.T) *counterBench {
	return newCounterBenchWith(t, Options{})
}

// newCounterBenchWith starts the bench's voss with its own timing.
func newCounterBenchWith(t *testing.T, opts Options) *counterBench {
	b := &counterBench{t: t, home: t.TempDir(), logs: &syncBuffer{}, opts: opts}
	b.dist = filepath.Join(makeSkill(t, b.home, "counter", map[string]any{
		"schemaVersion": 1, "name": "counter", "version": "0.1.0", "description": "c", "entry": "./blueprint.ts", "dist": "./dist",
	}, counterJS("v1", loadsState)), "dist")
	b.d, b.info = b.start(t.TempDir())
	return b
}

// start runs one more voss. With another data folder it is a stranger to the first.
func (b *counterBench) start(dataDir string) (*Voss, contracts.VossInfo) {
	opts := b.opts
	opts.DataDir, opts.DefaultHomeDir, opts.WatchSkills, opts.LogWriter = dataDir, b.home, boolPtr(false), b.logs
	return startTestVoss(b.t, opts)
}

func (b *counterBench) open(d *Voss, id string) string {
	b.t.Helper()
	res, err := d.OpenBaba(context.Background(), contracts.ApiOpenBabaRequest{Skill: "counter", BabaID: id, HomeDir: b.home})
	if err != nil {
		b.t.Fatalf("open: %v", err)
	}
	return res.BabaID
}

func (b *counterBench) act(d *Voss, id, action string, gen int) {
	b.t.Helper()
	res, err := d.PerformAct(context.Background(), contracts.ApiActRequest{BabaID: id, Action: action, Gen: gen})
	if err != nil || !res.OK {
		b.t.Fatalf("%s at gen %d = (%+v, %v)", action, gen, res, err)
	}
}

func (b *counterBench) close(d *Voss, id string) contracts.ApiCloseBabaResponse {
	b.t.Helper()
	res, err := d.CloseBaba(context.Background(), id, contracts.ApiHomeRequest{})
	if err != nil {
		b.t.Fatalf("close: %v", err)
	}
	return res
}

// expect checks which code runs the baba and what it holds.
func (b *counterBench) expect(d *Voss, id, version string, n, gen int) {
	b.t.Helper()
	res, err := d.PerformView(context.Background(), contracts.ApiViewRequest{BabaID: id, Full: true})
	if err != nil {
		b.t.Fatalf("view: %v", err)
	}
	if got, want := fmt.Sprint(res.Result.View.Facts, res.Result.Gen), fmt.Sprintf("map[n:%d version:%s] %d", n, version, gen); got != want {
		b.t.Fatalf("baba is %s, want %s", got, want)
	}
}

func (b *counterBench) build(js string) {
	b.t.Helper()
	writeFile(b.t, filepath.Join(b.dist, "blueprint.js"), []byte(js))
}

// built builds new code and tells the voss, as its watcher would.
func (b *counterBench) built(js string) {
	b.t.Helper()
	b.build(js)
	b.d.handleWatchedDistChange(watchKey(contracts.DiscoveredSkill{Name: "counter"}))
}

func (b *counterBench) row(d *Voss, id string) *contracts.ApiBabaSummary {
	b.t.Helper()
	res, err := d.ListBabas(context.Background(), true, false)
	if err != nil {
		b.t.Fatal(err)
	}
	for _, row := range res.Babas {
		if row.BabaID == id {
			return &row
		}
	}
	return nil
}

func (b *counterBench) folder(id string) string { return stores.BabaDir(b.home, id) }

func (b *counterBench) hasFolder(id string) bool {
	_, err := os.Stat(b.folder(id))
	return err == nil
}

func (b *counterBench) claim(id string) *contracts.RuntimeClaim {
	return b.d.saves.Claim(b.home, id)
}

func (b *counterBench) get(info contracts.VossInfo, id, path string) (*http.Response, string) {
	b.t.Helper()
	res := doReq(b.t, http.MethodGet, fmt.Sprintf("http://127.0.0.1:%d%s", info.Port, path), fmt.Sprintf("counter.%s.localhost:%d", id, info.Port), nil, nil)
	return res, readBodyString(b.t, res)
}

func (b *counterBench) api(info contracts.VossInfo, method, path string, body any) (int, string) {
	b.t.Helper()
	res := doReq(b.t, method, fmt.Sprintf("http://127.0.0.1:%d%s", info.Port, path), "", map[string]string{"Authorization": "Bearer " + info.Token}, body)
	return res.StatusCode, readBodyString(b.t, res)
}

// counterPage stands in for a page that shows the counter.
type counterPage struct {
	conn   *websocket.Conn
	frames chan contracts.VossToScreen
}

func (b *counterBench) page(id string) *counterPage {
	b.t.Helper()
	res, _ := b.get(b.info, id, "/")
	ctx, cancel := context.WithCancel(context.Background())
	b.t.Cleanup(cancel)
	conn, _, err := websocket.Dial(ctx, fmt.Sprintf("ws://127.0.0.1:%d/__baba/rpc?token=%s&skill=counter&babaId=%s",
		b.info.Port, url.QueryEscape(res.Header.Get("X-Baba-Token")), id), nil)
	if err != nil {
		b.t.Fatal(err)
	}
	b.t.Cleanup(func() { _ = conn.CloseNow() })
	p := &counterPage{conn: conn, frames: make(chan contracts.VossToScreen, 64)}
	go func() {
		for {
			_, raw, err := conn.Read(ctx)
			if err != nil {
				return
			}
			var msg contracts.VossToScreen
			if json.Unmarshal(raw, &msg) == nil {
				p.frames <- msg
			}
		}
	}()
	return p
}

// act sends a person's action and returns the view that comes back.
func (p *counterPage) act(t *testing.T, action string) contracts.VossToScreen {
	t.Helper()
	p.send(t, map[string]any{"type": "act", "id": "act-" + action, "action": action})
	return p.wait(t, "act_result")
}

func (p *counterPage) send(t *testing.T, frame map[string]any) {
	t.Helper()
	raw, _ := json.Marshal(frame)
	if err := p.conn.Write(context.Background(), websocket.MessageText, raw); err != nil {
		t.Fatal(err)
	}
}

func (p *counterPage) wait(t *testing.T, kind string) contracts.VossToScreen {
	t.Helper()
	deadline := time.After(10 * time.Second)
	for {
		select {
		case frame := <-p.frames:
			if frame.Type == kind {
				return frame
			}
		case <-deadline:
			t.Fatalf("no %s frame came", kind)
		}
	}
}

func TestAwakeBabaTakesNewCodeAtOnce(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.d, "")
	b.act(b.d, id, "inc", 0)
	b.act(b.d, id, "peek", 1) // quiet, so only the running program knows it
	b.built(counterJS("v2", loadsState))
	b.expect(b.d, id, "v2", 2, 1)
}

func TestNewCodeThatRefusesTheStateIsNotTaken(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.d, "")
	b.act(b.d, id, "inc", 0)
	trials := func() int { return strings.Count(b.logs.String(), "The new code ") }

	for i, broken := range []struct{ js, says string }{
		{counterJS("v2", `throw new Error("no field m")`), "did not accept the baba's state: no field m"},
		{`throw new Error("no such module")`, "did not start"},
		{strings.Replace(counterJS("v2", loadsState), "({ route", "({ route: missing", 1), "could not show the baba"},
	} {
		b.built(broken.js)
		b.expect(b.d, id, "v1", 1, 1)
		if row := b.row(b.d, id); !strings.Contains(row.UpdateFailed, broken.says) || !strings.HasPrefix(row.UpdateFailed, "The new code ") {
			t.Fatalf("updateFailed = %q, want it to say %q", row.UpdateFailed, broken.says)
		}
		if trials() != i+1 {
			t.Fatalf("%d trials after %d broken builds", trials(), i+1)
		}
	}

	// The same code is not tried again by itself, also not by a baba that wakes, but it is when somebody asks.
	b.built(strings.Replace(counterJS("v2", loadsState), "({ route", "({ route: missing", 1))
	b.close(b.d, id)
	b.expect(b.d, id, "v1", 1, 1)
	if trials() != 3 {
		t.Fatalf("refused code was tried again: %d trials", trials())
	}
	res, err := b.d.ReloadBaba(context.Background(), id, contracts.ApiHomeRequest{})
	if err != nil || !strings.Contains(res.UpdateFailed, "could not show the baba") || trials() != 4 {
		t.Fatalf("asked reload = (%+v, %v) after %d trials", res, err, trials())
	}
	b.expect(b.d, id, "v1", 1, 1)

	b.built(counterJS("v3", loadsState))
	b.expect(b.d, id, "v3", 1, 1)
	if row := b.row(b.d, id); row.UpdateFailed != "" {
		t.Fatalf("updateFailed stayed after a good update: %q", row.UpdateFailed)
	}
}

func TestSleepingBabaTakesNewCodeWhenItWakes(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.d, "")
	b.act(b.d, id, "inc", 0)
	b.close(b.d, id)
	state, err := os.ReadFile(filepath.Join(b.folder(id), "state.json"))
	if err != nil {
		t.Fatal(err)
	}

	b.built(counterJS("v2", `throw new Error("no")`))
	b.expect(b.d, id, "v1", 1, 1)
	b.close(b.d, id)
	if after, _ := os.ReadFile(filepath.Join(b.folder(id), "state.json")); !strings.Contains(string(after), `"n": 1`) || !strings.Contains(string(state), `"n": 1`) {
		t.Fatalf("the state changed:\n%s\n%s", state, after)
	}
	b.build(counterJS("v3", loadsState))
	b.expect(b.d, id, "v3", 1, 1)
}

func TestTrialMakesNoHostCalls(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.d, "")
	b.act(b.d, id, "inc", 0)
	target := filepath.Join(b.home, "written-by-a-trial")
	b.built(strings.Replace(counterJS("v2", `n = s.n; __babaHost.exec({ command: ["touch", "`+target+`"] }).catch(() => {})`), "view: (route) =>", "view: async (route) =>", 1) + "\n// v2")
	// The running baba may run it when it takes the code. The trial, which comes first, must have been refused.
	events, err := b.d.audit.Read(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	calls := 0
	for _, event := range events {
		if event.Kind == contracts.AuditKindCall {
			calls++
		}
	}
	b.expect(b.d, id, "v2", 1, 1)
	if calls > 1 { // the load of the real start
		t.Fatalf("%d host calls were logged, so the trial made some", calls)
	}
}

func TestBabaRunsAndServesItsOwnCopy(t *testing.T) {
	b := newCounterBench(t)
	writeFile(t, filepath.Join(b.dist, "ui.js"), []byte(`// screen of v1`))
	id := b.open(b.d, "")
	b.act(b.d, id, "inc", 0)
	b.build(counterJS("v2", loadsState))
	writeFile(t, filepath.Join(b.dist, "ui.js"), []byte(`// screen of v2`))
	if _, body := b.get(b.info, id, "/ui.js"); body != "// screen of v1" {
		t.Fatalf("the page got a screen for code the baba does not run: %q", body)
	}
	b.close(b.d, id)

	if err := os.RemoveAll(filepath.Join(b.home, "skills")); err != nil {
		t.Fatal(err)
	}
	b.d.invalidateSkillRegistryCache()
	b.expect(b.d, id, "v1", 1, 1)
	if res, _ := b.get(b.info, id, "/"); res.StatusCode != 200 {
		t.Fatalf("page of a baba whose blueprint is gone = %d", res.StatusCode)
	}
	if res, body := b.get(b.info, id, "/blueprint.js"); res.StatusCode != http.StatusNotFound || strings.Contains(body, "__baba") {
		t.Fatalf("the page got the program, which only the voss runs: %d\n%s", res.StatusCode, body)
	}
}

func TestShownBabaReloadsOnlyForCodeThatWorks(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.d, "")
	b.act(b.d, id, "inc", 0)
	page := b.page(id)
	if frame := page.wait(t, "screen"); frame.Gen != 1 {
		t.Fatalf("screen %+v", frame)
	}
	b.built(counterJS("v2", `throw new Error("no")`))
	page.send(t, map[string]any{"type": "view", "id": "v1", "route": "/"})
	for answered := false; !answered; {
		select {
		case frame := <-page.frames:
			if frame.Type == "reload" {
				t.Fatal("the page reloaded for code that does not work")
			}
			answered = frame.Type == "view_result"
		case <-time.After(10 * time.Second):
			t.Fatal("no view came")
		}
	}
	b.built(counterJS("v3", loadsState))
	page.wait(t, "reload")
	b.expect(b.d, id, "v3", 1, 1)
	// The tab stayed connected through the restart, and shows the new code's baba.
	if frame := page.act(t, "inc"); frame.View == nil || fmt.Sprint(frame.View.Facts) != "map[n:2 version:v3]" || frame.Gen != 2 {
		t.Fatalf("after the restart the tab got %+v", frame)
	}
	if b.d.BabaStatus(id) != contracts.BabaShown {
		t.Fatalf("status = %s", b.d.BabaStatus(id))
	}
}

func TestScreensShowOneRunningBaba(t *testing.T) {
	b := newCounterBenchWith(t, Options{ScreenGrace: 20 * time.Millisecond})
	id := b.open(b.d, "")
	b.act(b.d, id, "inc", 0)
	b.act(b.d, id, "inc", 1)

	first := b.page(id)
	if frame := first.wait(t, "screen"); frame.Gen != 2 {
		t.Fatalf("the tab did not join the baba as it is: %+v", frame)
	}
	if b.d.BabaStatus(id) != contracts.BabaShown {
		t.Fatalf("status with a tab = %s", b.d.BabaStatus(id))
	}
	if notices := fmt.Sprint(b.d.babas.PeekNotices()); !strings.Contains(notices, "opened_by_person") {
		t.Fatalf("the agent was not told that a person opened it: %s", notices)
	}
	second := b.page(id)
	second.wait(t, "screen")

	// A person's action runs in the same program the agent uses, and every other tab is told.
	if frame := first.act(t, "inc"); frame.Gen != 3 || fmt.Sprint(frame.View.Facts) != "map[n:3 version:v1]" {
		t.Fatalf("person's action: %+v", frame)
	}
	if frame := second.wait(t, "view_push"); frame.Gen != 3 || fmt.Sprint(frame.View.Facts) != "map[n:3 version:v1]" {
		t.Fatalf("the other tab was shown %+v", frame)
	}
	b.act(b.d, id, "inc", 3)
	for _, page := range []*counterPage{first, second} {
		if frame := page.wait(t, "view_push"); frame.Gen != 4 {
			t.Fatalf("after the agent's action a tab was shown %+v", frame)
		}
	}

	// Tabs leave, and the baba runs on.
	_ = first.conn.Close(websocket.StatusNormalClosure, "left")
	_ = second.conn.Close(websocket.StatusNormalClosure, "left")
	pollUntil(t, 10*time.Second, 5*time.Millisecond, "the baba to be on no screen", func() bool {
		return b.d.BabaStatus(id) == contracts.BabaAwake
	})
	if notices := fmt.Sprint(b.d.babas.PeekNotices()); !strings.Contains(notices, "closed_by_person") {
		t.Fatalf("the agent was not told that the person left: %s", notices)
	}
	b.expect(b.d, id, "v1", 4, 4)
}

func TestUnusedBabaFallsAsleep(t *testing.T) {
	b := newCounterBenchWith(t, Options{RestAfter: 150 * time.Millisecond, ScreenGrace: 20 * time.Millisecond})
	id := b.open(b.d, "")
	b.act(b.d, id, "inc", 0)
	b.act(b.d, id, "peek", 1)
	page := b.page(id)
	page.wait(t, "screen")
	slot := b.d.getSlot(id)
	pollUntil(t, 10*time.Second, 10*time.Millisecond, "the rest time to pass twice", func() bool {
		return slot.unusedFor() > 300*time.Millisecond
	})
	if b.d.BabaStatus(id) != contracts.BabaShown { // a baba somebody looks at stays awake
		t.Fatalf("a shown baba fell asleep: %s", b.d.BabaStatus(id))
	}
	_ = page.conn.Close(websocket.StatusNormalClosure, "left")
	pollUntil(t, 10*time.Second, 10*time.Millisecond, "the baba to fall asleep, closed and unclaimed", func() bool {
		_, open := b.d.getOpenBaba(id)
		return b.d.BabaStatus(id) == contracts.BabaAsleep && !open && b.claim(id) == nil
	})
	if saved := b.saved(id); saved == nil || saved.Gen != 1 || fmt.Sprint(saved.State) != "map[n:2]" {
		t.Fatalf("it fell asleep without its quiet change: %+v", saved)
	}
	b.expect(b.d, id, "v1", 2, 1)
}

func TestSecondVossDoesNotRunAClaimedBaba(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.d, "")
	b.act(b.d, id, "inc", 0)
	other, info := b.start(t.TempDir())

	if row := b.row(other, id); row == nil || !row.RunsElsewhere || row.Gen != 1 || row.Status != contracts.BabaAsleep {
		t.Fatalf("listed as %+v", row)
	}
	if row := b.row(b.d, id); row.RunsElsewhere {
		t.Fatal("the voss that runs it calls it elsewhere")
	}
	sentence := fmt.Sprintf("runs in another voss on this computer (http://localhost:%d/)", b.info.Port)
	for _, req := range []struct {
		method, path string
		body         any
	}{
		{"POST", "/__api/babas", map[string]any{"skill": "counter", "babaId": id}},
		{"POST", "/__api/view", map[string]any{"babaId": id}},
		{"POST", "/__api/act", map[string]any{"babaId": id, "action": "inc", "gen": 1}},
		{"POST", "/__api/babas/" + id + "/reload", nil},
		{"POST", "/__api/babas/" + id + "/rename", map[string]any{"name": "x"}},
		{"POST", "/__api/babas/" + id + "/reset", nil},
		{"DELETE", "/__api/babas/" + id, nil},
	} {
		if status, body := b.api(info, req.method, req.path, req.body); status != http.StatusLocked || !strings.Contains(body, sentence) || !strings.Contains(body, "E_RUNS_ELSEWHERE") {
			t.Fatalf("%s %s = %d %s", req.method, req.path, status, body)
		}
	}
	if res, body := b.get(info, id, "/"); res.StatusCode != http.StatusLocked || !strings.Contains(body, sentence) || !strings.Contains(body, "E_RUNS_ELSEWHERE") {
		t.Fatalf("page = %d %s", res.StatusCode, body)
	}
	status, body := b.api(info, "POST", "/__api/batch", map[string]any{"babaId": id, "steps": []map[string]any{{"kind": "view", "babaId": id}}})
	var batch contracts.ApiBatchResponse
	if err := json.Unmarshal([]byte(body), &batch); err != nil || len(batch.Results) != 1 || batch.Results[0].Status != http.StatusLocked {
		t.Fatalf("batch = %d %s", status, body)
	}
	b.close(other, id) // takes it off the other voss's list only
	b.act(b.d, id, "inc", 1)

	b.close(b.d, id)
	b.expect(other, id, "v1", 2, 2)
	if _, err := b.d.PerformView(context.Background(), contracts.ApiViewRequest{BabaID: id}); err == nil || !strings.Contains(err.Error(), "another voss") {
		t.Fatalf("the first voss took it back: %v", err)
	}
	b.act(other, id, "inc", 2)
	b.close(other, id)
	b.expect(b.d, id, "v1", 3, 3)
}

func TestClaimOfAVossThatIsGoneIsFree(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.d, "")
	b.act(b.d, id, "inc", 0)
	b.close(b.d, id)

	ended := exec.Command("true")
	if err := ended.Run(); err != nil {
		t.Skip("no process to end here")
	}
	for name, claim := range map[string]contracts.RuntimeClaim{
		"its process ended":                 {PID: ended.Process.Pid, StartedAt: "2026-01-01T00:00:00.000Z", Port: b.info.Port},
		"its process id is another program": {PID: os.Getpid(), StartedAt: "2026-01-01T00:00:00.000Z", Port: 1},
		"its port is another voss":          {PID: os.Getpid(), StartedAt: "2026-01-01T00:00:00.000Z", Port: b.info.Port},
	} {
		if err := b.d.saves.SetClaim(b.home, id, &claim); err != nil {
			t.Fatal(err)
		}
		if row := b.row(b.d, id); row.RunsElsewhere {
			t.Fatalf("%s: still counted as running", name)
		}
		b.expect(b.d, id, "v1", 1, 1)
		if now := b.claim(id); now == nil || *now != b.d.ownClaim() {
			t.Fatalf("%s: claim = %+v", name, now)
		}
		b.close(b.d, id)
		if now := b.claim(id); now != nil {
			t.Fatalf("%s: claim %+v stayed after closing", name, now)
		}
	}
}

func TestRename(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.d, "")
	path := "/__api/babas/" + id + "/rename"
	if status, body := b.api(b.info, "POST", path, map[string]any{"name": "  Q3\n numbers "}); status != 200 || body != `{"ok":true,"babaId":"`+id+`","name":"Q3 numbers"}` {
		t.Fatalf("rename = %d %s", status, body)
	}
	b.expect(b.d, id, "v1", 0, 0)
	if res := b.close(b.d, id); !res.Saved { // a name is a change
		t.Fatalf("closed %+v", res)
	}
	if row := b.row(b.d, id); row == nil || row.Name != "Q3 numbers" || row.Title != "Counter" || !row.Saved {
		t.Fatalf("listed as %+v", row)
	}

	b.act(b.d, id, "inc", 0)
	if _, err := b.d.ResetBaba(context.Background(), id, contracts.ApiHomeRequest{}); err != nil {
		t.Fatal(err)
	}
	if row := b.row(b.d, id); row.Name != "Q3 numbers" {
		t.Fatalf("a reset took the name: %+v", row)
	}
	b.close(b.d, id)

	if _, err := b.d.RenameBaba(context.Background(), id, contracts.ApiRenameBabaRequest{}); err != nil {
		t.Fatal(err)
	}
	if row := b.row(b.d, id); row.Name == "" || row.Name == "Q3 numbers" || row.Gen != 2 {
		t.Fatalf("after giving the name back: %+v", row)
	}
	if status, _ := b.api(b.info, "POST", path, map[string]any{"name": strings.Repeat("x", 81)}); status == 200 {
		t.Fatal("a name of any length was taken")
	}
}

func TestAddress(t *testing.T) {
	b := newCounterBench(t)
	ctx := context.Background()
	one, two := b.open(b.d, ""), b.open(b.d, "")
	name := func(id, name string) {
		t.Helper()
		if _, err := b.d.RenameBaba(ctx, id, contracts.ApiRenameBabaRequest{Name: name}); err != nil {
			t.Fatal(err)
		}
	}
	name(one, "Q3 numbers")
	address := b.row(b.d, one).Address
	parts := strings.Split(address, "/")
	if len(parts) != 3 || parts[0] != vossAddress() || parts[2] != "q3-numbers" {
		t.Fatalf("address = %q", address)
	}
	home := parts[1]
	for _, target := range []string{"q3-numbers", "Q3 Numbers", home + "/q3-numbers", address, home + "/" + one, one} {
		if id, err := b.d.BabaAt(ctx, target, b.home); id != one || err != nil {
			t.Errorf("BabaAt(%q) = (%q, %v), want %s", target, id, err, one)
		}
	}
	if id, err := b.d.BabaAt(ctx, "counter", b.home); id != "" || err != nil {
		t.Errorf("a skill name = (%q, %v), want nothing", id, err)
	}
	for _, target := range []string{"elsewhere/" + home + "/q3-numbers", "nowhere/q3-numbers", home + "/nobody", "a/b/c/d"} {
		if id, err := b.d.BabaAt(ctx, target, b.home); err == nil {
			t.Errorf("BabaAt(%q) = %q, want an error", target, id)
		}
	}
	if status, body := b.api(b.info, "GET", "/__api/address?target="+url.QueryEscape(address), nil); status != 200 || body != `{"babaId":"`+one+`"}` {
		t.Fatalf("GET address = %d %s", status, body)
	}

	// Two babas of one home with one name go by their ids, and the name alone names neither.
	name(two, "q3  NUMBERS")
	if got, want := b.row(b.d, two).Address, parts[0]+"/"+home+"/"+two; got != want {
		t.Fatalf("address of a shared name = %q, want %q", got, want)
	}
	if _, err := b.d.BabaAt(ctx, "q3-numbers", b.home); err == nil || !strings.Contains(err.Error(), one) || !strings.Contains(err.Error(), two) {
		t.Fatalf("a shared name = %v, want both ids", err)
	}
}

func TestAddressOfAWorktree(t *testing.T) {
	b := newCounterBench(t)
	ctx := context.Background()
	// The home becomes a worktree of a repository "Shop" on the branch feat/hud.
	gitDir := filepath.Join(t.TempDir(), "Shop", ".git", "worktrees", "hud")
	if err := os.MkdirAll(gitDir, 0o755); err != nil {
		t.Fatal(err)
	}
	write := func(path, text string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(gitDir, "HEAD"), "ref: refs/heads/feat/hud\n")
	write(filepath.Join(b.home, ".git"), "gitdir: "+gitDir+"\n")

	id := b.open(b.d, "")
	if _, err := b.d.RenameBaba(ctx, id, contracts.ApiRenameBabaRequest{Name: "Foru"}); err != nil {
		t.Fatal(err)
	}
	want := vossAddress() + "/shop@feat-hud/foru"
	if got := b.row(b.d, id).Address; got != want {
		t.Fatalf("address = %q, want %q", got, want)
	}
	homes, err := b.d.ListHomes(ctx)
	if err != nil || len(homes.Homes) != 1 || homes.Homes[0].Address != vossAddress()+"/shop@feat-hud" {
		t.Fatalf("homes = %+v, %v", homes.Homes, err)
	}
	// The slug of the home leads to it too, as before.
	for _, target := range []string{want, "shop@feat-hud/foru", "Shop@feat-hud/Foru", homes.Homes[0].Slug + "/foru"} {
		if got, err := b.d.BabaAt(ctx, target, ""); got != id || err != nil {
			t.Errorf("BabaAt(%q) = (%q, %v), want %s", target, got, err, id)
		}
	}
}

func TestLastChangeOfAgentAndPerson(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.d, "")
	expect := func(when, want string) {
		t.Helper()
		got := "none"
		if c := b.row(b.d, id).Change; c != nil {
			got = fmt.Sprintf("%s %s %s", c.By, c.Action, c.Summary)
			if _, err := time.Parse(time.RFC3339, c.At); err != nil {
				t.Fatalf("%s: at %q", when, c.At)
			}
		}
		if got != want {
			t.Fatalf("%s: last change is %q, want %q", when, got, want)
		}
	}
	b.act(b.d, id, "peek", 0)
	expect("after a quiet action", "none")
	b.act(b.d, id, "inc", 0)
	expect("after an agent's action", "agent inc now 2")

	b.page(id).act(t, "add")
	expect("after a person's action", "person add now 3")
	b.close(b.d, id)
	expect("while it sleeps", "person add now 3")
	if _, err := b.d.ResetBaba(context.Background(), id, contracts.ApiHomeRequest{}); err != nil {
		t.Fatal(err)
	}
	expect("after a reset", "none")
	if _, err := b.d.UndoReset(context.Background(), id, contracts.ApiHomeRequest{}); err != nil {
		t.Fatal(err)
	}
	expect("after the undo", "person add now 3")
}

func TestUnchangedBabaLeavesNothing(t *testing.T) {
	b := newCounterBenchWith(t, Options{RestAfter: 50 * time.Millisecond, ScreenGrace: 20 * time.Millisecond})
	gone := func(when string) {
		t.Helper()
		pollUntil(t, 10*time.Second, 10*time.Millisecond, "nothing left "+when, func() bool {
			_, err := os.Stat(filepath.Join(b.home, ".baba"))
			return os.IsNotExist(err)
		})
	}

	id := b.open(b.d, "")
	b.act(b.d, id, "peek", 0)
	if !b.hasFolder(id) {
		t.Fatal("an awake baba has no folder")
	}
	if res := b.close(b.d, id); res.Saved || b.row(b.d, id) != nil {
		t.Fatalf("closed %+v, listed %+v", res, b.row(b.d, id))
	}
	gone("after closing")

	if res, _ := b.get(b.info, "counter-left", "/"); res.StatusCode != 200 {
		t.Fatalf("page = %d", res.StatusCode)
	}
	gone("after a page that never connected")

	page := b.page("counter-page")
	if frame := page.act(t, "peek"); fmt.Sprint(frame.View.Facts) != "map[n:1 version:v1]" {
		t.Fatalf("quiet action: %+v", frame)
	}
	_ = page.conn.Close(websocket.StatusNormalClosure, "left")
	gone("after a person left")

	// A voss that crashed leaves a folder, and the next start clears it.
	id = b.open(b.d, "counter-crash")
	if err := os.CopyFS(filepath.Join(b.home, "copy"), os.DirFS(b.folder(id))); err != nil {
		t.Fatal(err)
	}
	b.close(b.d, id)
	if err := os.MkdirAll(filepath.Dir(b.folder(id)), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(filepath.Join(b.home, "copy"), b.folder(id)); err != nil {
		t.Fatal(err)
	}
	if err := b.d.saves.SetClaim(b.home, id, &contracts.RuntimeClaim{PID: 1 << 30, Port: 1}); err != nil {
		t.Fatal(err)
	}
	b.start(t.TempDir())
	gone("after a crash and a new start")
}

func TestReloadedPageShowsTheSameBaba(t *testing.T) {
	b := newCounterBench(t)
	first := b.page("counter-1")
	first.act(t, "peek")
	_ = first.conn.Close(websocket.StatusNormalClosure, "reload")
	again := b.page("counter-1")
	again.send(t, map[string]any{"type": "view", "id": "v1", "route": "/"})
	if frame := again.wait(t, "view_result"); frame.View == nil || fmt.Sprint(frame.View.Facts) != "map[n:1 version:v1]" {
		t.Fatalf("after a page reload the baba shows %+v", frame.View)
	}
}

func TestBabaMovesWithItsHome(t *testing.T) {
	b := newCounterBench(t)
	root, dataDir := t.TempDir(), t.TempDir()
	before, after := filepath.Join(root, "before"), filepath.Join(root, "after")
	if err := os.CopyFS(before, os.DirFS(b.home)); err != nil {
		t.Fatal(err)
	}
	b.home = before
	d, _ := b.start(dataDir)
	id := b.open(d, "")
	b.act(d, id, "inc", 0)
	b.close(d, id)
	if err := os.Rename(before, after); err != nil {
		t.Fatal(err)
	}

	if _, err := d.AddHome(context.Background(), contracts.ApiAddHomeRequest{Path: after}); err != nil {
		t.Fatal(err)
	}
	if row := b.row(d, id); row == nil || row.HomeDir != after {
		t.Fatalf("listed as %+v", row)
	}
	b.expect(d, id, "v1", 1, 1)
	b.act(d, id, "inc", 1)
	if _, err := os.Stat(before); !os.IsNotExist(err) {
		t.Fatal("the old home came back")
	}
	if row := b.row(d, id); row.HomeDir != after || row.Gen != 2 {
		t.Fatalf("after a change in the new place: %+v", row)
	}
}

func TestCopiedBabaRunsWithoutItsSkill(t *testing.T) {
	b := newCounterBench(t)
	d, _ := b.start(t.TempDir())
	id := b.open(d, "")
	b.act(d, id, "inc", 0)
	b.close(d, id)
	elsewhere := t.TempDir()
	if err := os.CopyFS(filepath.Join(elsewhere, ".baba"), os.DirFS(filepath.Join(b.home, ".baba"))); err != nil {
		t.Fatal(err)
	}

	d.meetHome(context.Background(), elsewhere)
	all, err := d.ListBabas(context.Background(), true, false)
	if err != nil {
		t.Fatal(err)
	}
	copies := babasIn(all.Babas, elsewhere)
	if len(copies) != 1 || copies[0].BabaID == id {
		t.Fatalf("the copied home lists %+v", copies)
	}
	b.act(d, copies[0].BabaID, "inc", 1)
	b.expect(d, copies[0].BabaID, "v1", 2, 2)
	b.expect(d, id, "v1", 1, 1)
}

// fullDisk is a store that cannot save while full is set.
type fullDisk struct {
	contracts.BabaStore
	full atomic.Bool
}

func (s *fullDisk) Save(ctx context.Context, saved contracts.SavedBaba) error {
	if s.full.Load() {
		return errors.New("no space left")
	}
	return s.BabaStore.Save(ctx, saved)
}

func TestAPersonsActionIsNotAcknowledgedUnsaved(t *testing.T) {
	b := newCounterBench(t)
	disk := &fullDisk{BabaStore: b.d.saves}
	b.d.saves = disk
	page := b.page(b.open(b.d, ""))

	disk.full.Store(true)
	page.send(t, map[string]any{"type": "act", "id": "a1", "action": "inc"})
	for answered := false; !answered; {
		select {
		case frame := <-page.frames:
			if frame.Type == "act_result" {
				t.Fatalf("an unsaved action was acknowledged: %+v", frame)
			}
			if answered = frame.Type == "error"; answered && (frame.ID != "a1" || frame.Error == nil || !strings.Contains(frame.Error.Message, "The change was not saved: no space left")) {
				t.Fatalf("answered with %+v %+v", frame, frame.Error)
			}
		case <-time.After(10 * time.Second):
			t.Fatal("no answer came")
		}
	}

	disk.full.Store(false)
	if frame := page.act(t, "inc"); frame.Result == nil || !frame.Result.OK {
		t.Fatalf("with space again: %+v", frame)
	}
}

func TestAScreenCannotMakeHostCalls(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.d, "")
	page := b.page(id)
	target := filepath.Join(b.home, "written-by-a-screen")
	page.send(t, map[string]any{"type": "call", "id": "c1", "method": "exec", "params": map[string]any{"command": []string{"touch", target}}})
	if frame := page.wait(t, "error"); frame.ID != "c1" || frame.Error == nil || frame.Error.Code != contracts.E_INVALID_REQUEST {
		t.Fatalf("answered with %+v %+v", frame, frame.Error)
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatal("the screen's host call ran")
	}
	events, err := b.d.audit.Read(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	for _, event := range events {
		if event.Kind == contracts.AuditKindCall {
			t.Fatalf("the screen's host call was taken: %+v", event)
		}
	}
	page.act(t, "inc") // the screen still works
}

// stuckRunner starts no program: the VM of a baba stays in its start until the voss gives up on it.
type stuckRunner struct{ ended chan error }

func (stuckRunner) Name() string { return "stuck" }

func (r stuckRunner) Launch(ctx context.Context, spec contracts.VMSpec) (contracts.VM, error) {
	if strings.HasPrefix(spec.ID, "trial-") {
		return nil, errors.New("no trials here")
	}
	<-ctx.Done()
	r.ended <- ctx.Err()
	return nil, ctx.Err()
}

func TestClosingEndsAStartThatIsStuck(t *testing.T) {
	home := t.TempDir()
	makeSkill(t, home, "stuck", map[string]any{
		"schemaVersion": 1, "name": "stuck", "version": "0.1.0", "description": "Stuck",
		"entry": "./blueprint.ts", "dist": "./dist",
	}, "1;")
	runner := stuckRunner{ended: make(chan error, 1)}
	d, _ := startTestVoss(t, Options{DefaultHomeDir: home, WatchSkills: boolPtr(false), VMRunner: runner})

	opened := make(chan error, 1)
	go func() {
		_, err := d.OpenBaba(context.Background(), contracts.ApiOpenBabaRequest{Skill: "stuck", BabaID: "stuck-1", HomeDir: home})
		opened <- err
	}()
	pollUntil(t, 5*time.Second, 5*time.Millisecond, "the start of the VM", func() bool {
		return d.BabaStatus("stuck-1") == contracts.BabaAwake
	})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := d.CloseBaba(ctx, "stuck-1", contracts.ApiHomeRequest{HomeDir: home}); err != nil {
		t.Fatalf("close while the VM starts: %v", err)
	}
	if err := <-opened; err == nil {
		t.Fatal("a baba opened though it was closed while it started")
	}
	if err := <-runner.ended; !errors.Is(err, context.Canceled) {
		t.Fatalf("the start ended with %v", err)
	}
}
