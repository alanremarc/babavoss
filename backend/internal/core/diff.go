// Pure per-baba route net-diff engine, --gen concurrency guard, and compact CLI text formatter.
package core

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"reflect"
	"sort"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// GenCheckResult is the outcome of comparing an expected generation against current baba generation.
type GenCheckResult struct {
	OK          bool `json:"ok"`
	ExpectedGen int  `json:"expectedGen,omitempty"`
	CurrentGen  int  `json:"currentGen,omitempty"`
}

func toFloat64(v any) (float64, bool) {
	switch n := v.(type) {
	case int:
		return float64(n), true
	case int8:
		return float64(n), true
	case int16:
		return float64(n), true
	case int32:
		return float64(n), true
	case int64:
		return float64(n), true
	case uint:
		return float64(n), true
	case uint8:
		return float64(n), true
	case uint16:
		return float64(n), true
	case uint32:
		return float64(n), true
	case uint64:
		return float64(n), true
	case float32:
		return float64(n), true
	case float64:
		return n, true
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	default:
		return 0, false
	}
}

// DeepEqual compares two arbitrary JSON-like values for structural equality.
func DeepEqual(a, b any) bool {
	if a == nil && b == nil {
		return true
	}
	if a == nil || b == nil {
		return false
	}

	if af, aOk := toFloat64(a); aOk {
		bf, bOk := toFloat64(b)
		if !bOk {
			return false
		}
		if math.IsNaN(af) && math.IsNaN(bf) {
			return true
		}
		return af == bf
	}

	rvA := reflect.ValueOf(a)
	rvB := reflect.ValueOf(b)

	kA := rvA.Kind()
	kB := rvB.Kind()

	if (kA == reflect.Slice || kA == reflect.Array) && (kB == reflect.Slice || kB == reflect.Array) {
		if rvA.Len() != rvB.Len() {
			return false
		}
		for i := range rvA.Len() {
			if !DeepEqual(rvA.Index(i).Interface(), rvB.Index(i).Interface()) {
				return false
			}
		}
		return true
	}

	if kA == reflect.Map && kB == reflect.Map {
		if rvA.Len() != rvB.Len() {
			return false
		}
		iter := rvA.MapRange()
		for iter.Next() {
			k := iter.Key()
			vB := rvB.MapIndex(k)
			if !vB.IsValid() {
				return false
			}
			if !DeepEqual(iter.Value().Interface(), vB.Interface()) {
				return false
			}
		}
		return true
	}

	return reflect.DeepEqual(a, b)
}

// ComputeViewDiff computes the structured net-diff between two ViewSnapshots.
func ComputeViewDiff(prev, next contracts.ViewSnapshot) contracts.ViewDiff {
	var titleChanged *contracts.TitleChange
	if prev.Title != next.Title {
		titleChanged = &contracts.TitleChange{
			Before: prev.Title,
			After:  next.Title,
		}
	}

	keySet := make(map[string]struct{}, len(prev.Facts)+len(next.Facts))
	for k := range prev.Facts {
		keySet[k] = struct{}{}
	}
	for k := range next.Facts {
		keySet[k] = struct{}{}
	}
	allFactKeys := make([]string, 0, len(keySet))
	for k := range keySet {
		allFactKeys = append(allFactKeys, k)
	}
	sort.Strings(allFactKeys)

	facts := make([]contracts.FactChange, 0)
	for _, key := range allFactKeys {
		prevVal, inPrev := prev.Facts[key]
		nextVal, inNext := next.Facts[key]

		if !inPrev && inNext {
			facts = append(facts, contracts.FactChange{
				Key:   key,
				Kind:  contracts.FactAdded,
				After: nextVal,
			})
		} else if inPrev && !inNext {
			facts = append(facts, contracts.FactChange{
				Key:    key,
				Kind:   contracts.FactRemoved,
				Before: prevVal,
			})
		} else if !DeepEqual(prevVal, nextVal) {
			facts = append(facts, contracts.FactChange{
				Key:    key,
				Kind:   contracts.FactChanged,
				Before: prevVal,
				After:  nextVal,
			})
		}
	}

	prevActions := make(map[string]contracts.ActionDescriptor, len(prev.Actions))
	prevActionOrder := make([]string, 0, len(prev.Actions))
	for _, h := range prev.Actions {
		if _, exists := prevActions[h.Name]; !exists {
			prevActionOrder = append(prevActionOrder, h.Name)
		}
		prevActions[h.Name] = h
	}

	nextActions := make(map[string]contracts.ActionDescriptor, len(next.Actions))
	nextActionOrder := make([]string, 0, len(next.Actions))
	for _, h := range next.Actions {
		if _, exists := nextActions[h.Name]; !exists {
			nextActionOrder = append(nextActionOrder, h.Name)
		}
		nextActions[h.Name] = h
	}

	addedActions := make([]contracts.ActionDescriptor, 0)
	removedActions := make([]string, 0)
	changedActions := make([]contracts.ActionDescriptor, 0)

	for _, name := range nextActionOrder {
		desc := nextActions[name]
		prior, ok := prevActions[name]
		if !ok {
			addedActions = append(addedActions, desc)
		} else if !DeepEqual(prior, desc) {
			changedActions = append(changedActions, desc)
		}
	}
	for _, name := range prevActionOrder {
		if _, ok := nextActions[name]; !ok {
			removedActions = append(removedActions, name)
		}
	}

	actions := contracts.ActionDiff{
		Added:   addedActions,
		Removed: removedActions,
		Changed: changedActions,
	}

	prevLinks := make(map[string]struct{}, len(prev.Links))
	prevLinkOrder := make([]string, 0, len(prev.Links))
	for _, l := range prev.Links {
		if _, exists := prevLinks[l]; !exists {
			prevLinks[l] = struct{}{}
			prevLinkOrder = append(prevLinkOrder, l)
		}
	}
	nextLinks := make(map[string]struct{}, len(next.Links))
	nextLinkOrder := make([]string, 0, len(next.Links))
	for _, l := range next.Links {
		if _, exists := nextLinks[l]; !exists {
			nextLinks[l] = struct{}{}
			nextLinkOrder = append(nextLinkOrder, l)
		}
	}

	addedLinks := make([]string, 0)
	removedLinks := make([]string, 0)

	for _, l := range nextLinkOrder {
		if _, ok := prevLinks[l]; !ok {
			addedLinks = append(addedLinks, l)
		}
	}
	for _, l := range prevLinkOrder {
		if _, ok := nextLinks[l]; !ok {
			removedLinks = append(removedLinks, l)
		}
	}

	links := contracts.LinkDiff{
		Added:   addedLinks,
		Removed: removedLinks,
	}

	empty := titleChanged == nil &&
		len(facts) == 0 &&
		len(addedActions) == 0 &&
		len(removedActions) == 0 &&
		len(changedActions) == 0 &&
		len(addedLinks) == 0 &&
		len(removedLinks) == 0

	return contracts.ViewDiff{
		Route:        next.Route,
		TitleChanged: titleChanged,
		Facts:        facts,
		Actions:      actions,
		Links:        links,
		Empty:        empty,
	}
}

