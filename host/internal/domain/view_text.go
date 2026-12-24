// How views and their differences read as plain text for an agent.
package domain

import (
	"bytes"
	"encoding/json"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
)

const (
	// OtherActionsKey names the part that lists the offered actions no part of the text placed.
	OtherActionsKey = "other actions"

	inlineFactMaxLen = 88
)

// SpliceViewActions makes the text of a view tell the truth about its actions. A part keeps only the names the view
// offers, and a last part lists the offered actions that no part placed. A part with nothing left to say is dropped. A
// view without text has no parts.
func SpliceViewActions(view SessionView) []TextPart {
	if len(view.Text) == 0 {
		return nil
	}
	placed := make(map[string]bool, len(view.Actions))
	parts := make([]TextPart, 0, len(view.Text)+1)
	for _, part := range view.Text {
		spliced := TextPart{Key: part.Key, Text: strings.TrimRight(part.Text, "\n ")}
		for _, name := range part.Actions {
			if _, offered := findAction(view.Actions, name); offered && !slices.Contains(spliced.Actions, name) {
				spliced.Actions = append(spliced.Actions, name)
				placed[name] = true
			}
		}
		if spliced.Text != "" || len(spliced.Actions) > 0 {
			parts = append(parts, spliced)
		}
	}
	rest := TextPart{Key: OtherActionsKey, Text: "You can also:"}
	for _, action := range view.Actions {
		if !placed[action.Name] {
			placed[action.Name] = true
			rest.Actions = append(rest.Actions, action.Name)
		}
	}
	if len(rest.Actions) > 0 {
		parts = append(parts, rest)
	}
	return parts
}

// FormatFullViewText renders a whole view: its text when the program told it, otherwise its facts and actions.
func FormatFullViewText(s Session, view SessionView) string {
	lines := []string{fmt.Sprintf("%s @ gen %d — %s", viewLabel(s, view), s.Gen, view.Title)}
	lines = appendError(lines, s)

	if len(view.Text) > 0 {
		for _, part := range SpliceViewActions(view) {
			lines = append(lines, "", formatPart(part, view.Actions))
		}
		if len(view.Links) > 0 {
			lines = append(lines, "")
		}
		return strings.Join(appendLinks(lines, view.Links), "\n")
	}

	if len(view.Facts) == 0 {
		lines = append(lines, "facts: (none)")
	} else {
		lines = append(lines, "facts:")
		for _, key := range slices.Sorted(maps.Keys(view.Facts)) {
			lines = append(lines, formatFact("  ", key, view.Facts[key])...)
		}
	}
	return strings.Join(appendLinks(appendActions(lines, view.Actions), view.Links), "\n")
}

// FormatDiffViewText renders what changed in a view. With text, that is the parts that read differently now. Without,
// it is the facts that changed and every action offered now.
func FormatDiffViewText(s Session, view SessionView, diff ViewDiff) string {
	// The reader knows the parts of the text but none of the facts, so a difference in facts would leave gaps.
	if len(view.Text) == 0 && len(diff.RemovedParts) > 0 {
		s.Gen = diff.ToGen
		return FormatFullViewText(s, view)
	}

	lines := []string{fmt.Sprintf("%s @ gen %d, changes since gen %d", viewLabel(s, view), diff.ToGen, diff.FromGen)}
	lines = appendError(lines, s)
	if diff.TitleChanged != nil {
		lines = append(lines, "title: "+*diff.TitleChanged)
	}

	if len(view.Text) > 0 {
		for _, part := range diff.ChangedParts {
			lines = append(lines, "", formatPart(part, view.Actions))
		}
		if len(diff.RemovedParts) > 0 {
			lines = append(lines, "", "no longer said: "+strings.Join(diff.RemovedParts, ", "))
		}
		if len(diff.ChangedParts) == 0 && len(diff.RemovedParts) == 0 && diff.TitleChanged == nil {
			lines = append(lines, "(no changes)")
		}
		if len(view.Links) > 0 {
			lines = append(lines, "")
		}
		return strings.Join(appendLinks(lines, view.Links), "\n")
	}

	if len(diff.AddedFacts)+len(diff.ChangedFacts)+len(diff.RemovedFacts) == 0 {
		lines = append(lines, "facts: (no changes)")
	} else {
		lines = append(lines, "facts:")
		for _, key := range slices.Sorted(maps.Keys(diff.AddedFacts)) {
			lines = append(lines, formatFact("  + ", key, diff.AddedFacts[key])...)
		}
		for _, key := range slices.Sorted(maps.Keys(diff.ChangedFacts)) {
			lines = append(lines, formatFact("  ~ ", key, diff.ChangedFacts[key])...)
		}
		for _, key := range diff.RemovedFacts {
			lines = append(lines, "  - "+key)
		}
	}
	return strings.Join(appendLinks(appendActions(lines, view.Actions), view.Links), "\n")
}

