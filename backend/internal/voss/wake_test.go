// Tests how a run starts: babas that cannot start, and what the log holds of a run.
package voss

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/vm"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestBrokenFirmwareAndClosingAStuckVM(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()
	var logs syncBuffer

	makeSkill(t, home, "broken", `throw new Error("half a build")`)

	// A program that never returns
	loopDist := filepath.Join(home, "skills", "loopy", "dist")
	if err := os.MkdirAll(loopDist, 0o755); err != nil {
		t.Fatalf("mkdir loopy dist: %v", err)
	}
	if err := os.WriteFile(filepath.Join(loopDist, "blueprint.js"), []byte(`
window.__baba = {
  form: "test/1",
  about: { name: "loopy", description: "Loop skill" },
  view() { return { title: "Loopy", facts: {}, actions: [{ name: "spin", description: "spin" }] }; },
  act(h) { if (h === "spin") { while (true) {} } return { ok: true }; },
  dump() { return {}; },
  boot() {}
};
`), 0o600); err != nil {
		t.Fatalf("write loopy blueprint.js: %v", err)
	}

	v, info := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
		VMRunner:       vm.NewQuickJS(vm.WithExecTimeout(8 * time.Second)),
		LogWriter:      &logs,
	})
	auth := map[string]string{"Authorization": "Bearer " + info.Token}

	// 1. A broken firmware is listed with its reason, and neither its page nor a baba of it opens.
	listed, err := v.listSkills(context.Background(), home, contracts.ScopeAll)
	if err != nil || len(listed.Skills) != 2 || listed.Skills[0].Name != "broken" || !strings.Contains(listed.Skills[0].Broken, "half a build") || listed.Skills[1].Broken != "" {
		t.Fatalf("listed %+v, %v", listed, err)
	}
	page := doReq(t, http.MethodGet, baseURL(v)+"/", fmt.Sprintf("broken.p-u1.localhost:%d", info.Port), nil, nil)
	if body := readBodyString(t, page); page.StatusCode != http.StatusUnprocessableEntity || !strings.Contains(body, "half a build") {
		t.Fatalf("page of a broken firmware: %d %s", page.StatusCode, body)
	}
	open := doReq(t, http.MethodPost, baseURL(v)+"/__api/babas", "", auth, map[string]any{"skill": "broken", "babaId": "p-u2"})
	if body := readBodyString(t, open); open.StatusCode != http.StatusUnprocessableEntity || !strings.Contains(body, "half a build") {
		t.Fatalf("opening a broken firmware: %d %s", open.StatusCode, body)
	}
	if told := strings.Count(logs.String(), "blueprint.js cannot be used: "); told != 1 {
		t.Fatalf("the voss logged the broken file %d times:\n%s", told, logs.String())
	}

	// 2. CloseBaba unblocks and tears down a wedged infinite-loop VM cleanly without deadlocking.
	openLoopResp := doReq(t, http.MethodPost, baseURL(v)+"/__api/babas", "", auth, map[string]any{
		"skill": "loopy",
	})
	if openLoopResp.StatusCode != http.StatusOK {
		t.Fatalf("open loopy: status=%d body=%s", openLoopResp.StatusCode, readBodyString(t, openLoopResp))
	}
	openLoop := decodeBodyJSON[contracts.ApiOpenBabaResponse](t, openLoopResp)

	actDone := make(chan int, 1)
	go func() {
		resp := doReq(t, http.MethodPost, baseURL(v)+"/__api/act", "", auth, map[string]any{
			"babaId": openLoop.BabaID,
			"action": "spin",
			"gen":    0,
		})
		_ = resp.Body.Close()
		actDone <- resp.StatusCode
	}()

	pollUntil(t, 5*time.Second, 5*time.Millisecond, "the action to run", func() bool {
		return v.liveBaba(openLoop.BabaID).hasOps()
	})

	closeStart := time.Now()
	closeResp := doReq(t, http.MethodPost, baseURL(v)+"/__api/babas/"+openLoop.BabaID+"/close", "", auth, nil)
	closeBody := readBodyString(t, closeResp)
	if closeResp.StatusCode != http.StatusOK {
		t.Fatalf("close wedged baba: status=%d body=%s", closeResp.StatusCode, closeBody)
	}
	if elapsed := time.Since(closeStart); elapsed > 4*time.Second {
		t.Fatalf("CloseBaba took too long on wedged VM: %s", elapsed)
	}

	select {
	case actStatus := <-actDone:
		if actStatus != http.StatusInternalServerError {
			t.Fatalf("expected wedged /__api/act to unblock with 500, got %d", actStatus)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("in-flight /__api/act did not unblock after CloseBaba")
	}
}

// stuckRunner starts no program: the VM of a baba stays in its start until the voss gives up on it.
type stuckRunner struct{ ended chan error }

func (stuckRunner) Name() string { return "stuck" }

// describedVM is a VM that is only asked what its program is.
type describedVM struct{ contracts.VM }

