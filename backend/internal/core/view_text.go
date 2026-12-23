// How views, differences, notices, and held calls read in the CLI.
package core

import (
	"bytes"
	"encoding/json"
	"fmt"
	"reflect"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	inlineFactMaxLen = 88
	inlineDiffMaxLen = 120
)

func formatCompactValue(value any) string {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(value); err != nil {
		return fmt.Sprintf("%v", value)
	}
	return strings.TrimSuffix(buf.String(), "\n")
}

func isStructuredElement(v any) bool {
	if v == nil {
		return false
	}
	k := reflect.ValueOf(v).Kind()
	return k == reflect.Map || k == reflect.Struct
}

func formatFactBlock(prefix, key string, value any) []string {
	compact := formatCompactValue(value)
	if value == nil {
		return []string{fmt.Sprintf("%s%s: %s", prefix, key, compact)}
	}

	rv := reflect.ValueOf(value)
	switch rv.Kind() {
	case reflect.Slice, reflect.Array:
		n := rv.Len()
		if n > 0 {
			hasObj := false
			for i := range n {
				if isStructuredElement(rv.Index(i).Interface()) {
					hasObj = true
					break
				}
			}
			if hasObj || len(compact) > inlineFactMaxLen {
				lines := make([]string, 0, n+1)
				lines = append(lines, fmt.Sprintf("%s%s:", prefix, key))
				for i := range n {
					lines = append(lines, fmt.Sprintf("    - %s", formatCompactValue(rv.Index(i).Interface())))
				}
				return lines
			}
		}

	case reflect.Map:
		if rv.Len() > 0 && len(compact) > inlineFactMaxLen && rv.Type().Key().Kind() == reflect.String {
			subKeys := make([]string, 0, rv.Len())
			for _, mk := range rv.MapKeys() {
				subKeys = append(subKeys, mk.String())
			}
			sort.Strings(subKeys)
			lines := make([]string, 0, len(subKeys)+1)
			lines = append(lines, fmt.Sprintf("%s%s:", prefix, key))
			for _, sk := range subKeys {
				lines = append(lines, fmt.Sprintf("    %s: %s", sk, formatCompactValue(rv.MapIndex(reflect.ValueOf(sk)).Interface())))
			}
			return lines
		}
	}

	return []string{fmt.Sprintf("%s%s: %s", prefix, key, compact)}
}

func formatActionSignature(action contracts.ActionDescriptor) string {
	var params string
	if len(action.Params) > 0 {
		keys := make([]string, 0, len(action.Params))
		for k := range action.Params {
			keys = append(keys, k)
		}
		sort.Slice(keys, func(i, j int) bool {
			ri := action.Params[keys[i]].Required
			rj := action.Params[keys[j]].Required
			if ri != rj {
				return ri
			}
			return keys[i] < keys[j]
		})
		parts := make([]string, 0, len(keys))
		for _, k := range keys {
			hint := action.Params[k]
			opt := "?"
			if hint.Required {
				opt = ""
			}
			parts = append(parts, fmt.Sprintf("%s%s:%s", k, opt, hint.Type))
		}
		params = strings.Join(parts, ", ")
	}

	if params != "" {
		return fmt.Sprintf("%s(%s)", action.Name, params)
	}
	return action.Name
}

func formatActionLine(action contracts.ActionDescriptor) string {
	return fmt.Sprintf("  - %s — %s", formatActionSignature(action), action.Description)
}

// FormatNotices formats human-first baba notices into newline-separated CLI lines.
func FormatNotices(notices []contracts.BabaNotice) string {
	if len(notices) == 0 {
		return ""
	}
	lines := make([]string, 0, len(notices))
	for _, n := range notices {
		if n.Kind == contracts.BabaNoticeAnswered {
			lines = append(lines, fmt.Sprintf("notice: %s (%s): %s", n.Skill, n.BabaID, n.Text))
			continue
		}
		var label string
		switch n.Kind {
		case contracts.BabaNoticeOpenedByPerson:
			label = "opened by person"
		case contracts.BabaNoticeClosedByPerson:
			label = "closed by person"
		default:
			label = "reloaded"
		}
		lines = append(lines, fmt.Sprintf("notice: %s: %s (%s)", label, n.Skill, n.BabaID))
	}
	return strings.Join(lines, "\n")
}

