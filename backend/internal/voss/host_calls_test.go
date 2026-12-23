// Integration tests for held host calls and cause links, against a real running baba.
package voss

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const mailSource = `let log = [];
const sh = (script, meta) => window.__babaHost.exec({ command: "sh", args: ["-c", script], ...meta });
const post = { label: "Post comment" };
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
const acts = {
  send: () => sh("echo sent >> sent.txt", post),
  slow_send: async () => { await tick(5); return sh("echo sent >> sent.txt", post); },
  chain: async () => { await sh("true", { label: "First" }); return sh("true", { label: "Second" }); },
  background: () => { setTimeout(() => { void sh("true", { label: "Timer" }); }, 1); return tick(40).then(() => sh("true", { label: "After sleep" })); },
  old: () => window.__babaHost.exec({ command: "sh", args: ["-c", "true"] }),
  astray: async () => { await sh("true", { label: "Elsewhere" }); return sh("true", { label: "Made up", kind: "send" }); },
  note: () => { log.push("note"); },
};
window.__baba = {
  form: "test/1",
  about: { name: "mail", description: "Mail", calls: [
    { call: "host.exec", label: "Post comment", kind: "send" },
    ...["First", "Second", "Timer", "After sleep", "Refresh"].map((label) => ({ call: "host.exec", label, kind: "read" })),
    { call: "host.net", label: "Elsewhere", kind: "send" },
  ] },
  view: async (route) => {
    if (route === "/fresh") await sh("true", { label: "Refresh" });
    return { route, title: "Mail", facts: { log }, actions: Object.keys(acts).map((name) => ({ name, description: name })) };
  },
  act: async (name) => {
    try { await acts[name](); } catch (err) { log.push(err.shape.code); return { ok: false, status: 422, reason: err.shape.code + ": " + err.message }; }
    log.push(name);
    return { ok: true, summary: name + " done" };
  },
  dump: () => ({ log }),
  boot: (found) => { const s = found?.body; if (s && s.log) log = s.log; },
};`

type mailBench struct {
	t      *testing.T
	v      *Voss
	home   string
	babaID string
	auth   map[string]string
	port   int
}

func newMailBench(t *testing.T, dataDir string) *mailBench {
	t.Helper()
	home := t.TempDir()
	makeSkill(t, home, "mail", mailSource)
	v, info := startTestVoss(t, Options{DataDir: dataDir, DefaultHomeDir: home, WatchSkills: boolPtr(false)})
	opened, err := v.openBaba(context.Background(), contracts.ApiOpenBabaRequest{Skill: "mail", HomeDir: home})
	if err != nil {
		t.Fatal(err)
	}
	return &mailBench{
		t: t, v: v, home: home, babaID: opened.BabaID, port: info.Port,
		auth: map[string]string{"Authorization": "Bearer " + info.Token},
	}
}

func (b *mailBench) act(action string, gen int) contracts.ApiActResponse {
	b.t.Helper()
	res, err := b.v.actForAgent(context.Background(), contracts.ApiActRequest{BabaID: b.babaID, Action: action, Gen: gen})
	if err != nil {
		b.t.Fatalf("act %s: %v", action, err)
	}
	return res
}

func (b *mailBench) held() []contracts.HeldCall {
	return decodeBodyJSON[contracts.ApiHeldCallsResponse](b.t, doReq(b.t, http.MethodGet, baseURL(b.v)+"/__api/calls", "", b.auth, nil)).Calls
}

func (b *mailBench) answer(id string, approve bool) int {
	resp := doReq(b.t, http.MethodPost, baseURL(b.v)+"/__api/calls/"+id, "", b.auth, contracts.ApiAnswerCallRequest{Approve: approve})
	_ = resp.Body.Close()
	return resp.StatusCode
}

func (b *mailBench) sent() string {
	raw, _ := os.ReadFile(filepath.Join(b.home, "sent.txt"))
	return string(raw)
}

func (b *mailBench) calls() []contracts.AuditEvent {
	events, err := b.v.audit.Read(context.Background(), b.babaID)
	if err != nil {
		b.t.Fatal(err)
	}
	var out []contracts.AuditEvent
	for _, ev := range events {
		if ev.Kind == contracts.AuditKindCall {
			out = append(out, ev)
		}
	}
	return out
}

func (b *mailBench) call(label string) contracts.AuditEvent {
	b.t.Helper()
	for _, ev := range b.calls() {
		if ev.Label == label {
			return ev
		}
	}
	b.t.Fatalf("no host call %q in %+v", label, b.calls())
	return contracts.AuditEvent{}
}

// notice waits for the answered notice an agent gets after a held act ends.
func (b *mailBench) notice() string {
	b.t.Helper()
	var text string
	pollUntil(b.t, 5*time.Second, 5*time.Millisecond, "the answered notice", func() bool {
		for _, n := range b.v.babas.DrainNotices() {
			if n.Kind == contracts.BabaNoticeAnswered {
				text = n.Text
			}
		}
		return text != ""
	})
	return text
}

