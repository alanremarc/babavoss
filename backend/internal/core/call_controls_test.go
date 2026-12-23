// Tests for the rules that set auto, ask, or off for a host call.
package core

import (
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
	merged := MergeSettingsLayers(contracts.SettingsLayers{
		Person: contracts.StudioSettingsPatch{Calls: rule("ask", "off")},
		Home:   &contracts.StudioSettingsPatch{Calls: rule("", "ask")},
		Local:  &contracts.StudioSettingsPatch{Calls: rule("off", "")},
	}, contracts.LayerFiles{})
	if got := merged.Effective.Calls.Labels["Post"]; got != (contracts.CallRule{Person: "off", Agent: "ask"}) {
		t.Fatalf("each value must come from its nearest layer, got %+v", got)
	}

	clean := sanitizeCallControls(&contracts.CallControls{
		Kinds:  map[contracts.CallKind]contracts.CallRule{"teleport": {Person: "off"}, "send": {Person: "never", Agent: "off"}},
		Labels: map[string]contracts.CallRule{"": {Person: "off"}, "Empty": {}},
	})
	if len(clean.Kinds) != 1 || clean.Kinds["send"] != (contracts.CallRule{Agent: "off"}) || clean.Labels != nil {
		t.Fatalf("unexpected sanitized controls: %+v", clean)
	}
}
