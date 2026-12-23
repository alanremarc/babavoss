// What a program gives: views, the actions in them, and the results of actions.
package contracts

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
