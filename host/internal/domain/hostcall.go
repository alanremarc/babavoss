// Host calls: their parameters and results, the paths they may reach, and how they read in the log without secrets.
package domain

import (
	"encoding/json"
	"net/url"
	"path"
	"regexp"
	"slices"
	"strings"

	"github.com/bmatcuk/doublestar/v4"
)

// FsReadParams are the parameters of host.fs.read. ListDir lists a directory instead of reading a file.
type FsReadParams struct {
	Label    string `json:"label,omitempty"`
	Path     string `json:"path"`
	Encoding string `json:"encoding,omitempty"` // "utf8" (default) or "base64"
	ListDir  bool   `json:"listDir,omitempty"`
}

// FsReadResult has Content for a file and Entries for a directory.
type FsReadResult struct {
	Path    string    `json:"path"`
	Content *string   `json:"content,omitempty"`
	Entries *[]string `json:"entries,omitempty"`
}

// FsWriteParams are the parameters of host.fs.write. Remove deletes the file instead of writing it.
type FsWriteParams struct {
	Label    string  `json:"label,omitempty"`
	Path     string  `json:"path"`
	Content  *string `json:"content,omitempty"`
	Encoding string  `json:"encoding,omitempty"` // "utf8" (default) or "base64"
	Remove   bool    `json:"remove,omitempty"`
}

// FsWriteResult is the result of host.fs.write.
type FsWriteResult struct {
	Path         string `json:"path"`
	BytesWritten *int   `json:"bytesWritten,omitempty"`
	Removed      bool   `json:"removed,omitempty"`
}

// FsWatchParams are the parameters of host.fs.watch.
type FsWatchParams struct {
	Label string `json:"label,omitempty"`
	Path  string `json:"path"`
}

// FsWatchResult names the watch that its events carry.
type FsWatchResult struct {
	WatchID string `json:"watchId"`
}

// FsWatchEvent tells that a watched path changed.
type FsWatchEvent struct {
	WatchID   string `json:"watchId"`
	Path      string `json:"path"`
	EventType string `json:"eventType"` // "change" or "rename"
}

// ExecParams are the parameters of host.exec. Command is one executable; no shell reads it.
type ExecParams struct {
	Label     string   `json:"label,omitempty"`
	Command   string   `json:"command"`
	Args      []string `json:"args,omitempty"`
	Cwd       string   `json:"cwd,omitempty"`
	TimeoutMs int      `json:"timeoutMs,omitempty"`
}

// ExecResult is the result of host.exec.
type ExecResult struct {
	ExitCode int    `json:"exitCode"`
	Stdout   string `json:"stdout"`
	Stderr   string `json:"stderr"`
}

// NetParams are the parameters of host.net.
type NetParams struct {
	Label   string            `json:"label,omitempty"`
	URL     string            `json:"url"`
	Method  string            `json:"method,omitempty"`
	Headers map[string]string `json:"headers,omitempty"`
	Body    *string           `json:"body,omitempty"`
}

// NetResult is the result of host.net.
type NetResult struct {
	Status  int               `json:"status"`
	Headers map[string]string `json:"headers"`
	Body    string            `json:"body"`
}

// CheckDeclaredPath checks that a path relative to the workdir stays inside it and is covered by the globs declared for
// the call. Every failure is an ErrNotDeclared. The rule reads only text: whoever opens the file must also check the path
// that its links lead to.
func CheckDeclaredPath(paths *DeclaredPaths, call HostCallName, relPath string) error {
	globs := paths.For(call)
	if len(globs) == 0 {
		return NewError(E_NOT_DECLARED, "about.paths declares nothing for %s", call)
	}
	if relPath == "" {
		return NewError(E_NOT_DECLARED, "%s needs a path", call)
	}
	// A backslash is no separator here, so a path that uses it as one would be checked as another file.
	if strings.ContainsAny(relPath, "\\\x00") {
		return NewError(E_NOT_DECLARED, "path %q must use forward slashes", relPath)
	}
	clean := path.Clean(relPath)
	if path.IsAbs(clean) || clean == ".." || strings.HasPrefix(clean, "../") {
		return NewError(E_NOT_DECLARED, "path %q leads out of the workdir", relPath)
	}
	for _, glob := range globs {
		if globCovers(glob, clean) {
			return nil
		}
	}
	return NewError(E_NOT_DECLARED, "path %q is outside the paths declared for %s: %s", clean, call, strings.Join(globs, ", "))
}

