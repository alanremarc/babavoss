// Tests for how host calls are recorded: names, outcomes, sizes, waiting, and what must never reach the log.
package hostcalls

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type callBench struct {
	t       *testing.T
	calls   *Runner
	audit   *memAuditLog
	callCtx contracts.CallContext
}

func newCallBench(t *testing.T, declared *contracts.DeclaredPaths, gate contracts.CallGate) *callBench {
	home := canonicalizeHome(t.TempDir())
	audit := newMemAuditLog()
	calls := NewRunner(audit.Append, gate)
	t.Cleanup(func() { _ = calls.Close() })
	return &callBench{t: t, calls: calls, audit: audit, callCtx: contracts.CallContext{
		BabaID: "p-1", Skill: makeTestSkill(home, declared), HomeDir: home,
	}}
}

// name has the firmware name its calls.
func (b *callBench) name(calls ...contracts.NamedCall) { b.callCtx.Skill.About.Calls = calls }

// run executes a call and returns the one event it recorded, with its JSON form.
func (b *callBench) run(method contracts.HostCallName, params any) (contracts.AuditEvent, string, error) {
	b.t.Helper()
	before, _ := b.audit.Read(context.Background(), "p-1")
	_, err := b.calls.Execute(context.Background(), method, params, b.callCtx)
	after, _ := b.audit.Read(context.Background(), "p-1")
	if len(after) != len(before)+1 {
		b.t.Fatalf("expected one event per call, got %d", len(after)-len(before))
	}
	event := after[len(after)-1]
	raw, _ := json.Marshal(event)
	return event, string(raw), err
}

func TestNamedCallRecordsWhatHappened(t *testing.T) {
	b := newCallBench(t, nil, nil)
	b.name(contracts.NamedCall{Call: contracts.CallExec, Label: "Post comment", Kind: contracts.CallKindSend})
	b.callCtx.Cause = contracts.CallCause{ID: "rpc-1", Actor: contracts.AuditActorAgent, Action: "publish", Route: "/draft"}

	event, raw, err := b.run(contracts.CallExec, map[string]any{
		"command": "sh", "args": []string{"-c", "echo OUTPUT; exit 3"}, "stdin": "INPUT",
		"label": "Post comment",
	})
	if err != nil {
		t.Fatal(err)
	}
	if event.Label != "Post comment" || event.Unnamed || event.CallKind != contracts.CallKindSend || event.Target != "sh -c echo OUTPUT; exit 3" ||
		event.Outcome != contracts.CallFailed || event.ExitCode == nil || *event.ExitCode != 3 || event.ResultBytes != len("OUTPUT\n") {
		t.Fatalf("unexpected event: %s", raw)
	}
	if event.Actor != contracts.AuditActorAgent || event.Action != "publish" || event.Route != "/draft" {
		t.Fatalf("the cause was not recorded: %s", raw)
	}
	if strings.Contains(raw, "INPUT") {
		t.Fatalf("stdin leaked: %s", raw)
	}
}

func TestUnnamedCall(t *testing.T) {
	b := newCallBench(t, nil, nil)
	b.name(contracts.NamedCall{Call: contracts.CallNet, Label: "Post", Kind: contracts.CallKindSend})
	event, raw, err := b.run(contracts.CallExec, map[string]any{"command": "sh", "args": []string{"-c", "true", "third"}})
	if err != nil {
		t.Fatal(err)
	}
	if event.Label != "" || !event.Unnamed || event.CallKind != "" || event.Actor != contracts.AuditActorSystem || event.Outcome != contracts.CallOK ||
		event.Target != "sh -c true …" {
		t.Fatalf("unexpected event: %s", raw)
	}

	for given, logged := range map[string]string{"X  y\n": "X y", "Post": "Post"} {
		event, raw, err = b.run(contracts.CallExec, map[string]any{"command": "sh", "args": []string{"-c", "true", "third"}, "label": given})
		if err != nil || !event.Unnamed || event.CallKind != "" || event.Label != logged || event.Target != "sh -c true …" {
			t.Fatalf("label %q is not named for host.exec: %s, %v", given, raw, err)
		}
	}

	if event, raw, _ = b.run(contracts.CallBlueprintRead, nil); event.Unnamed || event.Label != "Read blueprint state" {
		t.Fatalf("a call on blueprint state needs no name: %s", raw)
	}
}

