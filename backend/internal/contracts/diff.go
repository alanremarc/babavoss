// What changed between two views of a route, and the answers to a view and an action that carry it.
package contracts

import "encoding/json"

// FactChangeKind describes whether a fact key was added, changed, or removed.
type FactChangeKind string

const (
	FactAdded   FactChangeKind = "added"
	FactChanged FactChangeKind = "changed"
	FactRemoved FactChangeKind = "removed"
)

// FactChange records a single fact key delta between two views.
type FactChange struct {
	Key    string         `json:"key"`
	Kind   FactChangeKind `json:"kind"`
	Before any            `json:"before,omitempty"`
	After  any            `json:"after,omitempty"`
}

// MarshalJSON preserves explicit null values for before/after according to Kind.
func (f FactChange) MarshalJSON() ([]byte, error) {
	switch f.Kind {
	case FactAdded:
		return json.Marshal(struct {
			Key   string         `json:"key"`
			Kind  FactChangeKind `json:"kind"`
			After any            `json:"after"`
		}{Key: f.Key, Kind: f.Kind, After: f.After})
	case FactRemoved:
		return json.Marshal(struct {
			Key    string         `json:"key"`
			Kind   FactChangeKind `json:"kind"`
			Before any            `json:"before"`
		}{Key: f.Key, Kind: f.Kind, Before: f.Before})
	default:
		return json.Marshal(struct {
			Key    string         `json:"key"`
			Kind   FactChangeKind `json:"kind"`
			Before any            `json:"before"`
			After  any            `json:"after"`
		}{Key: f.Key, Kind: f.Kind, Before: f.Before, After: f.After})
	}
}

// TitleChange records a view title transition.
type TitleChange struct {
	Before string `json:"before"`
	After  string `json:"after"`
}

// ActionDiff summarizes added, removed, and changed actions.
type ActionDiff struct {
	Added   []ActionDescriptor `json:"added"`
	Removed []string           `json:"removed"`
	Changed []ActionDescriptor `json:"changed"`
}

// LinkDiff summarizes added and removed route links.
type LinkDiff struct {
	Added   []string `json:"added"`
	Removed []string `json:"removed"`
}

// TextChange is one part of a baba's text that an agent has not read in this form: new, changed, or gone.
type TextChange struct {
	Key  string         `json:"key"`
	Kind FactChangeKind `json:"kind"`
	// Said is the part as an agent reads it now, with its actions. It is empty for a part that is gone.
	Said string `json:"said,omitempty"`
}

// ViewDiff is the structured net-diff between two BabaViews on the same route.
type ViewDiff struct {
	Route        string       `json:"route"`
	TitleChanged *TitleChange `json:"titleChanged,omitempty"`
	// Told is set for a view with a text of its own. Then Text holds what changed, and Facts and Actions stay empty:
	// an agent reads the text, not the facts.
	Told    bool         `json:"told,omitempty"`
	Text    []TextChange `json:"text,omitempty"`
	Facts   []FactChange `json:"facts"`
	Actions ActionDiff   `json:"actions"`
	Links   LinkDiff     `json:"links"`
	Empty   bool         `json:"empty"`
}

// RouteCursor stores the last observed view and generation for a baba route.
type RouteCursor struct {
	Route    string   `json:"route"`
	LastGen  int      `json:"lastGen"`
	LastView BabaView `json:"lastView"`
}

// ViewReadKind discriminates full, diff, and unchanged view responses.
type ViewReadKind string

const (
	ViewReadKindFull      ViewReadKind = "full"
	ViewReadKindDiff      ViewReadKind = "diff"
	ViewReadKindUnchanged ViewReadKind = "unchanged"
)

// ViewReadResult is the discriminated union returned by RouteCursorStore.Read.
type ViewReadResult struct {
	Kind    ViewReadKind `json:"kind"`
	Gen     int          `json:"gen"`
	FromGen *int         `json:"fromGen,omitempty"`
	View    *BabaView    `json:"view,omitempty"`
	Diff    *ViewDiff    `json:"diff,omitempty"`
	Route   string       `json:"route,omitempty"`
}