// globCovers matches a clean relative path. A glob without wildcards covers what it names and everything below it.
func globCovers(glob, clean string) bool {
	if globProblem(glob) != "" {
		return false
	}
	glob = path.Clean(glob)
	if !strings.ContainsAny(glob, `*?[{\`) {
		return glob == "." || clean == glob || strings.HasPrefix(clean, glob+"/")
	}
	matched, err := doublestar.Match(glob, clean)
	return err == nil && matched
}

// MatchCallDecl finds the declaration of a call by its name and label. unnamed is true when there is none; such a call
// still runs, and the log marks it.
func MatchCallDecl(decls []HostCallDecl, call HostCallName, label string) (decl *HostCallDecl, unnamed bool) {
	if label != "" {
		for i := range decls {
			if decls[i].Call == call && decls[i].Label == label {
				return &decls[i], false
			}
		}
	}
	return nil, true
}

const (
	maxCallLabelRunes  = 80
	maxCallTargetRunes = 240
	maxCallReasonRunes = 300
	redacted           = "•••"
)

// CleanCallLabel folds a label to one short line for the log.
func CleanCallLabel(label string) string {
	return foldAndCap(label, maxCallLabelRunes)
}

// SummarizeCallTarget says in one line what a call reached for. Plain credentials are always hidden. A sensitive call
// also hides its arguments, its path, and the query of its URL.
func SummarizeCallTarget(call HostCallName, rawParams json.RawMessage, sensitive bool) string {
	const unreadable = "(unreadable parameters)"
	switch call {
	case CallFsRead, CallFsWrite, CallFsWatch:
		var params struct {
			Path string `json:"path"`
		}
		if json.Unmarshal(rawParams, &params) != nil {
			return unreadable
		}
		if sensitive {
			return "(path hidden)"
		}
		return foldAndCap(redactCredentials(params.Path), maxCallTargetRunes)
	case CallExec:
		var params ExecParams
		if json.Unmarshal(rawParams, &params) != nil {
			return unreadable
		}
		return execTarget(params, sensitive)
	case CallNet:
		var params NetParams
		if json.Unmarshal(rawParams, &params) != nil {
			return unreadable
		}
		return netTarget(params, sensitive)
	default:
		return ""
	}
}

// SummarizeCallFailure prepares the error message of a call for the log.
func SummarizeCallFailure(message string, sensitive bool) string {
	if sensitive {
		return "details hidden"
	}
	return foldAndCap(redactCredentials(message), maxCallReasonRunes)
}

func execTarget(params ExecParams, sensitive bool) string {
	if !sensitive {
		words := append([]string{params.Command}, redactArgs(params.Args)...)
		return foldAndCap(redactCredentials(strings.Join(words, " ")), maxCallTargetRunes)
	}
	words := strings.Fields(params.Command)
	if len(words) == 0 {
		return "(command hidden)"
	}
	// Whatever follows the first word of a command is an argument too.
	target := foldAndCap(redactCredentials(words[0]), maxCallTargetRunes)
	if len(words) > 1 || len(params.Args) > 0 {
		target += " (arguments hidden)"
	}
	return target
}

func netTarget(params NetParams, sensitive bool) string {
	method := strings.ToUpper(strings.TrimSpace(params.Method))
	if method == "" {
		method = "GET"
	}
	parsed, err := url.Parse(params.URL)
	if err != nil || parsed.Host == "" {
		if sensitive {
			return foldAndCap(method+" (URL hidden)", maxCallTargetRunes)
		}
		return foldAndCap(method+" "+redactCredentials(params.URL), maxCallTargetRunes)
	}
	address := parsed.Scheme + "://" + parsed.Host + parsed.EscapedPath()
	if parsed.RawQuery != "" && !sensitive {
		address += "?" + parsed.RawQuery
	}
	return foldAndCap(method+" "+redactCredentials(address), maxCallTargetRunes)
}

const credentialWord = `(?:token|secret|passwd|password|api[-_]?key|private[-_]?key|access[-_]?key|credential|authorization|signature|cookie)`

var (
	credentialFlagRe  = regexp.MustCompile(`(?i)^--?[\w-]*` + credentialWord + `[\w-]*$`)
	credentialValueRe = regexp.MustCompile(`(?i)([\w-]*` + credentialWord + `[\w-]*["']?\s*[:=]\s*["']?)((?:bearer|basic|token)\s+)?[^\s"'&]+`)
	bearerRe          = regexp.MustCompile(`(?i)\b(bearer|basic)\s+[\w.~+/=-]{8,}`)
	urlUserRe         = regexp.MustCompile(`(?i)(https?://)[^\s/@]+@`)
	knownTokenRe      = regexp.MustCompile(`\b(?:gh[pousr]_\w{16,}|github_pat_\w{16,}|glpat-[\w-]{10,}|xox[abposr]-[\w-]{10,}|sk-[\w-]{16,}|AKIA[0-9A-Z]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]*)`)
)

// redactArgs hides the value of a flag such as --token, and whole header arguments.
func redactArgs(args []string) []string {
	out := slices.Clone(args)
	for i, arg := range out {
		flag, _, inline := strings.Cut(arg, "=")
		secret := credentialFlagRe.MatchString(flag) || flag == "-H" || flag == "--header"
		switch {
		case secret && inline:
			out[i] = flag + "=" + redacted
		case secret && i+1 < len(out) && !strings.HasPrefix(out[i+1], "-"):
			out[i+1] = redacted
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

// foldAndCap folds white space to single spaces and cuts the text to limit characters.
func foldAndCap(text string, limit int) string {
	runes := []rune(strings.Join(strings.Fields(text), " "))
	if len(runes) > limit {
		return string(runes[:limit-1]) + "…"
	}
	return string(runes)
}
