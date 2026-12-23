// Tests that babas run their own copy of the code and take new code only when it works.
package voss

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestSkillWatcherAutoReloadAndPromptwareSSE(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	makeSrc := func(tag string) string {
		return fmt.Sprintf(`let n = 0;
window.__baba = {
  form: "test/1",
  view: (route) => ({ route, title: "Live %s", facts: { tag: "%s", n }, actions: [{ name: "inc", description: "Inc" }] }),
  act: (h) => { if (h !== "inc") return { ok: false, status: 422, reason: "no" }; n += 1; return { ok: true }; },
  dump: () => ({ n }),
  boot: (found) => { const s = found?.body; if (s && typeof s.n === "number") n = s.n; },
};
`, tag, tag)
	}

	skillDir := makeSkill(t, home, "live", map[string]any{
		"schemaVersion": 1,
		"name":          "live",
		"version":       "0.1.0",
		"description":   "Live reload skill",
		"entry":         "./blueprint.ts",
		"dist":          "./dist",
	}, makeSrc("rev1"))
	writeFile(t, filepath.Join(skillDir, "SKILL.md"), []byte("---\nname: live\ndescription: Live v1\n---\n# Live\n"))

	v, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(true),
	})

	ctx := context.Background()
	opened, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{
		Skill:   "live",
		HomeDir: home,
	})
	if err != nil {
		t.Fatalf("OpenBaba: %v", err)
	}
	if opened.Status != contracts.BabaAwake {
		t.Fatalf("expected it awake, got %s", opened.Status)
	}

	acted, err := v.actForAgent(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: "inc", Gen: 0})
	if err != nil || !acted.OK {
		t.Fatalf("PerformAct failed: %+v err=%v", acted, err)
	}

	// Subscribe to SSE /__api/events using ?token= query param to observe baba_reloaded and skills_changed.
	sseCtx, sseCancel := context.WithCancel(context.Background())
	defer sseCancel()

	sseReq, err := http.NewRequestWithContext(
		sseCtx,
		http.MethodGet,
		fmt.Sprintf("%s/__api/events?token=%s", baseURL(v), url.QueryEscape(info.Token)),
		nil,
	)
	if err != nil {
		t.Fatalf("sse request: %v", err)
	}
	sseResp, err := http.DefaultClient.Do(sseReq)
	if err != nil {
		t.Fatalf("sse connect: %v", err)
	}
	defer sseResp.Body.Close()
	if sseResp.StatusCode != 200 {
		t.Fatalf("sse status = %d", sseResp.StatusCode)
	}

	var sseMu sync.Mutex
	var sseEvents []contracts.StudioEvent
	go func() {
		scanner := bufio.NewScanner(sseResp.Body)
		for scanner.Scan() {
			line := scanner.Text()
			if strings.HasPrefix(line, "data: ") {
				var ev contracts.StudioEvent
				if json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &ev) == nil {
					sseMu.Lock()
					sseEvents = append(sseEvents, ev)
					sseMu.Unlock()
				}
			}
		}
	}()

	// Modify dist/blueprint.js on disk -> SkillWatcher should auto-reload preserving n=1 and emit baba_reloaded.
	writeFile(t, filepath.Join(skillDir, "dist", "blueprint.js"), []byte(makeSrc("rev2")))

	var preservedN float64 = -1
	pollUntil(t, 6*time.Second, 50*time.Millisecond, "rev2 loaded with n=1", func() bool {
		res, viewErr := v.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: opened.BabaID, Route: "/", Full: true})
		if viewErr != nil || res.Result.View == nil {
			return false
		}
		if res.Result.View.Facts["tag"] == "rev2" {
			if nVal, ok := res.Result.View.Facts["n"].(float64); ok {
				preservedN = nVal
			}
			return true
		}
		return false
	})
	if preservedN != 1 {
		t.Fatalf("expected preserved n=1 after watcher reload, got %v", preservedN)
	}

	pollUntil(t, 3*time.Second, 25*time.Millisecond, "baba_reloaded SSE event", func() bool {
		sseMu.Lock()
		defer sseMu.Unlock()
		for _, ev := range sseEvents {
			if ev.Type == contracts.StudioEventBabaReloaded {
				return true
			}
		}
		return false
	})

	// Modify SKILL.md -> SkillWatcher should emit skills_changed SSE.
	writeFile(t, filepath.Join(skillDir, "SKILL.md"), []byte("---\nname: live\ndescription: Live v2\n---\n# Live Updated\n"))
	pollUntil(t, 3*time.Second, 25*time.Millisecond, "skills_changed SSE event", func() bool {
		sseMu.Lock()
		defer sseMu.Unlock()
		for _, ev := range sseEvents {
			if ev.Type == contracts.StudioEventSkillsChanged {
				return true
			}
		}
		return false
	})
}

func TestAwakeBabaTakesNewCodeAtOnce(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.act(b.v, id, "peek", 1) // quiet, so only the running program knows it
	b.built(counterJS("v2", takesState))
	b.expect(b.v, id, "v2", 2, 1)
}

