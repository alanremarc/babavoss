// Pure difference between two views, by fact, action, and link.
package core

import (
	"encoding/json"
	"math"
	"reflect"
	"sort"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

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

// deepEqual compares two arbitrary JSON-like values for structural equality.
func deepEqual(a, b any) bool {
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
			if !deepEqual(rvA.Index(i).Interface(), rvB.Index(i).Interface()) {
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
			if !deepEqual(iter.Value().Interface(), vB.Interface()) {
				return false
			}
		}
		return true
	}

	return reflect.DeepEqual(a, b)
}

// computeViewDiff computes the structured net-diff between two BabaViews.
func computeViewDiff(prev, next contracts.BabaView) contracts.ViewDiff {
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
		} else if !deepEqual(prevVal, nextVal) {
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
		} else if !deepEqual(prior, desc) {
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

	if len(next.Text) > 0 {
		text := textChanges(prev, next)
		return contracts.ViewDiff{
			Route:        next.Route,
			TitleChanged: titleChanged,
			Told:         true,
			Text:         text,
			Facts:        []contracts.FactChange{},
			Actions:      contracts.ActionDiff{Added: []contracts.ActionDescriptor{}, Removed: []string{}, Changed: []contracts.ActionDescriptor{}},
			Links:        links,
			Empty:        titleChanged == nil && len(text) == 0 && len(addedLinks) == 0 && len(removedLinks) == 0,
		}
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

// textChanges lists the parts of next's text that prev did not say in the same words, and the parts that are gone.
func textChanges(prev, next contracts.BabaView) []contracts.TextChange {
	before := make(map[string]string)
	for _, part := range SaidParts(prev) {
		before[part.Key] = part.Said
	}
	changes := make([]contracts.TextChange, 0)
	now := make(map[string]struct{})
	for _, part := range SaidParts(next) {
		now[part.Key] = struct{}{}
		was, known := before[part.Key]
		switch {
		case !known:
			changes = append(changes, contracts.TextChange{Key: part.Key, Kind: contracts.FactAdded, Said: part.Said})
		case was != part.Said:
			changes = append(changes, contracts.TextChange{Key: part.Key, Kind: contracts.FactChanged, Said: part.Said})
		}
	}
	for _, part := range SaidParts(prev) {
		if _, still := now[part.Key]; !still {
			changes = append(changes, contracts.TextChange{Key: part.Key, Kind: contracts.FactRemoved})
		}
	}
	return changes
}