func TestHeldCallApprove(t *testing.T) {
	b := newMailBench(t, "")
	b.v.askTimeout = 300 * time.Millisecond

	res := b.act("send", 0)
	if res.OK || res.Status != 202 || res.Waiting == nil || res.Waiting.Label != "Post comment" ||
		res.Waiting.Cause.Actor != contracts.AuditActorAgent || res.Waiting.Cause.Action != "send" ||
		res.Waiting.StudioURL != fmt.Sprintf("http://localhost:%d/%s/audit", b.port, filepath.Base(b.home)) {
		t.Fatalf("expected a plain waiting answer, got %+v", res)
	}
	held := b.held()
	if len(held) != 1 || held[0].ID != res.Waiting.ID || held[0].Target != "sh -c echo sent >> sent.txt" {
		t.Fatalf("unexpected held calls: %+v", held)
	}

	// The baba stays usable, and says what still waits.
	view, err := b.v.viewForAgent(context.Background(), contracts.ApiViewRequest{BabaID: b.babaID})
	if err != nil || len(view.Waiting) != 1 {
		t.Fatalf("view while a call waits: %+v, %v", view, err)
	}
	if note := b.act("note", 0); !note.OK || note.Gen != 1 {
		t.Fatalf("act while a call waits: %+v", note)
	}

	// Waiting longer than the request's own timeout costs nothing.
	heldAt, _ := time.Parse(time.RFC3339, held[0].HeldAt)
	pollUntil(t, 5*time.Second, 10*time.Millisecond, "the timeout to pass", func() bool { return time.Since(heldAt) > 700*time.Millisecond })
	if b.sent() != "" {
		t.Fatalf("the call ran before the person answered")
	}
	if code := b.answer(held[0].ID, true); code != http.StatusOK {
		t.Fatalf("approve: %d", code)
	}
	if text := b.notice(); text != `act "send" finished (gen 2): send done` {
		t.Fatalf("unexpected notice: %q", text)
	}
	if b.sent() != "sent\n" || len(b.held()) != 0 {
		t.Fatalf("expected one send and nothing held, got %q and %+v", b.sent(), b.held())
	}
	if code := b.answer(held[0].ID, true); code != http.StatusNotFound {
		t.Fatalf("a second answer must not run anything, got %d", code)
	}

	event := b.call("Post comment")
	if event.Outcome != contracts.CallOK || event.Actor != contracts.AuditActorAgent || event.Action != "send" ||
		event.WaitMs < 600 || event.LatencyMs >= event.WaitMs {
		t.Fatalf("unexpected event: %+v", event)
	}
}

func TestHeldCallDeclineAndOff(t *testing.T) {
	b := newMailBench(t, "")
	res := b.act("send", 0)
	b.answer(res.Waiting.ID, false)
	if text := b.notice(); !strings.Contains(text, "was refused: E_DECLINED") {
		t.Fatalf("unexpected notice: %q", text)
	}
	if event := b.call("Post comment"); event.Outcome != contracts.CallDeclined {
		t.Fatalf("unexpected event: %+v", event)
	}

	off := contracts.CallControls{Labels: map[string]contracts.CallRule{"Post comment": {Agent: contracts.CallControlOff}}}
	if _, err := b.v.changeSettings(context.Background(), b.home, settingsChange{
		Layer: contracts.LayerLocal, StudioSettingsPatch: contracts.StudioSettingsPatch{Calls: &off},
	}); err != nil {
		t.Fatal(err)
	}
	if res = b.act("send", 0); res.Status != 422 || !strings.HasPrefix(res.Reason, "E_OFF") {
		t.Fatalf("a call that is off must fail at once, got %+v", res)
	}
	if b.sent() != "" {
		t.Fatalf("a refused call ran")
	}
}

func TestHeldCallDroppedWhenBabaCloses(t *testing.T) {
	b := newMailBench(t, "")
	res := b.act("send", 0)
	if _, err := b.v.closeBaba(context.Background(), b.babaID, ""); err != nil {
		t.Fatal(err)
	}
	pollUntil(t, 5*time.Second, 5*time.Millisecond, "the held call to go", func() bool { return len(b.held()) == 0 })
	if code := b.answer(res.Waiting.ID, true); code != http.StatusNotFound {
		t.Fatalf("a dropped call must not be answerable, got %d", code)
	}
	if text := b.notice(); !strings.Contains(text, "did not finish") {
		t.Fatalf("unexpected notice: %q", text)
	}
	pollUntil(t, 5*time.Second, 5*time.Millisecond, "the dropped call in the log", func() bool { return len(b.calls()) == 1 })
	if event := b.call("Post comment"); event.Outcome != contracts.CallFailed || !strings.Contains(event.Reason, "dropped") || b.sent() != "" {
		t.Fatalf("unexpected event: %+v", event)
	}
}