// FormatHeldCall tells an agent plainly what the person must answer, and where.
func FormatHeldCall(call contracts.HeldCall) string {
	name := call.Label
	if name == "" {
		name = string(call.Call)
	}
	return fmt.Sprintf("the person must approve %q → %s\n  they approve or decline it in Baba Studio: %s", name, call.Target, call.StudioURL)
}

// SaidPart is one part of a view's text as an agent reads it: its words, then the offered actions it places.
type SaidPart struct {
	Key  string
	Said string
}

// OtherActionsKey names the part that lists the offered actions no part of the text placed.
const OtherActionsKey = "other actions"

// SaidParts turns the text of a view into what an agent reads. An action a part names but the view does not offer is
// left out, and an offered action that no part names is listed in a last part, so the text can neither promise nor
// hide an action.
func SaidParts(view contracts.BabaView) []SaidPart {
	if len(view.Text) == 0 {
		return nil
	}
	offered := make(map[string]contracts.ActionDescriptor, len(view.Actions))
	for _, action := range view.Actions {
		offered[action.Name] = action
	}
	placed := make(map[string]struct{})
	parts := make([]SaidPart, 0, len(view.Text)+1)
	for _, part := range view.Text {
		lines := []string{strings.TrimRight(part.Text, "\n ")}
		for _, name := range part.Actions {
			if action, ok := offered[name]; ok {
				lines = append(lines, formatActionLine(action))
				placed[name] = struct{}{}
			}
		}
		parts = append(parts, SaidPart{Key: part.Key, Said: strings.Join(lines, "\n")})
	}
	rest := []string{"You can also:"}
	for _, action := range view.Actions {
		if _, ok := placed[action.Name]; !ok {
			rest = append(rest, formatActionLine(action))
		}
	}
	if len(rest) > 1 {
		parts = append(parts, SaidPart{Key: OtherActionsKey, Said: strings.Join(rest, "\n")})
	}
	return parts
}

// formatText renders the text of a view: its parts in their order, a blank line between two.
func formatText(view contracts.BabaView) []string {
	lines := make([]string, 0)
	for _, part := range SaidParts(view) {
		lines = append(lines, "", part.Said)
	}
	if len(view.Links) > 0 {
		lines = append(lines, "", "links: "+strings.Join(view.Links, ", "))
	}
	return lines
}

