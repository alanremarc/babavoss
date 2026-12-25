// What a program is: what it says of itself, the bundle it ships in, its views, and its answers.
package domain

import (
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"path"
	"slices"
	"strings"
	"unicode"

	"github.com/bmatcuk/doublestar/v4"
)

// HostCallName names one host call.
type HostCallName string

const (
	CallFsRead  HostCallName = "host.fs.read"
	CallFsWrite HostCallName = "host.fs.write"
	CallFsWatch HostCallName = "host.fs.watch"
	CallExec    HostCallName = "host.exec"
	CallNet     HostCallName = "host.net"
)

// HostCallNames lists every host call.
var HostCallNames = []HostCallName{CallFsRead, CallFsWrite, CallFsWatch, CallExec, CallNet}

// IsValid reports whether the name is a host call.
func (c HostCallName) IsValid() bool {
	return slices.Contains(HostCallNames, c)
}

// DeclaredPaths are the globs, relative to the workdir, of the files a program may reach.
type DeclaredPaths struct {
	Read  []string `json:"read,omitempty"`
	Write []string `json:"write,omitempty"`
	Watch []string `json:"watch,omitempty"`
}

// For returns the globs that govern a call: none for a call that is not host.fs.*, or when nothing is declared.
func (p *DeclaredPaths) For(call HostCallName) []string {
	if p == nil {
		return nil
	}
	switch call {
	case CallFsRead:
		return p.Read
	case CallFsWrite:
		return p.Write
	case CallFsWatch:
		return p.Watch
	default:
		return nil
	}
}

// HostCallDecl is one host call a program says it can make.
type HostCallDecl struct {
	Call  HostCallName `json:"call"`
	Label string       `json:"label"`
	// Sensitive keeps arguments, paths, and URL queries out of the log.
	Sensitive bool `json:"sensitive,omitempty"`
}

// ProgramAbout is what a program says of itself.
type ProgramAbout struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Source      string         `json:"source,omitempty"`
	Version     string         `json:"version,omitempty"`
	Paths       *DeclaredPaths `json:"paths,omitempty"`
	Calls       []HostCallDecl `json:"calls,omitempty"`
}

// ProgramDescription is what a loaded program declares before it boots.
type ProgramDescription struct {
	Schemas []string     `json:"schemas"`
	About   ProgramAbout `json:"about"`
}

// SkillBundle is a skill's built dist as the daemon found it. Broken says why it cannot run, and is empty when it can.
type SkillBundle struct {
	Name        string       `json:"name"`
	Source      string       `json:"source,omitempty"`
	Schemas     []string     `json:"schemas"`
	About       ProgramAbout `json:"about"`
	Hash        string       `json:"hash"`
	DistDir     string       `json:"distDir"`
	ProgramPath string       `json:"programPath"`
	ScreenDir   string       `json:"screenDir,omitempty"`
	Code        string       `json:"-"`
	HasScreen   bool         `json:"hasScreen"`
	Broken      string       `json:"broken,omitempty"`
	Local       bool         `json:"local"` // the workdir has the folder of this skill, wherever its dist was found
}

// BootFound is the saved state a program boots from. A new or reset session has none.
type BootFound struct {
	Schema string          `json:"schema"`
	Hash   string          `json:"hash"`
	State  json.RawMessage `json:"state"`
}

// ActionParam describes one parameter of an action.
type ActionParam struct {
	Type        string `json:"type"`
	Required    bool   `json:"required,omitempty"`
	Description string `json:"description,omitempty"`
}

// ActionSpec is an action a view offers.
type ActionSpec struct {
	Name        string                 `json:"name"`
	Description string                 `json:"description"`
	Params      map[string]ActionParam `json:"params,omitempty"`
}

// TextPart is one part of a view told in words. Key stays the same while the part is about the same thing. Actions are
// the names of offered actions to list under it.
type TextPart struct {
	Key     string   `json:"key"`
	Text    string   `json:"text"`
	Actions []string `json:"actions,omitempty"`
}

// SessionView is what a session shows for one route. Text is what the program's text() made of it, or empty when the
// program has none.
type SessionView struct {
	Route   string         `json:"route"`
	Title   string         `json:"title"`
	Facts   map[string]any `json:"facts"`
	Actions []ActionSpec   `json:"actions"`
	Links   []string       `json:"links,omitempty"`
	Text    []TextPart     `json:"text,omitempty"`
}

