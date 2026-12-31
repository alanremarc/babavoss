// Confirm that identity, validation, execution and auditing agree at the shared boundary.
package player

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type operations struct {
	sample
	tool   domain.Tool
	runs   int
	result string
}

func (a *operations) Tools(scope string) []domain.Tool {
	if scope != a.tool.Scope {
		return nil
	}
	return []domain.Tool{a.tool}
}
func (a *operations) List() []domain.Baba {
	return []domain.Baba{{ID: "project/repository/github", ToolVersion: "v1"}}
}
func (a *operations) Execute(_ context.Context, _ domain.Tool, _ string, _ domain.Invocation, _ json.RawMessage) (json.RawMessage, error) {
	a.runs++
	if a.result == "" {
		return nil, errors.New("sensitive exception")
	}
	return json.RawMessage(a.result), nil
}

func TestInvoke(t *testing.T) {
	const name = "repository.test.search"
	ops := &operations{tool: domain.Tool{Scope: "project", Owner: "repository", Name: name, Version: "v1", CLI: true, Babas: []string{"github"}, Input: map[string]string{"q": "string", "limit": "number?"}}}
	if err := json.Unmarshal([]byte(`{"array":{"fields":{"label":"string"}}}`), &ops.tool.Output); err != nil {
		t.Fatal(err)
	}
	db := memory{values: map[string]json.RawMessage{}}
	p := Player{Applications: ops, Data: db}
	const good = `{"q":"sensitive input"}`
	ops.result = `[{"label":"sensitive output"}]`
	call := func(version, input string) error {
		_, err := p.Run(t.Context(), domain.Request{Entry: domain.Entry{URL: "/atlas/github"}, Op: "invoke", Name: name, Version: version, Value: json.RawMessage(input)})
		return err
	}
	if err := call("v1", good); err != nil {
		t.Fatal(err)
	}
	if _, err := p.InvokeCLI(t.Context(), "project", "", name, json.RawMessage(good)); err != nil {
		t.Fatal(err)
	}
	check := func(err error, why string) {
		t.Helper()
		if err == nil || !strings.HasPrefix(err.Error(), why+" (") || strings.Contains(err.Error(), "sensitive") {
			t.Fatal(why, err)
		}
	}
	check(call("old", good), "access_denied")
	for _, bad := range []string{"null", "{}", `{"q":1}`, `{"q":"sensitive","extra":true}`, `{"q":"x","limit":null}`} {
		check(call("v1", bad), "invalid_input")
	}
	large := `{"q":"` + strings.Repeat("x", 64<<10) + `"}`
	check(call("v1", large), "input_too_large")
	ops.tool.Source.Kind = "command"
	if err := call("v1", large); err != nil {
		t.Fatal(err)
	}
	ops.tool.Source.Kind = ""
	_, err := p.fromBaba(t.Context(), "browser", "project/repository/deployment", name, "v1", json.RawMessage(good))
	check(err, "access_denied")
	ops.tool.CLI = false
	_, err = p.InvokeCLI(t.Context(), "project", "", name, json.RawMessage(good))
	check(err, "access_denied")
	if ops.runs != 3 {
		t.Fatal(ops.runs)
	}
	ops.result = `[{"label":"x","unexpected":true}]`
	check(call("v1", good), "invalid_result")
	ops.result = ""
	check(call("v1", good), "execution_failed")
	left, leave := context.WithCancel(t.Context())
	leave()
	_, err = p.fromBaba(left, "browser", "project/repository/github", name, "v1", json.RawMessage(good))
	check(err, "cancelled")
	if len(db.values) != 15 {
		t.Fatal(len(db.values))
	}
	for k, v := range db.values {
		var e evidence
		if json.Unmarshal(v, &e) != nil || k != "invocation"+e.ID || e.Outcome == "started" || e.Operation != name || e.Version != "v1" || strings.Contains(string(v), "sensitive") {
			t.Fatal(string(v))
		}
	}
}

func TestFromDevice(t *testing.T) {
	const name = "repository.test.search"
	ops := &operations{tool: domain.Tool{Scope: "project", Owner: "repository", Name: name, Version: "v1", CLI: true, Input: map[string]string{"q": "string"}}, result: `[{"label":"x"}]`}
	if err := json.Unmarshal([]byte(`{"array":{"fields":{"label":"string"}}}`), &ops.tool.Output); err != nil {
		t.Fatal(err)
	}
	db := memory{values: map[string]json.RawMessage{}}
	if _, err := (FromDevice{&Player{Applications: ops, Data: db}}).InvokeCLI(t.Context(), "project", "", name, json.RawMessage(`{"q":"x"}`)); err != nil {
		t.Fatal(err)
	}
	for _, v := range db.values {
		var e evidence
		if json.Unmarshal(v, &e) != nil || e.Interface != "cli" || e.Caller != "device" || len(db.values) != 1 {
			t.Fatal("expected one call of a command line, recorded as sent from a device", string(v))
		}
	}
}