func viewLabel(s Session, view SessionView) string {
	return fmt.Sprintf("%s (%s) %s", s.Name, s.Skill, view.Route)
}

func appendError(lines []string, s Session) []string {
	if s.Status == StatusError {
		return append(lines, "error: "+s.Error)
	}
	return lines
}

func appendActions(lines []string, actions []ActionSpec) []string {
	if len(actions) == 0 {
		return append(lines, "actions: (none)")
	}
	lines = append(lines, "actions:")
	for _, action := range actions {
		lines = append(lines, formatAction(action))
	}
	return lines
}

func appendLinks(lines, links []string) []string {
	if len(links) == 0 {
		return lines
	}
	return append(lines, "links: "+strings.Join(links, ", "))
}

func findAction(actions []ActionSpec, name string) (ActionSpec, bool) {
	i := slices.IndexFunc(actions, func(action ActionSpec) bool { return action.Name == name })
	if i < 0 {
		return ActionSpec{}, false
	}
	return actions[i], true
}

// formatPart writes the words of a part, then the offered actions it places.
func formatPart(part TextPart, offered []ActionSpec) string {
	var lines []string
	if part.Text != "" {
		lines = append(lines, part.Text)
	}
	for _, name := range part.Actions {
		if action, ok := findAction(offered, name); ok {
			lines = append(lines, formatAction(action))
		}
	}
	return strings.Join(lines, "\n")
}

// formatAction writes "  - name(a:string, b?:number) — description", with the required parameters first.
func formatAction(action ActionSpec) string {
	line := "  - " + action.Name
	if len(action.Params) > 0 {
		names := slices.SortedFunc(maps.Keys(action.Params), func(a, b string) int {
			if first := action.Params[a].Required; first != action.Params[b].Required {
				if first {
					return -1
				}
				return 1
			}
			return strings.Compare(a, b)
		})
		for i, name := range names {
			optional := "?"
			if action.Params[name].Required {
				optional = ""
			}
			names[i] = name + optional + ":" + action.Params[name].Type
		}
		line += "(" + strings.Join(names, ", ") + ")"
	}
	if action.Description != "" {
		line += " — " + action.Description
	}
	return line
}

// formatFact writes a fact on one line, or one line for each item of a long list or map.
func formatFact(prefix, key string, value any) []string {
	compact := compactJSON(value)
	inline := []string{fmt.Sprintf("%s%s: %s", prefix, key, compact)}
	v := reflect.ValueOf(value)
	switch v.Kind() {
	case reflect.Slice, reflect.Array:
		long := len(compact) > inlineFactMaxLen
		items := make([]string, v.Len())
		for i := range items {
			item := v.Index(i).Interface()
			kind := reflect.ValueOf(item).Kind()
			long = long || kind == reflect.Map || kind == reflect.Struct
			items[i] = "    - " + compactJSON(item)
		}
		if len(items) > 0 && long {
			return append([]string{prefix + key + ":"}, items...)
		}
	case reflect.Map:
		if len(compact) > inlineFactMaxLen && v.Type().Key().Kind() == reflect.String {
			items := make([]string, 0, v.Len())
			for _, name := range v.MapKeys() {
				items = append(items, fmt.Sprintf("    %s: %s", name.String(), compactJSON(v.MapIndex(name).Interface())))
			}
			slices.Sort(items)
			return append([]string{prefix + key + ":"}, items...)
		}
	}
	return inline
}

func compactJSON(value any) string {
	var out bytes.Buffer
	encoder := json.NewEncoder(&out)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		return fmt.Sprint(value)
	}
	return strings.TrimSuffix(out.String(), "\n")
}
