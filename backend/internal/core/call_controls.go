// Pure rules for what happens to a host call before it runs: the name its firmware gives it, and the controls that set auto, ask, or off.
package core

import (
	"slices"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	maxCallLabelRunes  = 80
	maxCallTargetRunes = 240
	maxCallReasonRunes = 300
	redacted           = "•••"
)

func foldAndCap(text string, limit int) string {
	runes := []rune(strings.Join(strings.Fields(text), " "))
	if len(runes) > limit {
		return string(runes[:limit-1]) + "…"
	}
	return string(runes)
}

// NameCall finds the name of a host call: the entry its firmware lists for the same call and label, or the voss's own for
// blueprint state. It reports false for a call the firmware never named.
func NameCall(named []contracts.NamedCall, call contracts.HostCallName, label string) (contracts.NamedCall, bool) {
	if own, ok := blueprintCallName(call); ok {
		return own, true
	}
	for _, one := range named {
		if one.Call == call && one.Label == label {
			return one, true
		}
	}
	return contracts.NamedCall{}, false
}

// CleanCallLabel folds the label a program gave a call to one short line for the log.
func CleanCallLabel(label string) string {
	return foldAndCap(label, maxCallLabelRunes)
}

// ResolveCallControl decides what happens before a call runs: the label's rule, then the kind's rule, then the default.
func ResolveCallControl(controls contracts.CallControls, label string, kind contracts.CallKind, byAgent bool) contracts.CallControl {
	pick := func(rule contracts.CallRule) contracts.CallControl {
		if byAgent {
			return rule.Agent
		}
		return rule.Person
	}
	if label != "" {
		if control := pick(controls.Labels[label]); control != "" {
			return control
		}
	}
	if control := pick(controls.Kinds[kind]); control != "" {
		return control
	}
	if byAgent && kind == contracts.CallKindSend {
		return contracts.CallAsk
	}
	return contracts.CallAuto
}

// sanitizeCallControls drops unknown kinds, unknown values, and empty rules. It returns nil when nothing is left.
func sanitizeCallControls(raw *contracts.CallControls) *contracts.CallControls {
	if raw == nil {
		return nil
	}
	valid := func(c contracts.CallControl) contracts.CallControl {
		switch c {
		case contracts.CallAuto, contracts.CallAsk, contracts.CallControlOff:
			return c
		default:
			return ""
		}
	}
	var out contracts.CallControls
	for kind, rule := range raw.Kinds {
		clean := contracts.CallRule{Person: valid(rule.Person), Agent: valid(rule.Agent)}
		if clean == (contracts.CallRule{}) || !slices.Contains(contracts.CallKinds, kind) {
			continue
		}
		if out.Kinds == nil {
			out.Kinds = map[contracts.CallKind]contracts.CallRule{}
		}
		out.Kinds[kind] = clean
	}
	for label, rule := range raw.Labels {
		clean := contracts.CallRule{Person: valid(rule.Person), Agent: valid(rule.Agent)}
		label = foldAndCap(label, maxCallLabelRunes)
		if clean == (contracts.CallRule{}) || label == "" {
			continue
		}
		if out.Labels == nil {
			out.Labels = map[string]contracts.CallRule{}
		}
		out.Labels[label] = clean
	}
	if out.Kinds == nil && out.Labels == nil {
		return nil
	}
	return &out
}

// OverlayCallControls lays the values set in top over base, one value at a time, without changing either.
func OverlayCallControls(base contracts.CallControls, top *contracts.CallControls) contracts.CallControls {
	if top == nil {
		return base
	}
	return contracts.CallControls{
		Kinds:  overlayRules(base.Kinds, top.Kinds),
		Labels: overlayRules(base.Labels, top.Labels),
	}
}

func overlayRules[K comparable](base, top map[K]contracts.CallRule) map[K]contracts.CallRule {
	if len(base)+len(top) == 0 {
		return nil
	}
	out := make(map[K]contracts.CallRule, len(base)+len(top))
	for key, rule := range base {
		out[key] = rule
	}
	for key, rule := range top {
		merged := out[key]
		if rule.Person != "" {
			merged.Person = rule.Person
		}
		if rule.Agent != "" {
			merged.Agent = rule.Agent
		}
		out[key] = merged
	}
	return out
}
