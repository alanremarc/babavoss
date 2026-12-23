// Pure rules for how a host call reads in the log and in Studio, without the credentials in it.
// A call the firmware never named has the zero NamedCall.
package core

import (
	"net/url"
	"path"
	"regexp"
	"slices"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// ExecTarget describes a host.exec call: the whole command when it is named, otherwise its first two arguments.
func ExecTarget(command string, args []string, named contracts.NamedCall) string {
	if named.Sensitive {
		if len(args) == 0 {
			return command
		}
		return command + " (arguments hidden)"
	}
	shown := redactArgs(args)
	if named.Label == "" && len(shown) > 2 {
		shown = append(shown[:2:2], "…")
	}
	return foldAndCap(redactCredentials(strings.Join(append([]string{command}, shown...), " ")), maxCallTargetRunes)
}

// PathTarget describes a host.fs.* call.
func PathTarget(p string, named contracts.NamedCall) string {
	if named.Sensitive {
		return "(path hidden)"
	}
	return foldAndCap(redactCredentials(p), maxCallTargetRunes)
}

// NetTarget describes a host.net call. The query is shown only for a named call that is not sensitive.
func NetTarget(method, rawURL string, named contracts.NamedCall) string {
	method = strings.ToUpper(strings.TrimSpace(method))
	if method == "" {
		method = "GET"
	}
	address, query, _ := strings.Cut(rawURL, "?")
	if u, err := url.Parse(rawURL); err == nil && u.Host != "" {
		address, query = u.Scheme+"://"+u.Host+path.Join("/", u.EscapedPath()), u.RawQuery
	}
	if query != "" && named.Label != "" && !named.Sensitive {
		address += "?" + query
	}
	return foldAndCap(method+" "+redactCredentials(address), maxCallTargetRunes)
}

// CallFailureReason prepares an error message for the log.
func CallFailureReason(message string, named contracts.NamedCall) string {
	if named.Sensitive {
		return "details hidden"
	}
	return foldAndCap(redactCredentials(message), maxCallReasonRunes)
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

// redactCredentials hides values that are plainly credentials.
func redactCredentials(text string) string {
	text = urlUserRe.ReplaceAllString(text, "${1}"+redacted+"@")
	text = credentialValueRe.ReplaceAllString(text, "${1}"+redacted)
	text = bearerRe.ReplaceAllString(text, "${1} "+redacted)
	return knownTokenRe.ReplaceAllString(text, redacted)
}
