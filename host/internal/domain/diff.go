// The pure difference between two views of one route.
package domain

import (
	"encoding/json"
	"math"
	"reflect"
	"slices"
	"strconv"
)

// ViewDiff is what changed in a view from FromGen to ToGen. A part of the text counts as changed when its words or the
// actions listed under it read differently. Actions is every action offered at ToGen, so one that is gone is not in it.
type ViewDiff struct {
	FromGen      int            `json:"fromGen"`
	ToGen        int            `json:"toGen"`
	Route        string         `json:"route"`
	TitleChanged *string        `json:"titleChanged,omitempty"` // the new title
	AddedFacts   map[string]any `json:"addedFacts"`
	ChangedFacts map[string]any `json:"changedFacts"` // the new values
	RemovedFacts []string       `json:"removedFacts"`
	ChangedParts []TextPart     `json:"changedParts"` // new parts too
	RemovedParts []string       `json:"removedParts"`
	Actions      []ActionSpec   `json:"actions"`
}

// ComputeViewDiff compares two views. Its lists and maps are never nil.
func ComputeViewDiff(fromGen int, prev SessionView, toGen int, curr SessionView) ViewDiff {
	diff := ViewDiff{
		FromGen: fromGen, ToGen: toGen, Route: curr.Route,
		AddedFacts: map[string]any{}, ChangedFacts: map[string]any{}, RemovedFacts: []string{},
		ChangedParts: []TextPart{}, RemovedParts: []string{},
		Actions: append([]ActionSpec{}, curr.Actions...),
	}
	if prev.Title != curr.Title {
		title := curr.Title
		diff.TitleChanged = &title
	}

	for key, now := range curr.Facts {
		if was, known := prev.Facts[key]; !known {
			diff.AddedFacts[key] = now
		} else if !sameValue(was, now) {
			diff.ChangedFacts[key] = now
		}
	}
	for key := range prev.Facts {
		if _, still := curr.Facts[key]; !still {
			diff.RemovedFacts = append(diff.RemovedFacts, key)
		}
	}
	slices.Sort(diff.RemovedFacts)

	prevParts, currParts := SpliceViewActions(prev), SpliceViewActions(curr)
	before, now := saidByKey(prevParts, prev.Actions), saidByKey(currParts, curr.Actions)
	for _, part := range currParts {
		if !slices.Equal(before[part.Key], now[part.Key]) {
			diff.ChangedParts = append(diff.ChangedParts, part)
		}
	}
	for _, part := range prevParts {
		if _, still := now[part.Key]; !still && !slices.Contains(diff.RemovedParts, part.Key) {
			diff.RemovedParts = append(diff.RemovedParts, part.Key)
		}
	}
	return diff
}

// saidByKey gives the words of the parts under each key. Parts that share a key are compared together.
func saidByKey(parts []TextPart, offered []ActionSpec) map[string][]string {
	said := make(map[string][]string, len(parts))
	for _, part := range parts {
		said[part.Key] = append(said[part.Key], formatPart(part, offered))
	}
	return said
}

// sameValue compares two JSON-like values. Numbers are equal by value, whatever their Go type.
func sameValue(a, b any) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	if an, ok := asNumber(a); ok {
		bn, ok := asNumber(b)
		return ok && an.same(bn)
	}

	av, bv := reflect.ValueOf(a), reflect.ValueOf(b)
	switch {
	case isList(av) && isList(bv):
		if av.Len() != bv.Len() {
			return false
		}
		for i := range av.Len() {
			if !sameValue(av.Index(i).Interface(), bv.Index(i).Interface()) {
				return false
			}
		}
		return true
	case av.Kind() == reflect.Map && bv.Kind() == reflect.Map && av.Type().Key() == bv.Type().Key():
		if av.Len() != bv.Len() {
			return false
		}
		for _, key := range av.MapKeys() {
			other := bv.MapIndex(key)
			if !other.IsValid() || !sameValue(av.MapIndex(key).Interface(), other.Interface()) {
				return false
			}
		}
		return true
	default:
		return reflect.DeepEqual(a, b)
	}
}

func isList(v reflect.Value) bool {
	return v.Kind() == reflect.Slice || v.Kind() == reflect.Array
}

// number holds an integer exactly when it is one, since a float cannot tell large ones apart.
type number struct {
	whole   int64
	isWhole bool
	float   float64
}

func (n number) same(other number) bool {
	if n.isWhole && other.isWhole {
		return n.whole == other.whole
	}
	return n.float == other.float || (math.IsNaN(n.float) && math.IsNaN(other.float))
}

func asNumber(value any) (number, bool) {
	if text, ok := value.(json.Number); ok {
		if whole, err := strconv.ParseInt(text.String(), 10, 64); err == nil {
			return number{whole: whole, isWhole: true, float: float64(whole)}, true
		}
		float, err := text.Float64()
		return number{float: float}, err == nil
	}
	v := reflect.ValueOf(value)
	switch {
	case v.CanInt():
		return number{whole: v.Int(), isWhole: true, float: float64(v.Int())}, true
	case v.CanUint():
		return number{whole: int64(v.Uint()), isWhole: v.Uint() <= math.MaxInt64, float: float64(v.Uint())}, true
	case v.CanFloat():
		return number{float: v.Float()}, true
	default:
		return number{}, false
	}
}
