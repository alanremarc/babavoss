// Pure host call rules: label clean-up, control resolution, readable targets, and credential redaction.
package core

import (
	"net/url"
	"path"
	"regexp"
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

// NormalizeCallLabel folds a label to one short line and drops a kind it does not know.
func NormalizeCallLabel(raw contracts.CallLabel) contracts.CallLabel {
	raw.Label = foldAndCap(raw.Label, maxCallLabelRunes)
	if !slices.Contains(contracts.CallKinds, raw.Kind) {
		raw.Kind = ""
	}
	return raw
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

// SanitizeCallControls drops unknown kinds, unknown values, and empty rules. It returns nil when nothing is left.
func SanitizeCallControls(raw *contracts.CallControls) *contracts.CallControls {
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

// ExecTarget describes a host.exec call: the whole command when it is labelled, otherwise its first two arguments.
func ExecTarget(command string, args []string, label contracts.CallLabel) string {
	if label.Sensitive {
		if len(args) == 0 {
			return command
		}
		return command + " (arguments hidden)"
	}
	shown := redactArgs(args)
	if label.Label == "" && len(shown) > 2 {
		shown = append(shown[:2:2], "…")
	}
	return foldAndCap(RedactCredentials(strings.Join(append([]string{command}, shown...), " ")), maxCallTargetRunes)
}

// PathTarget describes a host.fs.* call.
func PathTarget(p string, label contracts.CallLabel) string {
	if label.Sensitive {
		return "(path hidden)"
	}
	return foldAndCap(RedactCredentials(p), maxCallTargetRunes)
}

// NetTarget describes a host.net call. The query is shown only for a labelled call that is not sensitive.
func NetTarget(method, rawURL string, label contracts.CallLabel) string {
	method = strings.ToUpper(strings.TrimSpace(method))
	if method == "" {
		method = "GET"
	}
	address, query, _ := strings.Cut(rawURL, "?")
	if u, err := url.Parse(rawURL); err == nil && u.Host != "" {
		address, query = u.Scheme+"://"+u.Host+path.Join("/", u.EscapedPath()), u.RawQuery
	}
	if query != "" && label.Label != "" && !label.Sensitive {
		address += "?" + query
	}
	return foldAndCap(method+" "+RedactCredentials(address), maxCallTargetRunes)
}

// CallFailureReason prepares an error message for the log.
func CallFailureReason(message string, label contracts.CallLabel) string {
	if label.Sensitive {
		return "details hidden"
	}
	return foldAndCap(RedactCredentials(message), maxCallReasonRunes)
}

const credentialWord = `(?:token|secret|passwd|password|api[-_]?key|private[-_]?key|access[-_]?key|credential|authorization|signature|cookie)`

var (
	credentialFlagRe  = regexp.MustCompile(`(?i)^--?[\w-]*` + credentialWord + `[\w-]*$`)
	credentialValueRe = regexp.MustCompile(`(?i)([\w-]*` + credentialWord + `[\w-]*["']?\s*[:=]\s*["']?)((?:bearer|basic|token)\s+)?[^\s"'&]+`)
	bearerRe          = regexp.MustCompile(`(?i)\b(bearer|basic)\s+[\w.~+/=-]{8,}`)
	urlUserRe         = regexp.MustCompile(`(?i)(https?://)[^\s/@]+@`)
	knownTokenRe      = regexp.MustCompile(`\b(?:gh[pousr]_\w{16,}|github_pat_\w{16,}|glpat-[\w-]{10,}|xox[abposr]-[\w-]{10,}|sk-[\w-]{16,}|AKIA[0-9A-Z]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]*)`)
)

// redactArgs hides the value that follows a flag such as --token, and whole header arguments.
func redactArgs(args []string) []string {
	out := slices.Clone(args)
	for i, arg := range out {
		hidesNext := credentialFlagRe.MatchString(arg) || arg == "-H" || arg == "--header"
		if hidesNext && i+1 < len(out) && !strings.HasPrefix(out[i+1], "-") {
			out[i+1] = redacted
		} else if strings.HasPrefix(arg, "--header=") {
			out[i] = "--header=" + redacted
		}
	}
	return out
}

// RedactCredentials hides values that are plainly credentials.
func RedactCredentials(text string) string {
	text = urlUserRe.ReplaceAllString(text, "${1}"+redacted+"@")
	text = credentialValueRe.ReplaceAllString(text, "${1}"+redacted)
	text = bearerRe.ReplaceAllString(text, "${1} "+redacted)
	return knownTokenRe.ReplaceAllString(text, redacted)
}

// CallCauseJS is shared by both VM bootstraps. It remembers which vm_view or vm_act the running code descends from.
//
// descend(cause, run) marks run and every promise continuation it triggers. forgetCause clears the mark from inside
// the same microtask drain, so a timer, a file event, or another message can never inherit it. A host call result
// carries its own cause forward. Work that resumes from anything else (a sleep, a fetch) has no known cause.
const CallCauseJS = `
  let callCause = null;
  function descend(cause, run) {
    const mine = cause || null;
    callCause = mine;
    try {
      return run();
    } finally {
      void forgetCause(mine);
    }
  }
  async function forgetCause(mine) {
    for (let i = 0; i < 100; i += 1) await null;
    if (callCause === mine) callCause = null;
  }
`