func TestNewCodeThatRefusesTheStateIsNotTaken(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	trials := func() int { return strings.Count(b.logs.String(), "The new code ") }

	for i, broken := range []struct{ js, says string }{
		{counterJS("v2", `throw new Error("no field m")`), "did not accept the baba's state: no field m"},
		{`throw new Error("no such module")`, "did not start"},
		{strings.Replace(counterJS("v2", takesState), "({ route", "({ route: missing", 1), "could not show the baba"},
	} {
		b.built(broken.js)
		b.expect(b.v, id, "v1", 1, 1)
		if row := b.row(b.v, id); !strings.Contains(row.UpdateFailed, broken.says) || !strings.HasPrefix(row.UpdateFailed, "The new code ") {
			t.Fatalf("updateFailed = %q, want it to say %q", row.UpdateFailed, broken.says)
		}
		if trials() != i+1 {
			t.Fatalf("%d trials after %d broken builds", trials(), i+1)
		}
	}

	// The same code is not tried again by itself, also not by a baba that wakes, but it is when somebody asks.
	b.built(strings.Replace(counterJS("v2", takesState), "({ route", "({ route: missing", 1))
	b.close(b.v, id)
	b.expect(b.v, id, "v1", 1, 1)
	if trials() != 3 {
		t.Fatalf("refused code was tried again: %d trials", trials())
	}
	res, err := b.v.reloadBaba(context.Background(), id, "")
	if err != nil || !strings.Contains(res.UpdateFailed, "could not show the baba") || trials() != 4 {
		t.Fatalf("asked reload = (%+v, %v) after %d trials", res, err, trials())
	}
	b.expect(b.v, id, "v1", 1, 1)

	b.built(counterJS("v3", takesState))
	b.expect(b.v, id, "v3", 1, 1)
	if row := b.row(b.v, id); row.UpdateFailed != "" {
		t.Fatalf("updateFailed stayed after a good update: %q", row.UpdateFailed)
	}
}

func TestSleepingBabaTakesNewCodeWhenItWakes(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.close(b.v, id)
	state, err := os.ReadFile(filepath.Join(b.folder(id), "state.json"))
	if err != nil {
		t.Fatal(err)
	}

	b.built(counterJS("v2", `throw new Error("no")`))
	b.expect(b.v, id, "v1", 1, 1)
	b.close(b.v, id)
	if after, _ := os.ReadFile(filepath.Join(b.folder(id), "state.json")); !strings.Contains(string(after), `"n": 1`) || !strings.Contains(string(state), `"n": 1`) {
		t.Fatalf("the state changed:\n%s\n%s", state, after)
	}
	b.build(counterJS("v3", takesState))
	b.expect(b.v, id, "v3", 1, 1)
}

func TestTrialMakesNoHostCalls(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	target := filepath.Join(b.home, "written-by-a-trial")
	b.built(strings.Replace(counterJS("v2", `n = s.n; __babaHost.exec({ command: ["touch", "`+target+`"] }).catch(() => {})`), "view: (route) =>", "view: async (route) =>", 1) + "\n// v2")
	// The running baba may run it when it takes the code. The trial, which comes first, must have been refused.
	events, err := b.v.audit.Read(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	calls := 0
	for _, event := range events {
		if event.Kind == contracts.AuditKindCall {
			calls++
		}
	}
	b.expect(b.v, id, "v2", 1, 1)
	if calls > 1 { // the boot of the real start
		t.Fatalf("%d host calls were logged, so the trial made some", calls)
	}
}

func TestBabaRunsAndServesItsOwnCopy(t *testing.T) {
	b := newCounterBench(t)
	writeFile(t, filepath.Join(b.dist, "ui.js"), []byte(`// screen of v1`))
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.build(counterJS("v2", takesState))
	writeFile(t, filepath.Join(b.dist, "ui.js"), []byte(`// screen of v2`))
	if _, body := b.get(b.info, id, "/ui.js"); body != "// screen of v1" {
		t.Fatalf("the page got a screen for code the baba does not run: %q", body)
	}
	b.close(b.v, id)

	if err := os.RemoveAll(filepath.Join(b.home, "skills")); err != nil {
		t.Fatal(err)
	}
	b.v.skills.Refresh()
	b.expect(b.v, id, "v1", 1, 1)
	if res, _ := b.get(b.info, id, "/"); res.StatusCode != 200 {
		t.Fatalf("page of a baba whose blueprint is gone = %d", res.StatusCode)
	}
	if res, body := b.get(b.info, id, "/blueprint.js"); res.StatusCode != http.StatusNotFound || strings.Contains(body, "__baba") {
		t.Fatalf("the page got the program, which only the voss runs: %d\n%s", res.StatusCode, body)
	}
}

func TestShownBabaReloadsOnlyForCodeThatWorks(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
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
	b.built(counterJS("v3", takesState))
	page.wait(t, "reload")
	b.expect(b.v, id, "v3", 1, 1)
	// The tab stayed connected through the restart, and shows the new code's baba.
	if frame := page.act(t, "inc"); frame.View == nil || fmt.Sprint(frame.View.Facts) != "map[n:2 version:v3]" || frame.Gen != 2 {
		t.Fatalf("after the restart the tab got %+v", frame)
	}
	if b.v.status(id) != contracts.BabaShown {
		t.Fatalf("status = %s", b.v.status(id))
	}
}

func TestCopiedBabaRunsWithoutItsSkill(t *testing.T) {
	b := newCounterBench(t)
	v, _ := b.start(t.TempDir())
	id := b.open(v, "")
	b.act(v, id, "inc", 0)
	b.close(v, id)
	elsewhere := t.TempDir()
	if err := os.CopyFS(filepath.Join(elsewhere, ".baba"), os.DirFS(filepath.Join(b.home, ".baba"))); err != nil {
		t.Fatal(err)
	}

	v.meetHome(context.Background(), elsewhere)
	all, err := v.listBabas(context.Background(), true, false)
	if err != nil {
		t.Fatal(err)
	}
	copies := v.babasIn(all.Babas, elsewhere)
	if len(copies) != 1 || copies[0].BabaID == id {
		t.Fatalf("the copied home lists %+v", copies)
	}
	b.act(v, copies[0].BabaID, "inc", 1)
	b.expect(v, copies[0].BabaID, "v1", 2, 2)
	b.expect(v, id, "v1", 1, 1)
}
