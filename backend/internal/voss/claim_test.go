// Tests that two vosses never run the same baba.
package voss

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestSecondVossDoesNotRunAClaimedBaba(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	other, info := b.start(b.v.dataDir)

	if row := b.row(other, id); row == nil || !row.RunsElsewhere || row.Gen != 1 || row.Status != contracts.BabaAsleep {
		t.Fatalf("listed as %+v", row)
	}
	if row := b.row(b.v, id); row.RunsElsewhere {
		t.Fatal("the voss that runs it calls it elsewhere")
	}
	sentence := fmt.Sprintf("runs in another voss on this computer (http://localhost:%d/)", b.info.Port)
	for _, req := range []struct {
		method, path string
		body         any
	}{
		{"POST", "/__api/babas/" + id + "/open", nil},
		{"POST", "/__api/babas/" + id + "/fork", nil},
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
	b.act(b.v, id, "inc", 1)

	b.close(b.v, id)
	b.expect(other, id, "v1", 2, 2)
	if _, err := b.v.viewForAgent(context.Background(), contracts.ApiViewRequest{BabaID: id}); err == nil || !strings.Contains(err.Error(), "another voss") {
		t.Fatalf("the first voss took it back: %v", err)
	}
	b.act(other, id, "inc", 2)
	b.close(other, id)
	b.expect(b.v, id, "v1", 3, 3)
}

func TestClaimOfAVossThatIsGoneIsFree(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.close(b.v, id)

	ended := exec.Command("true")
	if err := ended.Run(); err != nil {
		t.Skip("no process to end here")
	}
	for name, claim := range map[string]contracts.RuntimeClaim{
		"its process ended":                 {PID: ended.Process.Pid, StartedAt: "2026-01-01T00:00:00.000Z", Port: b.info.Port},
		"its process id is another program": {PID: os.Getpid(), StartedAt: "2026-01-01T00:00:00.000Z", Port: 1},
		"its port is another voss":          {PID: os.Getpid(), StartedAt: "2026-01-01T00:00:00.000Z", Port: b.info.Port},
	} {
		if err := b.v.saves.SetClaim(id, &claim); err != nil {
			t.Fatal(err)
		}
		if row := b.row(b.v, id); row.RunsElsewhere {
			t.Fatalf("%s: still counted as running", name)
		}
		b.expect(b.v, id, "v1", 1, 1)
		if now := b.claim(id); now == nil || *now != b.v.ownClaim() {
			t.Fatalf("%s: claim = %+v", name, now)
		}
		b.close(b.v, id)
		if now := b.claim(id); now != nil {
			t.Fatalf("%s: claim %+v stayed after closing", name, now)
		}
	}
}