// CheckGen checks optimistic concurrency strictly between expectedGen and currentGen.
func CheckGen(expectedGen, currentGen int) GenCheckResult {
	if expectedGen == currentGen {
		return GenCheckResult{OK: true}
	}
	return GenCheckResult{
		OK:          false,
		ExpectedGen: expectedGen,
		CurrentGen:  currentGen,
	}
}

// RouteCursorStore tracks the last observed view snapshot per (babaId, route) pair.
type RouteCursorStore struct {
	mu      sync.Mutex
	cursors map[string]contracts.RouteCursor
}

// NewRouteCursorStore creates an empty RouteCursorStore.
func NewRouteCursorStore() *RouteCursorStore {
	return &RouteCursorStore{
		cursors: make(map[string]contracts.RouteCursor),
	}
}

func cursorKey(babaID, route string) string {
	return babaID + "\x00" + route
}

// Get retrieves the stored cursor for a (babaId, route) pair.
func (s *RouteCursorStore) Get(babaID, route string) (contracts.RouteCursor, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	c, ok := s.cursors[cursorKey(babaID, route)]
	return c, ok
}

// Read updates the cursor and returns full (first read or full=true), unchanged, or diff.
func (s *RouteCursorStore) Read(babaID string, view contracts.ViewSnapshot, gen int, full bool) contracts.ViewReadResult {
	s.mu.Lock()
	defer s.mu.Unlock()

	k := cursorKey(babaID, view.Route)
	prev, hadPrev := s.cursors[k]

	s.cursors[k] = contracts.RouteCursor{
		Route:    view.Route,
		LastGen:  gen,
		LastView: view,
	}

	if full || !hadPrev {
		viewCopy := view
		return contracts.ViewReadResult{
			Kind: contracts.ViewReadKindFull,
			Gen:  gen,
			View: &viewCopy,
		}
	}

	diff := ComputeViewDiff(prev.LastView, view)
	if diff.Empty {
		return contracts.ViewReadResult{
			Kind:  contracts.ViewReadKindUnchanged,
			Gen:   gen,
			Route: view.Route,
		}
	}

	fromGen := prev.LastGen
	return contracts.ViewReadResult{
		Kind:    contracts.ViewReadKindDiff,
		FromGen: &fromGen,
		Gen:     gen,
		Diff:    &diff,
	}
}

// DiffAgainstCursor computes a diff against the stored cursor without mutating it.
func (s *RouteCursorStore) DiffAgainstCursor(babaID string, view contracts.ViewSnapshot) (*contracts.ViewDiff, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()

	prev, ok := s.cursors[cursorKey(babaID, view.Route)]
	if !ok {
		return nil, false
	}

	diff := ComputeViewDiff(prev.LastView, view)
	return &diff, true
}

// ClearBaba removes all stored route cursors for babaID.
func (s *RouteCursorStore) ClearBaba(babaID string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	prefix := babaID + "\x00"
	for k := range s.cursors {
		if strings.HasPrefix(k, prefix) {
			delete(s.cursors, k)
		}
	}
}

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
		name = string(call.Capability)
	}
	return fmt.Sprintf("the person must approve %q → %s\n  they approve or decline it in Baba Studio: %s", name, call.Target, call.StudioURL)
}

// FormatViewSnapshot renders a full ViewSnapshot as compact CLI text.
func FormatViewSnapshot(label string, gen int, view contracts.ViewSnapshot) string {
	lines := []string{
		fmt.Sprintf("%s %s (gen %d) — %s", label, view.Route, gen, view.Title),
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
			body = FormatViewSnapshot(label, read.Gen, *read.View)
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
