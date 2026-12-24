// Tests that babas run the firmware at their path, and wait while it cannot run them.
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
  about: { name: "live", description: "Live reload skill" },
  view: (route) => ({ route, title: "Live %s", facts: { tag: "%s", n }, actions: [{ name: "inc", description: "Inc" }] }),
  act: (h) => { if (h !== "inc") return { ok: false, status: 422, reason: "no" }; n += 1; return { ok: true }; },
  dump: () => ({ n }),
  boot: (found) => { const s = found?.body; if (s && typeof s.n === "number") n = s.n; },
};
`, tag, tag)
	}

	skillDir := makeSkill(t, home, "live", makeSrc("rev1"))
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

	// Modify firmware.js on disk -> SkillWatcher should auto-reload preserving n=1 and emit baba_reloaded.
	writeFile(t, filepath.Join(skillDir, "firmware.js"), []byte(makeSrc("rev2")))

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

func TestAwakeBabaRunsANewVersionAtOnce(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.act(b.v, id, "peek", 1) // quiet, so only the running program knows it
	b.built(counterJS("v2", takesState))
	b.expect(b.v, id, "v2", 2, 1)
}

func TestABabaWaitsWhileItsFirmwareCannotRunIt(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	for _, broken := range []struct{ js, says string }{
		{counterJS("v2", `throw new Error("no field m")`), "The firmware at " + b.firmware() + " refused the state: no field m."},
		{`throw new Error("no such module")`, "The firmware at " + b.firmware() + " cannot be used: "},
	} {
		b.built(broken.js)
		if row := b.row(b.v, id); !strings.Contains(row.Waits, broken.says) { // before anybody asks the baba
			t.Fatalf("listed as %+v, want it to say %q", row, broken.says)
		}
		b.expectWaits(id, broken.says)
	}
	if err := os.Remove(b.firmware()); err != nil {
		t.Fatal(err)
	}
	b.v.firmwareChanged(b.firmware())
	b.expectWaits(id, "There is no firmware at "+b.firmware()+".")

	res, err := b.v.reloadBaba(context.Background(), id)
	if err != nil || !strings.Contains(res.Waits, "There is no firmware") || res.Version != "" {
		t.Fatalf("reload = (%+v, %v)", res, err)
	}
	// Somebody can open it all the same, for its page says why.
	opened, err := b.v.openBaba(context.Background(), contracts.ApiOpenBabaRequest{Skill: "counter", BabaID: id, HomeDir: b.home})
	if err != nil || opened.Status != contracts.BabaAsleep || opened.Waits != res.Waits {
		t.Fatalf("open = (%+v, %v)", opened, err)
	}

	// It comes back by itself, for it was awake.
	b.built(counterJS("v3", takesState))
	if row := b.row(b.v, id); row.Status != contracts.BabaAwake || row.Waits != "" {
		t.Fatalf("with firmware that can run it, the baba is %+v", row)
	}
	b.expect(b.v, id, "v3", 1, 1)
}

func TestQuietChangesOutliveAFirmwareThatRefuses(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.act(b.v, id, "peek", 1)
	b.built(counterJS("v2", `throw new Error("no")`))
	b.expectWaits(id, "refused the state")
	b.built(counterJS("v1", takesState))
	b.expect(b.v, id, "v1", 2, 1)
}

func TestSleepingBabaRunsWhatIsThereWhenItWakes(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.close(b.v, id)

	b.built(counterJS("v2", `throw new Error("no")`))
	if row := b.row(b.v, id); row.Waits != "" || row.Status != contracts.BabaAsleep {
		t.Fatalf("a baba that nobody woke is %+v", row)
	}
	b.expectWaits(id, "refused the state: no.")
	b.close(b.v, id) // from here on it is only asleep, and no build wakes it
	b.built(counterJS("v3", takesState))
	if row := b.row(b.v, id); row.Waits != "" || row.Status != contracts.BabaAsleep {
		t.Fatalf("a closed baba is %+v", row)
	}
	b.expect(b.v, id, "v3", 1, 1)
}

func TestAnotherVossRunsWhatIsAtThePath(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.built(counterJS("v2", `throw new Error("no")`))
	b.expectWaits(id, "refused the state")
	if err := b.v.Stop(context.Background()); err != nil {
		t.Fatal(err)
	}
	b.v, b.info = b.start(b.v.dataDir)
	b.expectWaits(id, "refused the state")
	b.built(counterJS("v3", takesState))
	b.expect(b.v, id, "v3", 1, 1)
}

func TestTrialMakesNoHostCalls(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	target := filepath.Join(b.home, "written-by-a-trial")
	calls := counterJS("v2", `n = s.n; __babaHost.exec({ command: ["touch", "`+target+`"] }).catch(() => {})`)
	// The running baba may run it when it has the firmware. The trial, which comes first, must have been refused.
	b.give(b.file("calls.js", calls), id, http.StatusOK)
	events, err := b.v.audit.Read(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	made := 0
	for _, event := range events {
		if event.Kind == contracts.AuditKindCall {
			made++
		}
	}
	b.expect(b.v, id, "v2", 1, 1)
	if made > 1 { // the boot of the real run
		t.Fatalf("%d host calls were logged, so the trial made some", made)
	}
}

func TestPagesAreServedFromBesideTheFirmware(t *testing.T) {
	b := newCounterBench(t)
	screen := filepath.Join(b.dir, "screen", "ui.js")
	writeFile(t, screen, []byte(`// screen of v1`))
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	for _, text := range []string{"// screen of v1", "// screen of v2"} {
		writeFile(t, screen, []byte(text))
		if _, body := b.get(b.info, id, "/ui.js"); body != text {
			t.Fatalf("the page got %q, want %q", body, text)
		}
	}
	if res, body := b.get(b.info, id, "/firmware.js"); res.StatusCode != http.StatusNotFound || strings.Contains(body, "__baba") {
		t.Fatalf("the page got the firmware, which only the voss runs: %d\n%s", res.StatusCode, body)
	}
	if entries, err := os.ReadDir(b.folder(id)); err != nil || len(entries) != 3 { // state.json, runtime.json, and the log
		t.Fatalf("the voss keeps %v of the baba (%v)", entries, err)
	}
}

