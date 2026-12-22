// Integration tests for held host calls and cause links, against a real headless task.
package daemon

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
const sh = (script, meta) => window.__surfaceHost.exec({ command: "sh", args: ["-c", script], ...meta });
const post = { label: "Post comment", kind: "send" };
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
const acts = {
  send: () => sh("echo sent >> sent.txt", post),
  slow_send: async () => { await tick(5); return sh("echo sent >> sent.txt", post); },
  chain: async () => { await sh("true", { label: "First", kind: "read" }); return sh("true", { label: "Second", kind: "read" }); },
  background: () => { setTimeout(() => { void sh("true", { label: "Timer", kind: "read" }); }, 1); return tick(40).then(() => sh("true", { label: "After sleep", kind: "read" })); },
  old: () => window.__surfaceHost.exec({ command: "sh", args: ["-c", "true"] }),
  note: () => { log.push("note"); },
};
window.__surface = {
  view: (route) => ({ route, title: "Mail", facts: { log }, handles: Object.keys(acts).map((name) => ({ name, description: name })) }),
  act: async (h) => {
    try { await acts[h](); } catch (err) { log.push(err.shape.code); return { ok: false, status: 422, reason: err.shape.code + ": " + err.message }; }
    log.push(h);
    return { ok: true, summary: h + " done" };
  },
  dump: () => ({ log }),
  load: (s) => { if (s && s.log) log = s.log; },
};`

type mailBench struct {
	t       *testing.T
	d       *Daemon
	project string
	taskID  string
	auth    map[string]string
	port    int
}

func newMailBench(t *testing.T, home string) *mailBench {
	t.Helper()
	project := t.TempDir()
	makePackedSkill(t, project, "mail", map[string]any{
		"schemaVersion": 1, "name": "mail", "version": "0.1.0", "description": "Mail",
		"entry": "./surface.ts", "dist": "./dist",
		"capabilities": map[string]any{"host.exec": map[string]any{"commands": []string{"sh"}}},
	}, mailSource)
	d, info := startTestDaemon(t, Options{Home: home, DefaultProjectDir: project, WatchSkills: boolPtr(false)})
	opened, err := d.OpenTask(context.Background(), contracts.ApiOpenTaskRequest{Skill: "mail", Headless: true, ProjectDir: project})
	if err != nil {
		t.Fatal(err)
	}
	return &mailBench{
		t: t, d: d, project: project, taskID: opened.TaskID, port: info.Port,
		auth: map[string]string{"Authorization": "Bearer " + info.Token},
	}
}

func (b *mailBench) act(handle string, gen int) contracts.ApiActResponse {
	b.t.Helper()
	res, err := b.d.PerformAct(context.Background(), contracts.ApiActRequest{TaskID: b.taskID, Handle: handle, Gen: gen})
	if err != nil {
		b.t.Fatalf("act %s: %v", handle, err)
	}
	return res
}

func (b *mailBench) held() []contracts.HeldCall {
	return decodeBodyJSON[contracts.ApiHeldCallsResponse](b.t, doReq(b.t, http.MethodGet, b.d.BaseURL()+"/__api/calls", "", b.auth, nil)).Calls
}

func (b *mailBench) answer(id string, approve bool) int {
	resp := doReq(b.t, http.MethodPost, b.d.BaseURL()+"/__api/calls/"+id, "", b.auth, contracts.ApiAnswerCallRequest{Approve: approve})
	_ = resp.Body.Close()
	return resp.StatusCode
}

func (b *mailBench) sent() string {
	raw, _ := os.ReadFile(filepath.Join(b.project, "sent.txt"))
	return string(raw)
}

func (b *mailBench) calls() []contracts.AuditEvent {
	events, err := b.d.audit.Read(context.Background(), b.taskID)
	if err != nil {
		b.t.Fatal(err)
	}
	var out []contracts.AuditEvent
	for _, ev := range events {
		if ev.Kind == contracts.AuditKindSyscall {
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
		for _, n := range b.d.tasks.DrainNotices() {
			if n.Kind == contracts.TaskNoticeAnswered {
				text = n.Text
			}
		}
		return text != ""
	})
	return text
}

func TestHeldCallApprove(t *testing.T) {
	b := newMailBench(t, "")
	b.d.rpcTimeout = 300 * time.Millisecond

	res := b.act("send", 0)
	if res.OK || res.Status != 202 || res.Waiting == nil || res.Waiting.Label != "Post comment" ||
		res.Waiting.Cause.Actor != contracts.AuditActorAgent || res.Waiting.Cause.Handle != "send" ||
		res.Waiting.StudioURL != fmt.Sprintf("http://localhost:%d/%s/audit", b.port, filepath.Base(b.project)) {
		t.Fatalf("expected a plain waiting answer, got %+v", res)
	}
	held := b.held()
	if len(held) != 1 || held[0].ID != res.Waiting.ID || held[0].Target != "sh -c echo sent >> sent.txt" {
		t.Fatalf("unexpected held calls: %+v", held)
	}
	ctx := context.Background()
	if own := b.d.heldCallsIn(ctx, absCleanPath(b.project)); len(own.Calls) != 1 || own.Elsewhere != 0 {
		t.Fatalf("the task's own workspace does not show its call: %+v", own)
	}
	if other := b.d.heldCallsIn(ctx, t.TempDir()); len(other.Calls) != 0 || other.Elsewhere != 1 {
		t.Fatalf("another workspace should only count the call: %+v", other)
	}

	// The task stays usable, and says what still waits.
	view, err := b.d.PerformView(context.Background(), contracts.ApiViewRequest{TaskID: b.taskID})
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
	if event.Outcome != contracts.CallOK || event.Actor != contracts.AuditActorAgent || event.Handle != "send" ||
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
	if _, err := b.d.UpdateSettings(context.Background(), SettingsUpdateRequest{
		Layer: contracts.LayerLocal, ProjectDir: b.project, StudioSettingsPatch: contracts.StudioSettingsPatch{Calls: &off},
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

func TestHeldCallDroppedWhenTaskCloses(t *testing.T) {
	b := newMailBench(t, "")
	res := b.act("send", 0)
	if _, err := b.d.CloseTask(context.Background(), contracts.ApiCloseTaskRequest{TaskID: b.taskID}); err != nil {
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
	home := t.TempDir()
	b := newMailBench(t, home)
	id := b.act("send", 0).Waiting.ID
	if err := b.d.Stop(context.Background()); err != nil {
		t.Fatal(err)
	}

	next, info := startTestDaemon(t, Options{Home: home, DefaultProjectDir: b.project, WatchSkills: boolPtr(false)})
	b.d, b.auth = next, map[string]string{"Authorization": "Bearer " + info.Token}
	if len(b.held()) != 0 || b.answer(id, true) != http.StatusNotFound {
		t.Fatalf("a held call survived the restart")
	}
	if _, err := next.PerformView(context.Background(), contracts.ApiViewRequest{TaskID: b.taskID}); err != nil {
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
		if ev := b.call(label); ev.Actor != contracts.AuditActorAgent || ev.Handle == "" {
			t.Errorf("%q must link to its act: %+v", label, ev)
		}
	}
	// A timer fires while the agent's act is still running, and a sleep loses the link. Neither may be guessed.
	for _, label := range []string{"Timer", "After sleep"} {
		if ev := b.call(label); ev.Actor != contracts.AuditActorSystem || ev.Handle != "" {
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

func TestOpeningATabWaitsForHeldCall(t *testing.T) {
	b := newMailBench(t, "")
	res := b.act("send", 0)

	page := doReq(t, http.MethodGet, b.d.BaseURL()+"/", fmt.Sprintf("mail.%s.localhost:%d", b.taskID, b.port), nil, nil)
	_ = page.Body.Close()
	csp := page.Header.Get("Content-Security-Policy")
	if !strings.Contains(csp, fmt.Sprintf("connect-src 'self' ws://mail.%s.localhost:%d", b.taskID, b.port)) || !strings.Contains(csp, "frame-ancestors") {
		t.Fatalf("unexpected CSP: %q", csp)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, fmt.Sprintf("ws://127.0.0.1:%d/__surface/rpc?token=%s&skill=mail&taskId=%s",
		b.port, url.QueryEscape(page.Header.Get("X-Surface-Launch-Token")), b.taskID), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	if err := conn.Write(ctx, websocket.MessageText, []byte(`{"type":"hello","role":"browser"}`)); err != nil {
		t.Fatal(err)
	}
	b.answer(res.Waiting.ID, true)
	var assigned struct {
		Type     string
		Role     string
		Snapshot struct{ Log []string }
	}
	for assigned.Type != "lease_assigned" {
		_, raw, err := conn.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if err := json.Unmarshal(raw, &assigned); err != nil {
			t.Fatal(err)
		}
	}
	if assigned.Role != "leader" || len(assigned.Snapshot.Log) != 1 || assigned.Snapshot.Log[0] != "send" || b.sent() != "sent\n" {
		t.Fatalf("the act must finish before the tab takes over: %+v, sent %q", assigned, b.sent())
	}
}
