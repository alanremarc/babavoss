// Tests for how host calls are recorded: labels, outcomes, sizes, waiting, and what must never reach the log.
package capabilities

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type callBench struct {
	t     *testing.T
	caps  *DaemonHostCapabilities
	audit *memAuditLog
	sctx  contracts.HostSyscallContext
}

func newCallBench(t *testing.T, declared *contracts.CapabilityDeclarations, gate contracts.CallGate) *callBench {
	workspace := canonicalizeWorkspace(t.TempDir())
	audit := newMemAuditLog()
	caps := NewDaemonHostCapabilities(audit, gate)
	t.Cleanup(func() { _ = caps.Close() })
	return &callBench{t: t, caps: caps, audit: audit, sctx: contracts.HostSyscallContext{
		TaskID: "p-1", Skill: makeTestSkill(workspace, declared), WorkspaceRoot: workspace,
	}}
}

// run executes a call and returns the one event it recorded, with its JSON form.
func (b *callBench) run(method contracts.CapabilityName, params any) (contracts.AuditEvent, string, error) {
	b.t.Helper()
	before, _ := b.audit.Read(context.Background(), "p-1")
	_, err := b.caps.Execute(context.Background(), method, params, b.sctx)
	after, _ := b.audit.Read(context.Background(), "p-1")
	if len(after) != len(before)+1 {
		b.t.Fatalf("expected one event per call, got %d", len(after)-len(before))
	}
	event := after[len(after)-1]
	raw, _ := json.Marshal(event)
	return event, string(raw), err
}

var shellCaps = &contracts.CapabilityDeclarations{
	Exec: &contracts.ExecCapabilityScope{Commands: []string{"sh"}},
}

func TestLabelledCallRecordsWhatHappened(t *testing.T) {
	b := newCallBench(t, shellCaps, nil)
	b.sctx.Cause = contracts.CallCause{ID: "rpc-1", Actor: contracts.AuditActorAgent, Handle: "publish", Route: "/draft"}

	event, raw, err := b.run(contracts.CapExec, map[string]any{
		"command": "sh", "args": []string{"-c", "echo OUTPUT; exit 3"}, "stdin": "INPUT",
		"label": "Post  comment\n", "kind": "send",
	})
	if err != nil {
		t.Fatal(err)
	}
	if event.Label != "Post comment" || event.CallKind != contracts.CallKindSend || event.Target != "sh -c echo OUTPUT; exit 3" ||
		event.Outcome != contracts.CallFailed || event.ExitCode == nil || *event.ExitCode != 3 || event.ResultBytes != len("OUTPUT\n") {
		t.Fatalf("unexpected event: %s", raw)
	}
	if event.Actor != contracts.AuditActorAgent || event.Handle != "publish" || event.Route != "/draft" {
		t.Fatalf("the cause was not recorded: %s", raw)
	}
	if strings.Contains(raw, "INPUT") {
		t.Fatalf("stdin leaked: %s", raw)
	}
}

func TestOldStyleUnlabelledCall(t *testing.T) {
	b := newCallBench(t, shellCaps, nil)
	event, raw, err := b.run(contracts.CapExec, map[string]any{"command": "sh", "args": []string{"-c", "true", "third"}})
	if err != nil {
		t.Fatal(err)
	}
	if event.Label != "" || event.CallKind != "" || event.Actor != contracts.AuditActorSystem || event.Outcome != contracts.CallOK ||
		event.Target != "sh -c true …" {
		t.Fatalf("unexpected event: %s", raw)
	}

	event, _, err = b.run(contracts.CapExec, map[string]any{"command": "sh", "args": []string{"-c", "true"}, "label": "X", "kind": "teleport"})
	if err != nil || event.CallKind != "" || event.Label != "X" {
		t.Fatalf("an unknown kind must not stop the call: %+v, %v", event, err)
	}
}

func TestSensitiveAndNetworkRecording(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Reply", "REPLYHEADER")
		w.WriteHeader(http.StatusTeapot)
		_, _ = w.Write([]byte("REPLYBODY"))
	}))
	parsed, _ := url.Parse(srv.URL)
	b := newCallBench(t, &contracts.CapabilityDeclarations{
		Net:  &contracts.NetCapabilityScope{Hosts: []string{parsed.Host}},
		Exec: shellCaps.Exec,
	}, nil)

	params := map[string]any{
		"url": srv.URL + "/a?q=QUERY", "method": "POST", "body": "SENTBODY",
		"headers": map[string]string{"X-Any": "SENTHEADER"}, "label": "Search", "kind": "read",
	}
	event, raw, err := b.run(contracts.CapNet, params)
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

	params["sensitive"] = true
	if _, raw, _ = b.run(contracts.CapNet, params); strings.Contains(raw, "QUERY") {
		t.Fatalf("sensitive query leaked: %s", raw)
	}
	srv.Close() // a transport error repeats the address, query included
	delete(params, "sensitive")
	delete(params, "label")
	if event, raw, err = b.run(contracts.CapNet, params); err == nil || event.Outcome != contracts.CallFailed || strings.Contains(raw, "QUERY") {
		t.Fatalf("unexpected failed request: %s, %v", raw, err)
	}

	event, raw, _ = b.run(contracts.CapExec, map[string]any{"command": "sh", "args": []string{"-c", "true", "HIDDEN"}, "label": "Sign", "sensitive": true})
	if strings.Contains(raw, "HIDDEN") || event.Label != "Sign" {
		t.Fatalf("unexpected sensitive exec: %s", raw)
	}
}

func TestGateRefusalsNeverRunTheCall(t *testing.T) {
	var refuse error
	var seen contracts.HostCall
	b := newCallBench(t, shellCaps, func(_ context.Context, call contracts.HostCall) (time.Duration, error) {
		seen = call
		return 90 * time.Second, refuse
	})
	touch := map[string]any{"command": "sh", "args": []string{"-c", "touch ran"}, "label": "Touch", "kind": "change", "timeoutMs": 5000}

	for code, outcome := range map[contracts.ErrorCode]contracts.CallOutcome{
		contracts.E_DECLINED: contracts.CallDeclined,
		contracts.E_OFF:      contracts.CallOff,
	} {
		refuse = NewCapabilityDeniedError(contracts.SurfaceErrorShape{Code: code, Message: "no"})
		event, raw, err := b.run(contracts.CapExec, touch)
		var shape contracts.SurfaceErrorShape
		if !errors.As(err, &shape) || shape.Code != code || event.Outcome != outcome || event.Code != code {
			t.Fatalf("%s: got error %v, event %s", code, err, raw)
		}
	}
	if _, err := os.Stat(filepath.Join(b.sctx.WorkspaceRoot, "ran")); !os.IsNotExist(err) {
		t.Fatalf("a refused call ran")
	}

	refuse = nil
	event, raw, err := b.run(contracts.CapExec, touch)
	if err != nil || event.Outcome != contracts.CallOK || event.WaitMs != 90_000 {
		t.Fatalf("approved call: %v, %s", err, raw)
	}
	if seen.Label != "Touch" || seen.Kind != contracts.CallKindChange || seen.Target != "sh -c touch ran" || seen.Capability != contracts.CapExec {
		t.Fatalf("the gate saw %+v", seen)
	}
}
