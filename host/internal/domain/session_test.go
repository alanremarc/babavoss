// Tests for the JSON a session travels as.
package domain

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestExportRoundTrip(t *testing.T) {
	session := Session{
		SessionID: "s1", Name: "kizi", Title: "Auth flow", Skill: "canvas", Source: "github:o/r/skills/canvas", Schema: "canvas/2",
		Hash: "h", Gen: 14, Workdir: "/w", State: json.RawMessage(`{"n":1}`),
	}
	raw, err := json.Marshal(session.Export())
	if err != nil {
		t.Fatal(err)
	}
	want := `{"skill":"canvas","source":"github:o/r/skills/canvas","schema":"canvas/2","title":"Auth flow","gen":14,"state":{"n":1},"name":"kizi","workdir":"/w"}`
	if string(raw) != want {
		t.Fatalf("got  %s\nwant %s", raw, want)
	}
	var back ExportedSession
	if err := json.Unmarshal(raw, &back); err != nil || back.Validate() != nil {
		t.Fatalf("an export must be importable: %v, %v", err, back.Validate())
	}
}

func TestExportedSessionValidate(t *testing.T) {
	if err := (ExportedSession{Skill: "canvas", State: json.RawMessage("null")}).Validate(); err != nil {
		t.Fatalf("a session without state needs no schema: %v", err)
	}
	err := ExportedSession{Skill: "Bad Skill", Name: "a b", Gen: -1, State: json.RawMessage(`{`)}.Validate()
	if err == nil {
		t.Fatal("must fail")
	}
	for _, word := range []string{"skill", "name", "gen", "state", "schema"} {
		if !strings.Contains(err.Error(), word+" must") {
			t.Errorf("the error must name %s: %v", word, err)
		}
	}
}