func TestHeldCallDroppedOnRestart(t *testing.T) {
	dataDir := t.TempDir()
	b := newMailBench(t, dataDir)
	id := b.act("send", 0).Waiting.ID
	if err := b.v.Stop(context.Background()); err != nil {
		t.Fatal(err)
	}

	next, info := startTestVoss(t, Options{DataDir: dataDir, DefaultHomeDir: b.home, WatchSkills: boolPtr(false)})
	b.v, b.auth = next, map[string]string{"Authorization": "Bearer " + info.Token}
	if len(b.held()) != 0 || b.answer(id, true) != http.StatusNotFound {
		t.Fatalf("a held call survived the restart")
	}
	if _, err := next.viewForAgent(context.Background(), contracts.ApiViewRequest{BabaID: b.babaID}); err != nil {
		t.Fatal(err)
	}
	if b.sent() != "" {
		t.Fatalf("a dropped call ran")
	}
}

func TestCauseLinks(t *testing.T) {
	b := newMailBench(t, "")
	b.act("chain", 0)
	b.act("old", 1)
	b.act("background", 2)
	pollUntil(t, 5*time.Second, 5*time.Millisecond, "all five calls", func() bool { return len(b.calls()) == 5 })

	for _, label := range []string{"First", "Second", ""} {
		if ev := b.call(label); ev.Actor != contracts.AuditActorAgent || ev.Action == "" {
			t.Errorf("%q must link to its act: %+v", label, ev)
		}
	}
	// A timer fires while the agent's act is still running, and a sleep loses the link. Neither may be guessed.
	for _, label := range []string{"Timer", "After sleep"} {
		if ev := b.call(label); ev.Actor != contracts.AuditActorSystem || ev.Action != "" {
			t.Errorf("%q must stay unknown: %+v", label, ev)
		}
	}

	// The control still errs toward asking: an unlinked send during an agent's act is treated as the agent's.
	res := b.act("slow_send", 3)
	if res.Status != 202 || res.Waiting.Cause.Actor != contracts.AuditActorSystem {
		t.Fatalf("expected the unlinked send to wait, got %+v", res)
	}
	b.answer(res.Waiting.ID, true)
	b.notice()
}

func TestACallThatIsNotNamedRunsAndIsMarked(t *testing.T) {
	b := newMailBench(t, "")
	off := contracts.CallControls{Labels: map[string]contracts.CallRule{"Made up": {Agent: contracts.CallControlOff}}}
	if _, err := b.v.changeSettings(context.Background(), b.home, settingsChange{
		Layer: contracts.LayerLocal, StudioSettingsPatch: contracts.StudioSettingsPatch{Calls: &off},
	}); err != nil {
		t.Fatal(err)
	}
	b.act("chain", 0)
	b.act("old", 1)
	// Neither the kind of another call, nor a rule for a label nobody named, says anything about it.
	if res := b.act("astray", 2); !res.OK {
		t.Fatalf("an unnamed call must run, got %+v", res)
	}
	if ev := b.call("First"); ev.Unnamed || ev.CallKind != contracts.CallKindRead {
		t.Fatalf("a named call = %+v", ev)
	}
	for _, label := range []string{"", "Elsewhere", "Made up"} {
		if ev := b.call(label); !ev.Unnamed || ev.CallKind != "" || ev.Outcome != contracts.CallOK {
			t.Errorf("%q must run and be marked: %+v", label, ev)
		}
	}
}

func TestAViewsHostCallsNameTheView(t *testing.T) {
	b := newMailBench(t, "")
	if _, err := b.v.viewForAgent(context.Background(), contracts.ApiViewRequest{BabaID: b.babaID, Route: "/fresh"}); err != nil {
		t.Fatal(err)
	}
	if ev := b.call("Refresh"); ev.Actor != contracts.AuditActorAgent || ev.Route != "/fresh" || ev.Action != "" {
		t.Fatalf("the view's host call is linked to %+v", ev)
	}
}

func TestAScreenLeavesAHeldCallWaiting(t *testing.T) {
	b := newMailBench(t, "")
	res := b.act("send", 0)

	page := doReq(t, http.MethodGet, baseURL(b.v)+"/", fmt.Sprintf("mail.%s.localhost:%d", b.babaID, b.port), nil, nil)
	_ = page.Body.Close()
	csp := page.Header.Get("Content-Security-Policy")
	if !strings.Contains(csp, fmt.Sprintf("connect-src 'self' ws://mail.%s.localhost:%d", b.babaID, b.port)) || !strings.Contains(csp, "frame-ancestors") {
		t.Fatalf("unexpected CSP: %q", csp)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, fmt.Sprintf("ws://127.0.0.1:%d/__baba/rpc?token=%s&skill=mail&babaId=%s",
		b.port, url.QueryEscape(page.Header.Get("X-Baba-Token")), b.babaID), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	var frame struct{ Type string }
	for frame.Type != "screen" { // the tab joins at once: it takes nothing over, so it need not wait for the answer
		_, raw, err := conn.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(raw, &frame); err != nil {
			t.Fatal(err)
		}
	}
	if held := b.held(); len(held) != 1 || held[0].ID != res.Waiting.ID || b.sent() != "" {
		t.Fatalf("a tab opened, and the held call is %+v, sent %q", held, b.sent())
	}
	b.answer(res.Waiting.ID, true)
	b.notice()
	if b.sent() != "sent\n" {
		t.Fatalf("after the answer, sent %q", b.sent())
	}
}