func TestShownBabaSaysWhyItWaitsAndComesBack(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	page := b.page(id)
	if frame := page.wait(t, "screen"); frame.Gen != 1 {
		t.Fatalf("screen %+v", frame)
	}
	b.built(counterJS("v2", `throw new Error("no")`))
	page.wait(t, "reload")
	_ = page.conn.CloseNow()

	waiting := b.page(id) // the page loads again, and is told why it shows nothing
	if frame := waiting.wait(t, "error"); frame.ID != "" || !strings.Contains(frame.Error.Message, "refused the state: no.") {
		t.Fatalf("a page of a baba that waits got %+v", frame)
	}

	// With nothing at the path there is no screen either, and the page itself says so.
	if err := os.RemoveAll(b.dir); err != nil {
		t.Fatal(err)
	}
	b.v.firmwareChanged(b.firmware())
	waiting.wait(t, "reload")
	_ = waiting.conn.CloseNow()
	if res, body := b.get(b.info, id, "/"); res.StatusCode != http.StatusOK || !strings.Contains(body, "This baba waits. There is no firmware at "+b.firmware()) || !strings.Contains(body, "baba:palette") {
		t.Fatalf("the page of a baba without firmware = %d %.400s", res.StatusCode, body)
	}
	waiting = b.page(id)
	waiting.wait(t, "error")

	b.built(counterJS("v3", takesState))
	waiting.wait(t, "reload")
	back := b.page(id)
	back.wait(t, "screen")
	if frame := back.act(t, "inc"); frame.View == nil || fmt.Sprint(frame.View.Facts) != "map[n:2 version:v3]" || frame.Gen != 2 {
		t.Fatalf("back again, the tab got %+v", frame)
	}
	if b.v.status(id) != contracts.BabaShown {
		t.Fatalf("status = %s", b.v.status(id))
	}
}

func TestShownBabaGoesOnThroughANewVersion(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	page := b.page(id)
	page.wait(t, "screen")
	b.built(counterJS("v2", takesState))
	page.wait(t, "reload")
	if frame := page.act(t, "inc"); frame.View == nil || fmt.Sprint(frame.View.Facts) != "map[n:2 version:v2]" || frame.Gen != 2 {
		t.Fatalf("after the restart the tab got %+v", frame)
	}
}

func TestAnOnlyOpenedBabaLeavesNothing(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	page := b.page(id)
	page.wait(t, "screen")
	b.built(counterJS("v2", takesState))
	page.wait(t, "reload")
	b.close(b.v, id)
	if kept, err := os.ReadDir(filepath.Join(b.v.dataDir, "babas")); err != nil || len(kept) != 0 {
		t.Fatalf("the data folder holds %v (%v)", kept, err)
	}
	if open := b.v.open.all(); len(open) != 0 {
		t.Fatalf("the voss remembers %+v", open)
	}
}
