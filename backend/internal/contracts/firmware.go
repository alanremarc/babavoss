// Firmware: what a program file says of itself, and what is known of the file.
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

// Description is what a program says of itself when it is loaded, before boot.
type Description struct {
	// Form is the shape of the body the program writes, by name and number, such as "canvas/1".
	Form  string `json:"form"`
	About About  `json:"about"`
}

// DescribeProgram runs a program once, without the outside and without a baba, and returns what it says of itself. name is
// what to call it until it has said so.
type DescribeProgram func(ctx context.Context, name, code string) (Description, error)

// SkillSourceKind says whether a skill is the person's own, or else lies in the folder or was given.
type SkillSourceKind string

const (
	SkillSourceHome   SkillSourceKind = "home"
	SkillSourceGlobal SkillSourceKind = "global"
)

// Names of the files a build makes: the firmware, the screen's code, and the blueprint's own square image.
const (
	FirmwareFile        = "blueprint.js"
	ScreenFile          = "ui.js"
	BlueprintAvatarFile = "avatar.svg"
)

// DiscoveredSkill is a firmware file on disk, and what it said when it was described.
type DiscoveredSkill struct {
	// Name is the name the firmware gives itself. A broken one goes by its folder's name.
	Name string
	// File is the firmware itself, and Code what it holds. Code is empty for a baba's own copy, which is read when it runs.
	File string
	Code string
	// Folder holds the screen's files and the avatar beside the firmware. It is empty when the file stands alone.
	Folder string
	// Dir is the folder its author works in, one above Folder, where SKILL.md lies.
	Dir    string
	Source SkillSourceKind
	Form   string
	About  About
	// Version is git's hash of the file.
	Version string
	// Files is a digest of Folder. It only tells that files beside the firmware changed.
	Files string
	HasUI bool
	// Avatar is the content of avatar.svg beside the firmware, or empty.
	Avatar string
	// Broken says why the firmware could not be described, or is empty.
	Broken string
}

// SkillScope says whose skills are meant: a folder's, the person's, or both.
type SkillScope string

const (
	ScopeAll    SkillScope = "all"
	ScopeHome   SkillScope = "home"
	ScopePerson SkillScope = "person"
)
