// Tests for reading what a firmware says of itself, and for the name of a version.
package core

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestCheckAbout(t *testing.T) {
	about, err := CheckAbout(map[string]any{
		"name":        "notes",
		"description": "Stateful notes",
		"version":     "0.1.0",
		"settings":    true,
		"coopCoep":    true,
		"paths":       map[string]any{"write": []any{"$BABA_HOME/notes/**"}},
		"calls": []any{
			map[string]any{"call": "host.fs.write", "label": "Export", "kind": "change"},
			map[string]any{"call": "host.net", "label": "Post it", "kind": "send", "sensitive": true},
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	if about.Name != "notes" || about.Description != "Stateful notes" || about.Version != "0.1.0" || !about.Settings || !about.CoopCoep {
		t.Fatalf("about = %+v", about)
	}
	if want := []contracts.NamedCall{
		{Call: contracts.CallFsWrite, Label: "Export", Kind: contracts.CallKindChange},
		{Call: contracts.CallNet, Label: "Post it", Kind: contracts.CallKindSend, Sensitive: true},
	}; !slices.Equal(about.Calls, want) {
		t.Fatalf("calls = %+v", about.Calls)
	}
	if got := about.Paths.For(contracts.CallFsWrite); !slices.Equal(got, []string{"$BABA_HOME/notes/**"}) {
		t.Fatalf("paths to write = %v", got)
	}
	if got := about.Paths.For(contracts.CallFsRead); got != nil {
		t.Fatalf("paths to read = %v, want none", got)
	}

	if _, err := CheckAbout(map[string]any{"name": "a", "description": "b"}); err != nil {
		t.Fatalf("a name and a description are enough: %v", err)
	}

	_, err = CheckAbout(map[string]any{
		"name":        "Bad_Name",
		"description": " ",
		"version":     1,
		"settings":    "yes",
		"coopCoep":    "no",
		"paths":       map[string]any{"host.exec": []any{"git"}, "read": []any{}},
	})
	if err == nil {
		t.Fatal("an unusable about was taken")
	}
	for _, part := range []string{"about.name", "about.description", "about.version", "about.settings", "about.coopCoep", `"host.exec"`, "about.paths.read"} {
		if !strings.Contains(err.Error(), part) {
			t.Errorf("%q does not name %s", err, part)
		}
	}
	for _, raw := range []any{nil, "notes", []any{}} {
		if _, err := CheckAbout(raw); err == nil {
			t.Errorf("CheckAbout(%v) was taken", raw)
		}
	}
}

func TestCheckAboutTeachesHowToNameACall(t *testing.T) {
	named := func(more map[string]any) map[string]any {
		entry := map[string]any{"call": "host.exec", "label": "Build", "kind": "run"}
		for key, value := range more {
			entry[key] = value
		}
		return entry
	}
	for want, calls := range map[string]any{
		"about.calls must be an array":                    map[string]any{},
		"about.calls[0] must be an object":                []any{"host.exec"},
		`about.calls[0].call must be one of host.fs.read`: []any{named(map[string]any{"call": "exec"})},
		"host.blueprint.read, which needs no name":        []any{named(map[string]any{"call": "host.blueprint.read"})},
		"kind must be one of read, change, send, run":     []any{named(map[string]any{"kind": "teleport"})},
		"about.calls[0].label must be one line":           []any{named(map[string]any{"label": " Build\n"})},
		`about.calls[1].label "Build" is taken`:           []any{named(nil), named(map[string]any{"call": "host.net"})},
		"about.calls[0].sensitive must be true or false":  []any{named(map[string]any{"sensitive": "yes"})},
		`about.calls[0] has no key "sensitve": it takes`:  []any{named(map[string]any{"sensitve": true})},
	} {
		_, err := CheckAbout(map[string]any{"name": "a", "description": "b", "calls": calls})
		if err == nil || !strings.Contains(err.Error(), want) {
			t.Errorf("calls %v: got %v, want %q", calls, err, want)
		}
	}
}

func TestBlobHashIsGitsOwn(t *testing.T) {
	// What git prints for an empty file, everywhere.
	if got := BlobHash(nil); got != "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391" {
		t.Fatalf("hash of an empty file = %s", got)
	}
	git, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git is not installed")
	}
	content := []byte("window.__baba = {}\r\n// ünïcode\x00\n")
	file := filepath.Join(t.TempDir(), "blueprint.js")
	if err := os.WriteFile(file, content, 0o600); err != nil {
		t.Fatal(err)
	}
	out, err := exec.Command(git, "hash-object", "--no-filters", file).Output()
	if err != nil {
		t.Fatal(err)
	}
	if got, want := BlobHash(content), strings.TrimSpace(string(out)); got != want {
		t.Fatalf("hash = %s, git says %s", got, want)
	}
}
