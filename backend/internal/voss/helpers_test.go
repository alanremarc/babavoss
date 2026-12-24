// Helpers of the tests: a voss on a throwaway folder, requests, a bench with a counter baba, and a stand-in for its page.
package voss

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/adapters/vm"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func baseURL(v *Voss) string { return fmt.Sprintf("http://127.0.0.1:%d", v.port()) }

func intPtr(v int) *int { return &v }

func boolPtr(v bool) *bool { return &v }

func writeFile(t *testing.T, path string, data []byte) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir %s: %v", filepath.Dir(path), err)
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		t.Fatalf("write %s: %v", path, err)
	}
}

// makeTool puts a tool with a screen into a folder. The firmware says its own name, which is the folder's here.
func makeTool(t *testing.T, folder, name, firmwareJS string) string {
	t.Helper()
	skillDir := filepath.Join(folder, "skills", name)
	writeFile(t, filepath.Join(skillDir, "firmware.js"), []byte(firmwareJS))
	writeFile(t, filepath.Join(skillDir, "screen", "index.html"), []byte(fmt.Sprintf(`<!doctype html>
<html>
<head><meta charset="utf-8" /><title>%s</title></head>
<body><div id="app"></div></body>
</html>
`, name)))
	return skillDir
}

func startTestVoss(t *testing.T, opts Options) (*Voss, contracts.VossInfo) {
	t.Helper()
	if opts.DataDir == "" {
		opts.DataDir = t.TempDir()
	}
	if opts.Port == nil {
		opts.Port = intPtr(0)
	}
	if opts.VMRunner == nil {
		opts.VMRunner = vm.NewQuickJS()
	}
	v := New(opts)
	info, err := v.Start(context.Background())
	if err != nil {
		t.Fatalf("voss.Start: %v", err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = v.Stop(ctx)
	})
	return v, info
}

func doReq(t *testing.T, method, rawURL string, host string, headers map[string]string, body any) *http.Response {
	t.Helper()
	var reader io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatalf("marshal request body: %v", err)
		}
		reader = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, rawURL, reader)
	if err != nil {
		t.Fatalf("new request %s %s: %v", method, rawURL, err)
	}
	if host != "" {
		req.Host = host
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	client := &http.Client{
		Timeout: 10 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("http %s %s: %v", method, rawURL, err)
	}
	return resp
}

func readBodyString(t *testing.T, resp *http.Response) string {
	t.Helper()
	defer resp.Body.Close()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read body: %v", err)
	}
	return string(data)
}

func decodeBodyJSON[T any](t *testing.T, resp *http.Response) T {
	t.Helper()
	raw := readBodyString(t, resp)
	var out T
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		t.Fatalf("decode JSON (status=%d): %v\nbody=%s", resp.StatusCode, err, raw)
	}
	return out
}

func pollUntil(t *testing.T, timeout time.Duration, interval time.Duration, desc string, cond func() bool) {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		if cond() {
			return
		}
		time.Sleep(interval)
	}
	t.Fatalf("timed out after %s waiting for: %s", timeout, desc)
}

type syncBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *syncBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *syncBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

// scopeJS is firmware called name that counts its actions.
func scopeJS(name string) string {
	return fmt.Sprintf(`
let n = 0
window.__baba = {
  form: "test/1",
  about: { name: %q, description: "Counts its actions" },
  view: () => ({ route: "/", title: "Scope", facts: { n }, actions: [{ name: "peek", description: "quiet" }] }),
  act: (name) => { n += 1; return { ok: true, quiet: name === "peek" } },
  dump: () => ({ n }),
  boot: (found) => { n = found?.body.n || 0 }
}`, name)
}

// counterJS is firmware that says which version it is. takes is what boot does with a saved state s, and can make a
// version that refuses it.
func counterJS(version, takes string) string {
	return fmt.Sprintf(`let n = 0;
window.__baba = {
  form: "test/1",
  about: { name: "counter", description: "c" },
  view: (route) => ({ route, title: "Counter", facts: { n, version: %q }, actions: [{ name: "inc" }, { name: "peek" }] }),
  act: (name) => { n += 1; return { ok: true, quiet: name === "peek", summary: "now " + n }; },
  dump: () => ({ n }),
  boot: (found) => { if (!found) return; const s = found.body; %s },
};`, version, takes)
}

const takesState = `n = s.n`

type counterBench struct {
	t      *testing.T
	folder string
	dir    string // of the counter tool
	logs   *syncBuffer
	opts   Options
	v      *Voss
	info   contracts.VossInfo
}

func newCounterBench(t *testing.T) *counterBench {
	return newCounterBenchWith(t, Options{})
}

// newCounterBenchWith starts the bench's voss with its own timing.
func newCounterBenchWith(t *testing.T, opts Options) *counterBench {
	b := &counterBench{t: t, folder: t.TempDir(), logs: &syncBuffer{}, opts: opts}
	b.dir = makeTool(t, b.folder, "counter", counterJS("v1", takesState))
	b.v, b.info = b.start(t.TempDir())
	return b
}

// start runs one more voss. With another data folder it is a stranger to the first.
func (b *counterBench) start(dataDir string) (*Voss, contracts.VossInfo) {
	opts := b.opts
	opts.DataDir, opts.DefaultFolder, opts.WatchTools, opts.LogWriter = dataDir, b.folder, boolPtr(false), b.logs
	return startTestVoss(b.t, opts)
}

