// Integration tests for blueprint state between real headless babas and a page that shows one.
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

const boardSource = `let seen = { state: null, version: "" };
let trouble = "";
const bp = window.__babaHost.blueprint;
const pull = async () => { try { seen = await bp.read(); trouble = ""; } catch (err) { trouble = err.shape.code; } };
let first = null;
const ready = () => (first ??= bp.watch(({ version }) => { if (version !== seen.version) void pull(); }).then(pull));
window.__baba = {
  view: async (route) => { await ready(); return { route, title: "Board", facts: { shared: seen.state, trouble }, actions: [{ name: "write", description: "write" }] }; },
  act: async (_, p) => {
    await ready();
    try { seen = { state: p.state, version: (await bp.write({ state: p.state, version: p.version ?? seen.version })).version }; }
    catch (err) { return { ok: false, status: 422, reason: err.shape.code + ": " + err.message }; }
    return { ok: true, summary: "written" };
  },
  dump: () => ({}),
  load: () => {},
};`

func boardSkill(t *testing.T, home string) {
	t.Helper()
	makePackedSkill(t, home, "board", map[string]any{
		"schemaVersion": 1, "name": "board", "version": "0.1.0", "description": "Board", "entry": "./blueprint.ts", "dist": "./dist",
	}, boardSource)
}

func TestBabasShareBlueprintState(t *testing.T) {
	ctx := context.Background()
	home := t.TempDir()
	boardSkill(t, home)
	d, _ := startTestDaemon(t, Options{DefaultHomeDir: home, WatchSkills: boolPtr(false)})
	open := func() string {
		opened, err := d.OpenBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "board", Headless: true, HomeDir: home})
		if err != nil {
			t.Fatal(err)
		}
		return opened.BabaID
	}
	facts := func(id string) map[string]any {
		res, err := d.PerformView(ctx, contracts.ApiViewRequest{BabaID: id, Full: true})
		if err != nil {
			t.Fatal(err)
		}
		return res.Result.View.Facts
	}
	one, two := open(), open()
	facts(one)
	facts(two)

	res, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: one, Action: "write", Payload: map[string]any{"state": "from one"}})
	if err != nil || !res.OK {
		t.Fatalf("write: %+v, %v", res, err)
	}
	pollUntil(t, 5*time.Second, 10*time.Millisecond, "the sibling to hear", func() bool { return facts(two)["shared"] == "from one" })

	stale, err := d.PerformAct(ctx, contracts.ApiActRequest{BabaID: two, Action: "write", Payload: map[string]any{"state": "x", "version": "old"}})
	if err != nil || stale.Status != 422 || !strings.HasPrefix(stale.Reason, "E_STALE") {
		t.Fatalf("stale write: %+v, %v", stale, err)
	}

	file := filepath.Join(home, ".baba", "blueprints", "board.json")
	writeFile(t, file, []byte("<<<<<<< ours\n"))
	pollUntil(t, 5*time.Second, 10*time.Millisecond, "the broken file to be reported", func() bool { return facts(two)["trouble"] == "E_BROKEN_STATE" })
	if raw, _ := os.ReadFile(file); string(raw) != "<<<<<<< ours\n" {
		t.Fatalf("the broken file changed: %q", raw)
	}

	events, err := d.audit.Read(ctx, one)
	if err != nil {
		t.Fatal(err)
	}
	for _, ev := range events {
		if ev.Capability == contracts.CapBlueprintWrite {
			if ev.Label != "Change blueprint state" || ev.CallKind != contracts.CallKindChange || ev.Action != "write" || ev.Actor != contracts.AuditActorAgent {
				t.Fatalf("unexpected audit event: %+v", ev)
			}
			return
		}
	}
	t.Fatalf("the write is missing from the audit: %+v", events)
}

func TestBlueprintChangeIsShownOnOpenPages(t *testing.T) {
	home := t.TempDir()
	boardSkill(t, home)
	d, info := startTestDaemon(t, Options{DefaultHomeDir: home, WatchSkills: boolPtr(false)})
	opened, err := d.OpenBaba(context.Background(), contracts.ApiOpenBabaRequest{Skill: "board", HomeDir: home})
	if err != nil {
		t.Fatal(err)
	}
	page := doReq(t, http.MethodGet, d.BaseURL()+"/", fmt.Sprintf("board.%s.localhost:%d", opened.BabaID, info.Port), nil, nil)
	_ = page.Body.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, fmt.Sprintf("ws://127.0.0.1:%d/__baba/rpc?token=%s&skill=board&babaId=%s",
		info.Port, url.QueryEscape(page.Header.Get("X-Baba-Launch-Token")), opened.BabaID), nil)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	send := func(frame string) {
		if err := conn.Write(ctx, websocket.MessageText, []byte(frame)); err != nil {
			t.Fatal(err)
		}
	}
	heard := ""
	send(`{"type":"hello","role":"browser"}`)
	for {
		_, raw, err := conn.Read(ctx)
		if err != nil {
			t.Fatalf("no view after a change (heard version %q): %v", heard, err)
		}
		var frame struct {
			Type, ID string
			Event    contracts.FsWatchEvent
			View     *contracts.ViewSnapshot
		}
		_ = json.Unmarshal(raw, &frame)
		switch frame.Type {
		case "lease_assigned":
			send(`{"type":"ready"}`)
			send(`{"type":"syscall","id":"w","method":"host.blueprint.watch","params":{}}`)
		case "syscall_result":
			writeFile(t, filepath.Join(home, ".baba", "blueprints", "board.json"), []byte("1\n"))
		case "fs_watch_event":
			heard = frame.Event.Version
		case "vm_view":
			send(fmt.Sprintf(`{"type":"reply","id":%q,"ok":true,"result":{"route":"/","title":"Board","facts":{"heard":%q},"actions":[]}}`, frame.ID, heard))
		case "view_push":
			if heard == "" || frame.View.Facts["heard"] != heard {
				t.Fatalf("the page was shown before the program heard: %s", raw)
			}
			return
		}
	}
}