func TestSensitiveAndNetworkRecording(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Reply", "REPLYHEADER")
		w.WriteHeader(http.StatusTeapot)
		_, _ = w.Write([]byte("REPLYBODY"))
	}))
	b := newCallBench(t, nil, nil)
	b.name(
		contracts.NamedCall{Call: contracts.CallNet, Label: "Search", Kind: contracts.CallKindRead},
		contracts.NamedCall{Call: contracts.CallNet, Label: "Search in private", Kind: contracts.CallKindRead, Sensitive: true},
		contracts.NamedCall{Call: contracts.CallExec, Label: "Sign", Kind: contracts.CallKindRun, Sensitive: true},
	)

	params := map[string]any{
		"url": srv.URL + "/a?q=QUERY", "method": "POST", "body": "SENTBODY",
		"headers": map[string]string{"X-Any": "SENTHEADER"}, "label": "Search",
	}
	event, raw, err := b.run(contracts.CallNet, params)
	if err != nil {
		t.Fatal(err)
	}
	if event.HTTPStatus != http.StatusTeapot || event.Outcome != contracts.CallFailed || event.ResultBytes != len("REPLYBODY") ||
		!strings.HasSuffix(event.Target, "/a?q=QUERY") {
		t.Fatalf("unexpected event: %s", raw)
	}
	for _, leak := range []string{"SENTBODY", "SENTHEADER", "REPLYBODY", "REPLYHEADER"} {
		if strings.Contains(raw, leak) {
			t.Fatalf("%s leaked: %s", leak, raw)
		}
	}

	params["label"] = "Search in private"
	if _, raw, _ = b.run(contracts.CallNet, params); strings.Contains(raw, "QUERY") {
		t.Fatalf("sensitive query leaked: %s", raw)
	}
	srv.Close() // a transport error repeats the address, query included
	delete(params, "label")
	if event, raw, err = b.run(contracts.CallNet, params); err == nil || event.Outcome != contracts.CallFailed || strings.Contains(raw, "QUERY") {
		t.Fatalf("unexpected failed request: %s, %v", raw, err)
	}

	event, raw, _ = b.run(contracts.CallExec, map[string]any{"command": "sh", "args": []string{"-c", "true", "HIDDEN"}, "label": "Sign"})
	if strings.Contains(raw, "HIDDEN") || event.Label != "Sign" {
		t.Fatalf("unexpected sensitive exec: %s", raw)
	}
}

func TestGateRefusalsNeverRunTheCall(t *testing.T) {
	var refuse error
	var seen contracts.HostCall
	b := newCallBench(t, nil, func(_ context.Context, call contracts.HostCall) (time.Duration, error) {
		seen = call
		return 90 * time.Second, refuse
	})
	b.name(contracts.NamedCall{Call: contracts.CallExec, Label: "Touch", Kind: contracts.CallKindChange})
	touch := map[string]any{"command": "sh", "args": []string{"-c", "touch ran"}, "label": "Touch", "timeoutMs": 5000}

	for code, outcome := range map[contracts.ErrorCode]contracts.CallOutcome{
		contracts.E_DECLINED: contracts.CallDeclined,
		contracts.E_OFF:      contracts.CallOff,
	} {
		refuse = contracts.HostErrorShape{Code: code, Message: "no"}
		event, raw, err := b.run(contracts.CallExec, touch)
		var shape contracts.HostErrorShape
		if !errors.As(err, &shape) || shape.Code != code || event.Outcome != outcome || event.Code != code {
			t.Fatalf("%s: got error %v, event %s", code, err, raw)
		}
	}
	if _, err := os.Stat(filepath.Join(b.callCtx.HomeDir, "ran")); !os.IsNotExist(err) {
		t.Fatalf("a refused call ran")
	}

	refuse = nil
	event, raw, err := b.run(contracts.CallExec, touch)
	if err != nil || event.Outcome != contracts.CallOK || event.WaitMs != 90_000 {
		t.Fatalf("approved call: %v, %s", err, raw)
	}
	if seen.Label != "Touch" || seen.Kind != contracts.CallKindChange || seen.Target != "sh -c touch ran" || seen.Call != contracts.CallExec {
		t.Fatalf("the gate saw %+v", seen)
	}
}
