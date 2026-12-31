// Exercise dynamic discovery and CLI parsing independently of any repository operation.
package player

import (
	"bytes"
	"context"
	"encoding/json"
	"slices"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type fakeCommands struct{ called bool }

func (*fakeCommands) Projects() map[string]string { return map[string]string{"atlas": "studio"} }
func (*fakeCommands) Tools(scope string) []domain.Tool {
	return []domain.Tool{{Name: "media.clip.list", Scope: scope, CLI: true, Checkout: true, Description: "List clips", Input: map[string]string{"clip": "string", "max": "number?", "audio": "boolean?", "wasTitle": "string?"}}, {Name: "private.clip.list"},
		{Name: "media.clip.send", Scope: scope, CLI: true, Description: "Send a clip", Input: map[string]string{"clip": "string"}, Consequence: domain.Consequence{Costs: "It takes 20 euros.", Destroys: "The old one is lost."}}}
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

func TestAt(t *testing.T) {
	for command, want := range map[string]string{
		"tools":                                " | tools",
		"media clip list --at desk":            " | media clip list --at desk",
		"--at desk":                            "desk | ",
		"--at desk:8443 --project atlas tools": "desk:8443 | --project atlas tools",
		"--destroys --costs --at desk media clip": "desk | --destroys --costs media clip",
	} {
		machine, words, err := At(strings.Fields(command))
		if got := machine + " | " + strings.Join(words, " "); err != nil || got != want {
			t.Fatalf("%q: got %q, %v", command, got, err)
		}
	}
	if _, _, err := At([]string{"--costs", "--at"}); err == nil {
		t.Fatal("expected a machine after --at")
	}
	// The words of the command are a list of their own, so the caller's stay as they were.
	args := slices.Grow([]string{"--costs", "--at", "desk", "tools"}, 4)
	if _, _, _ = At(args); strings.Join(args, " ") != "--costs --at desk tools" {
		t.Fatal(args)
	}
}

func TestConsequence(t *testing.T) {
	var buf bytes.Buffer
	c := new(fakeCommands)
	run := func(command string) error { buf.Reset(); return Command(t.Context(), c, strings.Fields(command), &buf) }
	if run("tools") != nil || !strings.Contains(buf.String(), "  --destroys --costs media clip send  Send a clip") {
		t.Fatal(buf.String())
	}
	if run("media clip send --help") != nil || !strings.Contains(buf.String(), "It costs money: It takes 20 euros.\nvoss --destroys --costs [--project name[@worktree]] media clip send --clip <string>") {
		t.Fatal(buf.String())
	}
	for _, words := range []string{"", "--costs ", "--destroys ", "--costs --destroys "} {
		err := run(words + "--project atlas media clip send --clip 042")
		if err == nil || !strings.Contains(err.Error(), "It cannot be undone: The old one is lost.") || !strings.HasSuffix(err.Error(), "voss --destroys --costs") {
			t.Fatal(words, err)
		}
	}
	// The words mean something only where they are true.
	if run("--costs media clip list --clip 042") == nil || c.called {
		t.Fatal("started")
	}
	if err := run("--destroys --costs --project atlas media clip send --clip 042"); err != nil || !c.called {
		t.Fatal(err)
	}
}
