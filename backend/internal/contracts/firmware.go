// Firmware: what a file says of itself, what is known of it, what it gives (views, their actions, and the results of actions), and what boot finds.
package contracts

import "context"

// DeclaredPaths holds the path globs a baba may read, write, and watch, declared by its firmware. No other host call
// needs its targets declared.
type DeclaredPaths struct {
	Read  []string `json:"read,omitempty"`
	Write []string `json:"write,omitempty"`
	Watch []string `json:"watch,omitempty"`
}

// For returns the globs declared for one of the host.fs calls, or nil.
func (p *DeclaredPaths) For(call HostCallName) []string {
	if p == nil {
		return nil
	}
	switch call {
	case CallFsRead:
		return p.Read
	case CallFsWrite:
		return p.Write
	case CallFsWatch:
		return p.Watch
	default:
		return nil
	}
}

// About is what a firmware says of itself beside its form.
type About struct {
	Name string `json:"name"`
	// Description says what a baba of this firmware is for and when to make one.
	Description string `json:"description"`
	// Version is the author's own label. It decides nothing: a version is the hash of the file.
	Version string `json:"version,omitempty"`
	// Paths declares the files its babas may reach.
	Paths *DeclaredPaths `json:"paths,omitempty"`
	// Calls names the host calls its babas can make. It is a statement to check against: any other call still runs.
	Calls []NamedCall `json:"calls,omitempty"`
	// Settings says that its screen has a page for settings.
	Settings bool `json:"settings,omitempty"`
	// CoopCoep has its page served cross-origin isolated.
	CoopCoep bool `json:"coopCoep,omitempty"`
}

// Description is what firmware says of itself when it is loaded, before boot.
type Description struct {
	// Form is the shape of the body the firmware writes, by name and number, such as "canvas/1".
	Form  string `json:"form"`
	About About  `json:"about"`
}

// DescribeFirmware runs firmware once, without the outside and without a baba, and returns what it says of itself. name is
// what to call it until it has said so.
type DescribeFirmware func(ctx context.Context, name, code string) (Description, error)

// ToolSourceKind says whether a tool is the person's own, or else lies in the folder or was given.
type ToolSourceKind string

const (
	ToolSourceFolder ToolSourceKind = "folder"
	ToolSourceGlobal ToolSourceKind = "global"
)

// What a tool's folder holds: the firmware, and beside it the folder of its screen and its square image.
const (
	FirmwareFile       = "firmware.js"
	ScreenFolder       = "screen"
	FirmwareAvatarFile = "avatar.svg"
)

// DiscoveredTool is a firmware file on disk, and what it said when it was described.
type DiscoveredTool struct {
	// Name is the name the firmware gives itself. A broken one goes by its folder's name.
	Name string
	// File is the absolute path of the firmware, and Code what it holds.
	File string
	Code string
	// Screen is the folder of the screen's files beside the firmware, or empty when there is none.
	Screen string
	Source ToolSourceKind
	Form   string
	About  About
	// Version is git's hash of the file.
	Version string
	HasUI   bool
	// Avatar is the content of avatar.svg beside the firmware, or empty.
	Avatar string
	// Broken says why the firmware could not be described, or is empty.
	Broken string
}

// SkillScope says whose skills are meant: a folder's, the person's, or both.
type SkillScope string

const (
	ScopeAll    SkillScope = "all"
	ScopeFolder SkillScope = "folder"
	ScopePerson SkillScope = "person"
)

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
	// Text is what the firmware tells an agent of this view, in the order to read it. Without it an agent gets the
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
