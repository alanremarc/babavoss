// Exercise dynamic discovery and CLI parsing independently of any repository operation.
package player

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type fakeCommands struct{ called bool }

func (*fakeCommands) Projects() map[string]string { return map[string]string{"atlas": "studio"} }
func (*fakeCommands) Tools(scope string) []domain.Tool {
	return []domain.Tool{{Name: "media.clip.list", Scope: scope, CLI: true, Checkout: true, Description: "List clips", Input: map[string]string{"clip": "string", "max": "number?", "audio": "boolean?", "wasTitle": "string?"}}, {Name: "private.clip.list"}}
}
func (c *fakeCommands) InvokeCLI(_ context.Context, scope, tree, name string, data json.RawMessage) (json.RawMessage, error) {
	c.called = true
	return json.Marshal([]any{scope, tree, name, data})
}
func TestCommand(t *testing.T) {
	var buf bytes.Buffer
	c := new(fakeCommands)
	run := func(command string) error { buf.Reset(); return Command(t.Context(), c, strings.Fields(command), &buf) }
	if run("tools") != nil || !strings.Contains(buf.String(), "media clip list") || strings.Contains(buf.String(), "private") {
		t.Fatal(buf.String())
	}
	if run("media clip list --help") != nil || !strings.Contains(buf.String(), "[--audio <boolean>] --clip <string> [--max <number>] [--was-title <string>]") || c.called {
		t.Fatal(buf.String())
	}
	if run("--project missing media clip list") == nil || run("media clip list --clip 1 --clip 2") == nil || c.called {
		t.Fatal("invalid command")
	}
	if run("--project atlas@cut media clip list --clip 042 --max 3 --audio false --was-title Pier") != nil || strings.TrimSpace(buf.String()) != `["studio","cut","media.clip.list",{"audio":false,"clip":"042","max":3,"wasTitle":"Pier"}]` {
		t.Fatal(buf.String())
	}
}
