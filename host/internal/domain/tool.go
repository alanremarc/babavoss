// Tool contracts describe bounded JSON values and the authority of each client.
package domain

import (
	"encoding/json"
	"errors"
	"io/fs"
	"regexp"
	"slices"
	"strings"
	"time"
)

// Shared failure classes keep host paths, JavaScript exceptions and tool data private.
var (
	ErrRevisionConflict  = errors.New("revision conflict")
	ErrInvalidInput      = errors.New("invalid input")
	ErrToolDenied        = errors.New("access denied")
	ErrInvalidResult     = errors.New("invalid result")
	ErrToolChanged       = errors.New("tool version changed")
	ErrSourceUnavailable = errors.New("source unavailable")
	ErrSnapshotLimit     = errors.New("snapshot too large")
)

// Refusal is what a program of the project says to the person in place of a result.
type Refusal string

func (r Refusal) Error() string { return string(r) }

type Invocation struct {
	ID, Interface, Caller, Scope, Operation, Version, Outcome string
	Started                                                   time.Time
	DurationMS                                                int64
}

type Source struct {
	Repo, Endpoint string
	Kind           string
	Roots          []string
	Suffix         string
	// Named patterns for the output and the command of a failed agent call.
	Output, Command map[string]string
	// The program of a command source with its arguments.
	Run   []string
	Write bool
}

// Consequence is what a caller must know first. Each kind that applies has one sentence.
type Consequence struct {
	Destroys string `json:"destroys,omitempty"`
	Reaches  string `json:"reaches,omitempty"`
	Costs    string `json:"costs,omitempty"`
}

// Fact is one kind of a consequence: its word on the command line, what it means, and the sentence of the tool.
type Fact struct{ Flag, Meaning, Sentence string }

// Facts lists the kinds that apply, the most serious first.
func (c Consequence) Facts() []Fact {
	return slices.DeleteFunc([]Fact{
		{"--destroys", "It cannot be undone", c.Destroys},
		{"--reaches", "It reaches other people", c.Reaches},
		{"--costs", "It costs money", c.Costs},
	}, func(f Fact) bool { return f.Sentence == "" })
}

type Tool struct {
	Name, Version, Scope, Owner string `json:"-"`
	Description                 string
	CLI, Checkout               bool
	Babas                       []string
	Input                       map[string]string
	Output                      Shape
	Source                      Source
	Consequence                 Consequence
}

var toolPart = regexp.MustCompile("^[a-z0-9]+(-[a-z0-9]+)*$")
var inputName = regexp.MustCompile("^[a-z][a-z0-9]*([A-Z-][a-z0-9]+)*$")

func (s Source) Capability() string {
	switch s.Kind {
	case "audit", "retention", "threads", "command":
		return s.Kind
	case "notes", "note", "close":
		return "notes"
	case "sealed", "revision", "append":
		return "sealed"
	}
	return ""
}

func (s Source) Writes() bool {
	return s.Kind == "command" && s.Write || s.Kind == "append" || s.Kind == "retention" || s.Kind == "note" || s.Kind == "close"
}

// Patterns ignore case and treat every line as one. They run in linear time, whatever the text.
func (s Source) Patterns(declared map[string]string) (map[string]*regexp.Regexp, error) {
	compiled := map[string]*regexp.Regexp{}
	for name, pattern := range declared {
		if !toolPart.MatchString(name) || len(pattern) > 1024 || len(declared) > 64 {
			return nil, ErrInvalidInput
		}
		expr, err := regexp.Compile("(?im)" + pattern)
		if err != nil {
			return nil, err
		}
		compiled[name] = expr
	}
	return compiled, nil
}

var repositoryName = regexp.MustCompile("^[a-zA-Z0-9_-]+/[a-zA-Z0-9_.-]+$")
var endpoint = regexp.MustCompile(`^(/[a-zA-Z0-9_-]+|/\{id\})*(\?[a-zA-Z0-9_-]+=[a-zA-Z0-9_-]+(&[a-zA-Z0-9_-]+=[a-zA-Z0-9_-]+)*)?$`)