// open starts a counter baba, or opens the one of an id.
func (b *counterBench) open(v *Voss, id string) string {
	b.t.Helper()
	if id == "" {
		res, err := v.newBaba(context.Background(), contracts.ApiNewBabaRequest{Tool: "counter", Folder: b.folder})
		if err != nil {
			b.t.Fatalf("new: %v", err)
		}
		return res.BabaID
	}
	res, err := v.openBaba(context.Background(), id)
	if err != nil {
		b.t.Fatalf("open: %v", err)
	}
	return res.BabaID
}

func (b *counterBench) act(v *Voss, id, action string, gen int) {
	b.t.Helper()
	res, err := v.actForAgent(context.Background(), contracts.ApiActRequest{BabaID: id, Action: action, Gen: gen})
	if err != nil || !res.OK {
		b.t.Fatalf("%s at gen %d = (%+v, %v)", action, gen, res, err)
	}
}

func (b *counterBench) close(v *Voss, id string) contracts.ApiCloseBabaResponse {
	b.t.Helper()
	res, err := v.closeBaba(context.Background(), id)
	if err != nil {
		b.t.Fatalf("close: %v", err)
	}
	return res
}

// expect checks which version runs the baba and what it holds.
func (b *counterBench) expect(v *Voss, id, version string, n, gen int) {
	b.t.Helper()
	res, err := v.viewForAgent(context.Background(), contracts.ApiViewRequest{BabaID: id, Full: true})
	if err != nil {
		b.t.Fatalf("view: %v", err)
	}
	if got, want := fmt.Sprint(res.Result.View.Facts, res.Result.Gen), fmt.Sprintf("map[n:%d version:%s] %d", n, version, gen); got != want {
		b.t.Fatalf("baba is %s, want %s", got, want)
	}
}

func (b *counterBench) build(js string) {
	b.t.Helper()
	writeFile(b.t, b.firmware(), []byte(js))
}

func (b *counterBench) firmware() string { return filepath.Join(b.dir, "firmware.js") }

// built builds a new version and tells the voss, as its watcher would.
func (b *counterBench) built(js string) {
	b.t.Helper()
	b.build(js)
	b.v.firmwareChanged(b.firmware())
}

// expectWaits checks that the baba does not run, and says why to an agent and in a list. Its state must stay as it is.
func (b *counterBench) expectWaits(id, why string) {
	b.t.Helper()
	file := filepath.Join(b.babaDir(id), "state.json")
	before, err := os.ReadFile(file)
	if err != nil {
		b.t.Fatal(err)
	}
	_, err = b.v.viewForAgent(context.Background(), contracts.ApiViewRequest{BabaID: id, Full: true})
	if err == nil || !strings.HasPrefix(err.Error(), id+" waits. ") || !strings.Contains(err.Error(), why) || !strings.Contains(err.Error(), "baba give "+id+" <file>") {
		b.t.Fatalf("a read of a baba that waits says %v, want it to say %q", err, why)
	}
	if row := b.row(b.v, id); row.Status != contracts.BabaAsleep || !strings.Contains(row.Waits, why) {
		b.t.Fatalf("listed as %+v, want it to wait because %q", row, why)
	}
	if after, _ := os.ReadFile(file); string(after) != string(before) {
		b.t.Fatalf("the state changed while the baba waits:\n%s\n%s", before, after)
	}
}

func (b *counterBench) row(v *Voss, id string) *contracts.ApiBabaSummary {
	b.t.Helper()
	res, err := v.listBabas(context.Background(), true, false)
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

func (b *counterBench) babaDir(id string) string { return filepath.Join(b.v.dataDir, "babas", id) }

func (b *counterBench) hasFolder(id string) bool {
	_, err := os.Stat(b.babaDir(id))
	return err == nil
}

func (b *counterBench) claim(id string) *contracts.RuntimeClaim {
	return b.v.saves.Claim(id)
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
	conn, _, err := websocket.Dial(ctx, fmt.Sprintf("ws://127.0.0.1:%d/__baba/rpc?token=%s&tool=counter&babaId=%s",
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

const testSVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><g id="ID"/></svg>`

func svgCalled(id string) string { return strings.Replace(testSVG, "ID", id, 1) }

func (b *counterBench) avatar(url string) string {
	b.t.Helper()
	res := doReq(b.t, http.MethodGet, fmt.Sprintf("http://127.0.0.1:%d%s", b.info.Port, url), "", nil, nil)
	defer res.Body.Close()
	body, _ := io.ReadAll(res.Body)
	if res.StatusCode != http.StatusOK || res.Header.Get("Content-Type") != "image/svg+xml; charset=utf-8" || !strings.Contains(res.Header.Get("Content-Security-Policy"), "sandbox") {
		b.t.Fatalf("%s = %d %v", url, res.StatusCode, res.Header)
	}
	return string(body)
}

func (b *counterBench) saved(id string) *contracts.SavedBaba {
	b.t.Helper()
	env, err := b.v.saves.Load(context.Background(), id)
	if err != nil {
		b.t.Fatal(err)
	}
	return env
}