// FormatView renders a full BabaView as compact CLI text.
func FormatView(label string, gen int, view contracts.BabaView) string {
	lines := []string{
		fmt.Sprintf("%s %s (gen %d) — %s", label, view.Route, gen, view.Title),
	}
	if len(view.Text) > 0 {
		return strings.Join(append(lines, formatText(view)...), "\n")
	}

	if len(view.Facts) > 0 {
		lines = append(lines, "facts:")
		keys := make([]string, 0, len(view.Facts))
		for k := range view.Facts {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		for _, k := range keys {
			lines = append(lines, formatFactBlock("  ", k, view.Facts[k])...)
		}
	} else {
		lines = append(lines, "facts: (none)")
	}

	if len(view.Actions) > 0 {
		lines = append(lines, "actions:")
		for _, h := range view.Actions {
			lines = append(lines, formatActionLine(h))
		}
	} else {
		lines = append(lines, "actions: (none)")
	}

	if len(view.Links) > 0 {
		lines = append(lines, "links: "+strings.Join(view.Links, ", "))
	}

	return strings.Join(lines, "\n")
}

// FormatViewDiff renders a ViewDiff as compact CLI text.
func FormatViewDiff(label string, fromGen, gen int, diff contracts.ViewDiff) string {
	lines := []string{
		fmt.Sprintf("%s %s (diff gen %d -> %d)", label, diff.Route, fromGen, gen),
	}

	if diff.TitleChanged != nil {
		lines = append(lines, fmt.Sprintf("title: %s -> %s",
			formatCompactValue(diff.TitleChanged.Before),
			formatCompactValue(diff.TitleChanged.After),
		))
	}

	gone := make([]string, 0)
	for _, part := range diff.Text {
		if part.Kind == contracts.FactRemoved {
			gone = append(gone, part.Key)
			continue
		}
		lines = append(lines, "", part.Said)
	}
	if len(gone) > 0 {
		lines = append(lines, "", "no longer said: "+strings.Join(gone, ", "))
	}
	if diff.Told && (len(diff.Links.Added) > 0 || len(diff.Links.Removed) > 0) {
		lines = append(lines, "")
	}

	if len(diff.Facts) > 0 {
		lines = append(lines, "facts:")
		for _, f := range diff.Facts {
			switch f.Kind {
			case contracts.FactAdded:
				lines = append(lines, formatFactBlock("  + ", f.Key, f.After)...)
			case contracts.FactRemoved:
				lines = append(lines, fmt.Sprintf("  - %s", f.Key))
			default:
				beforeStr := formatCompactValue(f.Before)
				afterStr := formatCompactValue(f.After)
				afterLines := formatFactBlock("  ~ ", f.Key, f.After)
				if len(afterLines) == 1 && len(beforeStr)+len(afterStr) <= inlineDiffMaxLen {
					lines = append(lines, fmt.Sprintf("  ~ %s: %s -> %s", f.Key, beforeStr, afterStr))
				} else {
					lines = append(lines, afterLines...)
				}
			}
		}
	}

	if len(diff.Actions.Added) > 0 || len(diff.Actions.Removed) > 0 || len(diff.Actions.Changed) > 0 {
		lines = append(lines, "actions:")
		for _, h := range diff.Actions.Added {
			lines = append(lines, fmt.Sprintf("  + %s — %s", formatActionSignature(h), h.Description))
		}
		for _, h := range diff.Actions.Changed {
			lines = append(lines, fmt.Sprintf("  ~ %s — %s", formatActionSignature(h), h.Description))
		}
		for _, name := range diff.Actions.Removed {
			lines = append(lines, fmt.Sprintf("  - %s", name))
		}
	}

	if len(diff.Links.Added) > 0 || len(diff.Links.Removed) > 0 {
		parts := make([]string, 0, len(diff.Links.Added)+len(diff.Links.Removed))
		for _, l := range diff.Links.Added {
			parts = append(parts, "+"+l)
		}
		for _, l := range diff.Links.Removed {
			parts = append(parts, "-"+l)
		}
		lines = append(lines, "links: "+strings.Join(parts, ", "))
	}

	return strings.Join(lines, "\n")
}

// FormatViewRead renders a ViewReadResult with optional leading BabaNotices.
func FormatViewRead(label string, read contracts.ViewReadResult, notices []contracts.BabaNotice) string {
	prefix := FormatNotices(notices)
	var body string

	switch read.Kind {
	case contracts.ViewReadKindFull:
		if read.View != nil {
			body = FormatView(label, read.Gen, *read.View)
		}
	case contracts.ViewReadKindDiff:
		fromGen := 0
		if read.FromGen != nil {
			fromGen = *read.FromGen
		}
		if read.Diff != nil {
			body = FormatViewDiff(label, fromGen, read.Gen, *read.Diff)
		}
	default:
		body = fmt.Sprintf("%s %s unchanged (gen %d)", label, read.Route, read.Gen)
	}

	if prefix != "" {
		return prefix + "\n" + body
	}
	return body
}
