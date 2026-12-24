// Tests for what a program declares of itself.
package domain

import (
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func TestValidateSchemas(t *testing.T) {
	active, err := ValidateSchemas([]string{"canvas/1", "canvas/2"})
	if err != nil || active != "canvas/2" {
		t.Fatalf("got %q, %v", active, err)
	}
	for _, bad := range [][]string{nil, {""}, {"a/1", "a/1"}, {"a 1"}} {
		if _, err := ValidateSchemas(bad); err == nil {
			t.Errorf("%q must fail", bad)
		}
	}
	if !SupportsSchema([]string{"a/1", "a/2"}, "a/1") || SupportsSchema([]string{"a/1"}, "a/3") || SupportsSchema([]string{"a/1"}, "") {
		t.Fatal("a schema is supported exactly when it is listed")
	}
}

func TestValidateAbout(t *testing.T) {
	good := ProgramAbout{
		Name: "canvas", Description: "Draws",
		Paths: &DeclaredPaths{Read: []string{"**/*.md", "notes", "."}, Write: []string{"{a,b}/*.json"}},
		Calls: []HostCallDecl{{Call: CallNet, Label: "Sync"}, {Call: CallExec, Label: "Sync"}},
	}
	if err := ValidateAbout(good); err != nil {
		t.Fatal(err)
	}

	err := ValidateAbout(ProgramAbout{
		Name: "My Canvas", Description: " ",
		Paths: &DeclaredPaths{Read: []string{"", "/etc/**"}, Write: []string{"../x"}, Watch: []string{"[a"}},
		Calls: []HostCallDecl{{Call: "host.gpu", Label: "a\nb"}, {Call: CallNet, Label: "x"}, {Call: CallNet, Label: "x"}},
	})
	var failure *Error
	if !errors.As(err, &failure) || failure.Code != E_PROGRAM {
		t.Fatalf("got %v", err)
	}
	for _, at := range []string{
		"about.name", "about.description", "about.paths.read[0]", "about.paths.read[1]", "about.paths.write[0]",
		"about.paths.watch[0]", "about.calls[0].call", "about.calls[0].label", "about.calls[2] repeats",
	} {
		if !strings.Contains(err.Error(), at) {
			t.Errorf("the error must name %s: %v", at, err)
		}
	}
}

func TestSessionViewJSONHasNoNullLists(t *testing.T) {
	raw, err := json.Marshal(&SessionView{Route: "/", Title: "t"})
	if err != nil || string(raw) != `{"route":"/","title":"t","facts":{},"actions":[]}` {
		t.Fatalf("got %s, %v", raw, err)
	}
}

func TestHashProgram(t *testing.T) {
	if got := HashProgram([]byte("abc")); got != "a9993e364706816aba3e25717850c26c9cd0d89d" {
		t.Fatalf("got %s", got)
	}
}
