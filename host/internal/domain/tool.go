// Tool contracts describe bounded JSON values and the authority of each client.
package domain

import (
	"encoding/json"
	"errors"
	"io/fs"
	"regexp"
	"strings"
)

// Shared failure classes keep host paths, JavaScript exceptions and tool data private.
var (
	ErrToolChanged       = errors.New("tool version changed")
	ErrSourceUnavailable = errors.New("source unavailable")
	ErrSnapshotLimit     = errors.New("snapshot too large")
)

type Source struct {
	Kind   string
	Roots  []string
	Suffix string
}

type Tool struct {
	Name, Version, Scope, Owner string `json:"-"`
	Description                 string
	CLI, Checkout               bool
	Babas                       []string
	Input                       map[string]string
	Output                      Shape
	Source                      Source
}

var toolPart = regexp.MustCompile("^[a-z0-9]+(-[a-z0-9]+)*$")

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
	for name, kind := range t.Input {
		if !toolPart.MatchString(name) || name == "help" || !scalar(strings.TrimSuffix(kind, "?")) {
			return false
		}
	}
	switch t.Source.Kind {
	case "directory", "none":
		return true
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

func (t Tool) Accepts(raw json.RawMessage) bool {
	var input map[string]any
	if len(raw) > 65536 || json.Unmarshal(raw, &input) != nil || input == nil {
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
		case "array", "record":
			s.item = new(Shape)
			return json.Unmarshal(v, s.item)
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