func (t Tool) Valid() bool {
	parts := strings.Split(t.Name, ".")
	if len(parts) != 3 || t.Description == "" || len(t.Description) > 512 || t.Input == nil || t.Output.kind == "" {
		return false
	}
	for _, part := range append(parts, t.Babas...) {
		if !toolPart.MatchString(part) {
			return false
		}
	}
	for _, fact := range t.Consequence.Facts() {
		if len(fact.Sentence) > 256 || strings.ContainsAny(fact.Sentence, "\r\n") {
			return false
		}
	}
	for name, kind := range t.Input {
		if !inputName.MatchString(name) || name == "help" || !scalar(strings.TrimSuffix(kind, "?")) {
			return false
		}
	}
	switch t.Source.Kind {
	case "github":
		return repositoryName.MatchString(t.Source.Repo) && !strings.Contains(t.Source.Repo, "/.") && endpoint.MatchString(t.Source.Endpoint) && (!strings.Contains(t.Source.Endpoint, "{id}") || t.Input["id"] == "number")
	case "audit", "retention", "revision", "notes", "note", "close":
		return !t.Checkout
	case "threads":
		_, output := t.Source.Patterns(t.Source.Output)
		_, command := t.Source.Patterns(t.Source.Command)
		return !t.Checkout && output == nil && command == nil
	case "sealed", "append":
		return !t.CLI && !t.Checkout
	case "directory", "none":
		return true
	case "command":
		for _, arg := range t.Source.Run {
			if arg == "" || strings.IndexByte(arg, 0) >= 0 {
				return false
			}
		}
		return len(t.Source.Run) > 0
	case "tracked":
		for _, root := range t.Source.Roots {
			if !fs.ValidPath(root) || root == "." || strings.IndexByte(root, 0) >= 0 {
				return false
			}
		}
		return len(t.Source.Roots) > 0 && t.Source.Suffix != ""
	}
	return false
}

// InputLimit is how many bytes one call may bring. A program and a sealed store take files in parts.
func (t Tool) InputLimit() int {
	if t.Source.Kind == "append" || t.Source.Kind == "command" {
		return 4 << 20
	}
	return 64 << 10
}

func (t Tool) Accepts(raw json.RawMessage) bool {
	var input map[string]any
	if len(raw) > t.InputLimit() || json.Unmarshal(raw, &input) != nil || input == nil {
		return false
	}
	for k := range input {
		if _, ok := t.Input[k]; !ok {
			return false
		}
	}
	for k, kind := range t.Input {
		v, ok := input[k]
		typ, optional := strings.CutSuffix(kind, "?")
		if !ok && optional {
			continue
		}
		if !(Shape{kind: typ}).Matches(v) {
			return false
		}
	}
	return true
}

type Shape struct {
	kind   string
	item   *Shape
	fields map[string]Shape
	words  []string
}

func scalar(kind string) bool { return kind == "string" || kind == "number" || kind == "boolean" }

func (s *Shape) UnmarshalJSON(data []byte) error {
	if json.Unmarshal(data, &s.kind) == nil && scalar(s.kind) {
		return nil
	}
	var obj map[string]json.RawMessage
	if json.Unmarshal(data, &obj) != nil || len(obj) != 1 {
		return errShape
	}
	for k, v := range obj {
		s.kind = k
		switch k {
		case "array", "record", "nullable":
			s.item = new(Shape)
			return json.Unmarshal(v, s.item)
		case "one":
			if json.Unmarshal(v, &s.words) == nil && len(s.words) > 0 {
				return nil
			}
		case "fields":
			if json.Unmarshal(v, &s.fields) == nil && s.fields != nil {
				return nil
			}
		}
	}
	return errShape
}

var errShape = errors.New("invalid result shape")

func (s Shape) Matches(v any) bool {
	switch s.kind {
	case "nullable":
		return v == nil || s.item.Matches(v)
	case "one":
		word, ok := v.(string)
		return ok && slices.Contains(s.words, word)
	case "boolean":
		_, ok := v.(bool)
		return ok
	case "string":
		_, ok := v.(string)
		return ok
	case "number":
		_, ok := v.(float64)
		return ok
	case "array":
		rows, ok := v.([]any)
		if !ok {
			return false
		}
		for _, row := range rows {
			if !s.item.Matches(row) {
				return false
			}
		}
	case "record", "fields":
		obj, ok := v.(map[string]any)
		if !ok {
			return false
		}
		if s.kind == "fields" && len(s.fields) != len(obj) {
			return false
		}
		for key, val := range obj {
			if s.kind == "fields" {
				if !s.fields[key].Matches(val) {
					return false
				}
			} else if !s.item.Matches(val) {
				return false
			}
		}
	default:
		return false
	}
	return true
}
