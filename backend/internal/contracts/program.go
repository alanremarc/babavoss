// What a program gives: its form, views, the actions in them, and the results of actions.
package contracts

// Description is what a program says of itself when it is loaded, before boot.
type Description struct {
	// Form is the shape of the body the program writes, by name and number, such as "canvas/1".
	Form string `json:"form"`
}

// Found is what boot finds: a body, and what the envelope says of it.
type Found struct {
	// Form is empty when the body was written before forms existed.
	Form string `json:"form"`
	// Version is the hash of the firmware that last wrote the body, or empty.
	Version string `json:"version"`
	Body    any    `json:"body"`
}

// ActionParam describes a single parameter accepted by an action.
type ActionParam struct {
	Type        string `json:"type"`
	Required    bool   `json:"required,omitempty"`
	Description string `json:"description,omitempty"`
}

// ActionDescriptor describes an action exposed by a baba view.
type ActionDescriptor struct {
	Name        string                 `json:"name"`
	Description string                 `json:"description"`
	Params      map[string]ActionParam `json:"params,omitempty"`
}

// BabaView is the structured view returned by window.__baba.view(route).
type BabaView struct {
	Route   string             `json:"route"`
	Title   string             `json:"title"`
	Facts   map[string]any     `json:"facts"`
	Actions []ActionDescriptor `json:"actions"`
	Links   []string           `json:"links,omitempty"`
	// Text is what the program tells an agent of this view, in the order to read it. Without it an agent gets the
	// facts and the actions as a listing.
	Text []TextPart `json:"text,omitempty"`
}

// TextPart is one part of what a baba tells an agent: its words, and the offered actions that stand with them.
type TextPart struct {
	// Key names the part from one read to the next. A later read carries only the parts that changed.
	Key  string `json:"key"`
	Text string `json:"text"`
	// Actions names offered actions. One that the view does not offer is left out.
	Actions []string `json:"actions,omitempty"`
}

// ActResult is the union result of window.__baba.act(action, payload) (success or 422 refusal).
type ActResult struct {
	OK      bool   `json:"ok"`
	Status  int    `json:"status,omitempty"`
	Quiet   bool   `json:"quiet,omitempty"`
	Route   string `json:"route,omitempty"`
	Summary string `json:"summary,omitempty"`
	Reason  string `json:"reason,omitempty"`
}