func (describedVM) Describe() contracts.Description {
	return contracts.Description{Form: "stuck/1", About: contracts.About{Name: "stuck", Description: "Stuck"}}
}

func (describedVM) Stop(context.Context) error { return nil }

func (r stuckRunner) Launch(ctx context.Context, spec contracts.VMSpec) (contracts.VM, error) {
	if strings.HasPrefix(spec.ID, "describe-") {
		return describedVM{}, nil
	}
	if strings.HasPrefix(spec.ID, "trial-") {
		return nil, errors.New("no trials here")
	}
	<-ctx.Done()
	r.ended <- ctx.Err()
	return nil, ctx.Err()
}

func TestClosingEndsAStartThatIsStuck(t *testing.T) {
	home := t.TempDir()
	makeSkill(t, home, "stuck", "1;")
	runner := stuckRunner{ended: make(chan error, 1)}
	v, _ := startTestVoss(t, Options{DefaultHomeDir: home, WatchSkills: boolPtr(false), VMRunner: runner})

	opened := make(chan error, 1)
	go func() {
		_, err := v.openBaba(context.Background(), contracts.ApiOpenBabaRequest{Skill: "stuck", BabaID: "stuck-1", HomeDir: home})
		opened <- err
	}()
	pollUntil(t, 5*time.Second, 5*time.Millisecond, "the start of the VM", func() bool {
		return v.status("stuck-1") == contracts.BabaAwake
	})
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := v.closeBaba(ctx, "stuck-1", home); err != nil {
		t.Fatalf("close while the VM starts: %v", err)
	}
	if err := <-opened; err == nil {
		t.Fatal("a baba opened though it was closed while it started")
	}
	if err := <-runner.ended; !errors.Is(err, context.Canceled) {
		t.Fatalf("the start ended with %v", err)
	}
}

// The log holds what a run began with, and the time each view and action was given.
func TestTheLogHoldsTheTimeAndTheChanceOfARun(t *testing.T) {
	const source = `const loaded = [Date.now(), Math.random(), crypto.randomUUID()];
window.__baba = {
  form: "test/1", about: { name: "fate", description: "Fate" },
  view: (route) => ({ route, title: "Fate", facts: { loaded, now: Date.now() }, actions: [] }),
  act: (action) => action === "no" ? { ok: false, status: 422, reason: String(Date.now()) } : { ok: true, summary: String(Date.now()) },
  dump: () => null, boot: () => {},
};`
	ctx, home := context.Background(), t.TempDir()
	makeSkill(t, home, "fate", source)
	v, _ := startTestVoss(t, Options{DefaultHomeDir: home, WatchSkills: boolPtr(false)})
	opened, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "fate", HomeDir: home})
	if err != nil {
		t.Fatal(err)
	}
	read := func() contracts.ApiViewResponse {
		t.Helper()
		res, err := v.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: opened.BabaID, Full: true})
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	act := func(action string, gen int) contracts.ApiActResponse {
		t.Helper()
		res, err := v.actForAgent(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: action, Gen: gen})
		if err != nil {
			t.Fatal(err)
		}
		return res
	}
	facts := read().Result.View.Facts
	given := []string{fmt.Sprintf("%.0f", facts["now"]), act("yes", 0).Summary, act("no", 1).Reason}
	if _, err := v.reloadBaba(ctx, opened.BabaID, ""); err != nil {
		t.Fatal(err)
	}

	events, err := v.audit.Read(ctx, opened.BabaID)
	if err != nil {
		t.Fatal(err)
	}
	var logged, seeds []string
	var began time.Time
	for _, ev := range events {
		at, err := time.Parse(contracts.TimeLayout, ev.TS)
		if err != nil {
			t.Fatal(err)
		}
		switch {
		case ev.Kind != contracts.AuditKindBaba:
			logged = append(logged, fmt.Sprint(at.UnixMilli()))
		case ev.From == contracts.BabaAsleep:
			if seeds = append(seeds, ev.Seed); len(seeds) == 1 {
				began = at
			}
		case ev.Seed != "":
			t.Errorf("only the start of a run has a seed: %+v", ev)
		}
	}
	if !reflect.DeepEqual(logged, given) {
		t.Fatalf("the log says %v, the program was given %v", logged, given)
	}
	if len(seeds) != 2 || seeds[0] == "" || seeds[0] == seeds[1] {
		t.Fatalf("every run has a seed of its own, got %q", seeds)
	}

	// What the log holds is enough to start the program in the same way again.
	again, err := v.vms.Launch(ctx, contracts.VMSpec{ID: "again", Code: source, Seed: seeds[0], StartedAt: began, Calls: &trial{}})
	if err != nil {
		t.Fatal(err)
	}
	defer endVM(again)
	view, _, err := again.View(ctx, "/", nil)
	if err != nil || !reflect.DeepEqual(view.Facts["loaded"], facts["loaded"]) {
		t.Fatalf("the program loaded with %v, and again with %v (%v)", facts["loaded"], view.Facts["loaded"], err)
	}
}