// MarshalJSON writes empty facts and actions as {} and [], never null, because the reader's contract promises both.
func (v SessionView) MarshalJSON() ([]byte, error) {
	type plain SessionView
	if v.Facts == nil {
		v.Facts = map[string]any{}
	}
	if v.Actions == nil {
		v.Actions = []ActionSpec{}
	}
	return json.Marshal(plain(v))
}

// ActResult is a program's answer to an action: 200 when it was done, 422 with a reason when it was refused.
type ActResult struct {
	OK      bool   `json:"ok"`
	Status  int    `json:"status"`
	Summary string `json:"summary,omitempty"`
	Route   string `json:"route,omitempty"`
	Reason  string `json:"reason,omitempty"`
}

// HashProgram names a version of a program: the SHA-1 of its program.js.
func HashProgram(code []byte) string {
	digest := sha1.Sum(code)
	return hex.EncodeToString(digest[:])
}

// ValidateSchemas checks the schemas a program lists, newest last, and returns the one it writes.
func ValidateSchemas(schemas []string) (activeSchema string, err error) {
	if len(schemas) == 0 {
		return "", NewError(E_PROGRAM, `schemas must list at least one schema, such as "canvas/1"`)
	}
	var problems []string
	for i, schema := range schemas {
		if schema == "" || strings.ContainsFunc(schema, unicode.IsSpace) {
			problems = append(problems, fmt.Sprintf("schemas[%d] must be a name without spaces", i))
		} else if slices.Contains(schemas[:i], schema) {
			problems = append(problems, fmt.Sprintf("schemas[%d] repeats %q", i, schema))
		}
	}
	if len(problems) > 0 {
		return "", NewError(E_PROGRAM, "%s", strings.Join(problems, "; "))
	}
	return schemas[len(schemas)-1], nil
}

// SupportsSchema reports whether a program that lists schemas can boot a state of this schema.
func SupportsSchema(schemas []string, schema string) bool {
	return slices.Contains(schemas, schema)
}

// ValidateAbout checks what a program says of itself, and names everything that is wrong with it in one error.
func ValidateAbout(about ProgramAbout) error {
	var problems []string
	add := func(format string, args ...any) { problems = append(problems, fmt.Sprintf(format, args...)) }

	if !IsValidSlug(about.Name) {
		add("about.name must be lowercase letters and digits, with single hyphens between words, %d characters at most", MaxSlugLength)
	}
	if strings.TrimSpace(about.Description) == "" {
		add("about.description must say what a session of it is for")
	}
	if about.Paths != nil {
		for _, group := range []struct {
			name  string
			globs []string
		}{{"read", about.Paths.Read}, {"write", about.Paths.Write}, {"watch", about.Paths.Watch}} {
			for i, glob := range group.globs {
				if problem := globProblem(glob); problem != "" {
					add("about.paths.%s[%d] %s", group.name, i, problem)
				}
			}
		}
	}
	for i, decl := range about.Calls {
		if !decl.Call.IsValid() {
			add("about.calls[%d].call must be one of %s, not %q", i, callNames(), decl.Call)
		}
		if decl.Label == "" || CleanCallLabel(decl.Label) != decl.Label {
			add("about.calls[%d].label must be one line of at most %d characters that says what the call does", i, maxCallLabelRunes)
		}
		if slices.ContainsFunc(about.Calls[:i], func(prior HostCallDecl) bool {
			return prior.Call == decl.Call && prior.Label == decl.Label
		}) {
			add("about.calls[%d] repeats %s %q", i, decl.Call, decl.Label)
		}
	}
	if len(problems) > 0 {
		return NewError(E_PROGRAM, "%s", strings.Join(problems, "; "))
	}
	return nil
}

// globProblem says why a glob could never match a path in the workdir, or "".
func globProblem(glob string) string {
	switch {
	case strings.TrimSpace(glob) == "":
		return "must not be empty"
	case path.IsAbs(glob):
		return fmt.Sprintf("%q must be relative to the workdir", glob)
	case slices.Contains(strings.Split(glob, "/"), ".."):
		return fmt.Sprintf(`%q must not contain ".."`, glob)
	case !doublestar.ValidatePattern(glob):
		return fmt.Sprintf("%q is not a valid glob", glob)
	default:
		return ""
	}
}

func callNames() string {
	names := make([]string, len(HostCallNames))
	for i, name := range HostCallNames {
		names[i] = string(name)
	}
	return strings.Join(names, ", ")
}
