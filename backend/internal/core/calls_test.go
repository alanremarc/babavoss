// Unit tests for host call controls, readable targets, and credential redaction.
package core

import (
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestResolveCallControlPrecedence(t *testing.T) {
	const (
		auto, ask, off = contracts.CallAuto, contracts.CallAsk, contracts.CallControlOff
		send, read     = contracts.CallKindSend, contracts.CallKindRead
	)
	set := contracts.CallControls{
		Kinds: map[contracts.CallKind]contracts.CallRule{
			send: {Person: ask, Agent: off},
			read: {Agent: ask},
		},
		Labels: map[string]contracts.CallRule{
			"Post comment": {Agent: auto},
			"Read secrets": {Person: off},
		},
	}
	for _, tc := range []struct {
		name     string
		controls contracts.CallControls
		label    string
		kind     contracts.CallKind
		byAgent  bool
		want     contracts.CallControl
	}{
		{"default send by a person", contracts.CallControls{}, "Post", send, false, auto},
		{"default send by an agent", contracts.CallControls{}, "Post", send, true, ask},
		{"default run by an agent", contracts.CallControls{}, "Build", contracts.CallKindRun, true, auto},
		{"unlabelled by an agent", contracts.CallControls{}, "", "", true, auto},
		{"kind for an agent", set, "Other", send, true, off},
		{"kind for a person", set, "Other", send, false, ask},
		{"label beats kind", set, "Post comment", send, true, auto},
		{"label without this value falls to kind", set, "Post comment", send, false, ask},
		{"the two values are independent", set, "Read secrets", read, true, ask},
		{"label off for a person", set, "Read secrets", read, false, off},
		{"unlabelled ignores rules", set, "", "", true, auto},
	} {
		if got := ResolveCallControl(tc.controls, tc.label, tc.kind, tc.byAgent); got != tc.want {
			t.Errorf("%s: got %q, want %q", tc.name, got, tc.want)
		}
	}
}

func TestCallControlLayers(t *testing.T) {
	rule := func(person, agent contracts.CallControl) *contracts.CallControls {
		return &contracts.CallControls{Labels: map[string]contracts.CallRule{"Post": {Person: person, Agent: agent}}}
	}
	merged := MergeSettingsLayers(SettingsLayerInputs{
		User:    &contracts.StudioSettingsPatch{Calls: rule("ask", "off")},
		Project: &contracts.StudioSettingsPatch{Calls: rule("", "ask")},
		Local:   &contracts.StudioSettingsPatch{Calls: rule("off", "")},
	}, contracts.LayerFiles{})
	if got := merged.Effective.Calls.Labels["Post"]; got != (contracts.CallRule{Person: "off", Agent: "ask"}) {
		t.Fatalf("each value must come from its nearest layer, got %+v", got)
	}

	clean := SanitizeCallControls(&contracts.CallControls{
		Kinds:  map[contracts.CallKind]contracts.CallRule{"teleport": {Person: "off"}, "send": {Person: "never", Agent: "off"}},
		Labels: map[string]contracts.CallRule{"": {Person: "off"}, "Empty": {}},
	})
	if len(clean.Kinds) != 1 || clean.Kinds["send"] != (contracts.CallRule{Agent: "off"}) || clean.Labels != nil {
		t.Fatalf("unexpected sanitized controls: %+v", clean)
	}
}

func TestCallTargets(t *testing.T) {
	labelled := contracts.CallLabel{Label: "Post", Kind: contracts.CallKindSend}
	sensitive := contracts.CallLabel{Label: "Post", Sensitive: true}
	none := contracts.CallLabel{}

	for name, pair := range map[string][2]string{
		"labelled exec":        {ExecTarget("glab", []string{"mr", "note", "42", "-m", "hi"}, labelled), "glab mr note 42 -m hi"},
		"unlabelled exec":      {ExecTarget("glab", []string{"mr", "note", "42", "-m", "hi"}, none), "glab mr note …"},
		"sensitive exec":       {ExecTarget("glab", []string{"mr", "note"}, sensitive), "glab (arguments hidden)"},
		"labelled net":         {NetTarget("post", "https://x.io/a?page=2", labelled), "POST https://x.io/a?page=2"},
		"unlabelled net":       {NetTarget("", "https://x.io/a?page=2", none), "GET https://x.io/a"},
		"sensitive net":        {NetTarget("GET", "https://x.io/a?page=2", sensitive), "GET https://x.io/a"},
		"sensitive path":       {PathTarget("/home/me/diary.md", sensitive), "(path hidden)"},
		"token flag":           {ExecTarget("cli", []string{"--token", "abc123", "go"}, labelled), "cli --token ••• go"},
		"token flag inline":    {ExecTarget("cli", []string{"--api-key=abc123"}, labelled), "cli --api-key=•••"},
		"header argument":      {ExecTarget("curl", []string{"-H", "X-Any: abc123", "u"}, labelled), "curl -H ••• u"},
		"credential in a url":  {NetTarget("GET", "https://me:pw@x.io/a?token=abc123&page=2", labelled), "GET https://x.io/a?token=•••&page=2"},
		"flag without a value": {ExecTarget("cli", []string{"--token", "--json"}, labelled), "cli --token --json"},
	} {
		if pair[0] != pair[1] {
			t.Errorf("%s: got %q, want %q", name, pair[0], pair[1])
		}
	}

	long := ExecTarget("echo", []string{strings.Repeat("a", 5000)}, labelled)
	if n := len([]rune(long)); n > maxCallTargetRunes || !strings.HasSuffix(long, "…") {
		t.Fatalf("expected a truncated target, got %d runes", n)
	}
}

func TestRedactCredentials(t *testing.T) {
	for _, secret := range []string{
		"ghp_abcdefghijklmnop1234", "glpat-abcdefghij1234", "sk-abcdefghijklmnop1234", "AKIAABCDEFGHIJKLMNOP",
		"eyJhbGciOiJI.eyJzdWIiOiIx.SflKxwRJSM", "Bearer abcdefgh12345",
	} {
		if got := RedactCredentials("before " + secret + " after"); strings.Contains(got, secret) || !strings.HasSuffix(got, " after") {
			t.Errorf("%q was not hidden: %q", secret, got)
		}
	}
	for _, plain := range []string{"git commit -m tokenizer", "src/passwords.md", "gh pr view 42"} {
		if got := RedactCredentials(plain); got != plain {
			t.Errorf("%q must stay readable, got %q", plain, got)
		}
	}
	if got := CallFailureReason("login failed for password=hunter2", contracts.CallLabel{}); strings.Contains(got, "hunter2") {
		t.Errorf("reason leaks a credential: %q", got)
	}
}
