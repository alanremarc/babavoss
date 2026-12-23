// Tests babas that cannot start.
package voss

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/vm"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestUnbuiltSkillAndClosingAStuckVM(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()
	var logs syncBuffer

	// Unbuilt .ts skill without dist/
	tsSkillDir := filepath.Join(home, "skills", "unbuilt")
	if err := os.MkdirAll(tsSkillDir, 0o755); err != nil {
		t.Fatalf("mkdir unbuilt: %v", err)
	}
	if err := os.WriteFile(filepath.Join(tsSkillDir, "blueprint.json"), []byte(`{
		"schemaVersion": 1,
		"name": "unbuilt",
		"version": "0.1.0",
		"description": "Unbuilt TS skill",
		"entry": "./blueprint.ts",
		"dist": "./dist"
	}`), 0o600); err != nil {
		t.Fatalf("write blueprint.json: %v", err)
	}
	if err := os.WriteFile(filepath.Join(tsSkillDir, "blueprint.ts"), []byte("const x: number = 1\n"), 0o600); err != nil {
		t.Fatalf("write blueprint.ts: %v", err)
	}

	// A program that never returns
	loopDist := filepath.Join(home, "skills", "loopy", "dist")
	if err := os.MkdirAll(loopDist, 0o755); err != nil {
		t.Fatalf("mkdir loopy dist: %v", err)
	}
	if err := os.WriteFile(filepath.Join(home, "skills", "loopy", "blueprint.json"), []byte(`{
		"schemaVersion": 1,
		"name": "loopy",
		"version": "0.1.0",
		"description": "Loop skill",
		"entry": "./blueprint.ts",
		"dist": "./dist"
	}`), 0o600); err != nil {
		t.Fatalf("write loopy blueprint.json: %v", err)
	}
	if err := os.WriteFile(filepath.Join(loopDist, "blueprint.js"), []byte(`
window.__baba = {
  form: "test/1",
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

	// 1. Browser GET / on unbuilt skill returns 503 explaining dist/ needs building.
	babaResp := doReq(t, http.MethodGet, baseURL(v)+"/", fmt.Sprintf("unbuilt.p-u1.localhost:%d", info.Port), nil, nil)
	babaBody := readBodyString(t, babaResp)
	if babaResp.StatusCode != http.StatusServiceUnavailable {
		t.Fatalf("expected 503 on unbuilt skill browser GET /, got %d body=%s", babaResp.StatusCode, babaBody)
	}
	if !strings.Contains(babaBody, "has not built dist/ yet") {
		t.Fatalf("expected helpful build message on 503, got %q", babaBody)
	}

	// 2. Opening an unbuilt skill returns clear error and logs to LogWriter.
	openBadResp := doReq(t, http.MethodPost, baseURL(v)+"/__api/babas", "", auth, map[string]any{
		"skill":  "unbuilt",
		"babaId": "p-u2",
	})
	openBadBody := readBodyString(t, openBadResp)
	if openBadResp.StatusCode != http.StatusInternalServerError || !strings.Contains(openBadBody, "has not built dist/blueprint.js yet") {
		t.Fatalf("expected 500 with dist/blueprint.js message, got %d body=%s", openBadResp.StatusCode, openBadBody)
	}
	if !strings.Contains(logs.String(), "[voss]") || !strings.Contains(logs.String(), "has not built dist/blueprint.js yet") {
		t.Fatalf("expected structured voss error log in LogWriter, got:\n%s", logs.String())
	}

	// 3. CloseBaba unblocks and tears down a wedged infinite-loop VM cleanly without deadlocking.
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

func (stuckRunner) ReadProgram(string) (string, error) { return "1;", nil }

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
