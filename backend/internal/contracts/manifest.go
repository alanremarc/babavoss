// blueprint.json, and what is known of a skill that has one.
package contracts

// DeclaredPaths holds the path globs a baba may read, write, and watch, declared in blueprint.json. No other host call
// needs a declaration: they are labelled, recorded, and controlled instead.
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

// BlueprintManifest is the validated blueprint.json manifest for a skill.
type BlueprintManifest struct {
	SchemaVersion int            `json:"schemaVersion"`
	Name          string         `json:"name"`
	Version       string         `json:"version"`
	Description   string         `json:"description"`
	Entry         string         `json:"entry"`
	UI            string         `json:"ui,omitempty"`
	Settings      bool           `json:"settings,omitempty"`
	Dist          string         `json:"dist"`
	CoopCoep      *bool          `json:"coopCoep,omitempty"`
	Paths         *DeclaredPaths `json:"paths,omitempty"`
}

// SkillSourceKind says whether a skill lies in the home or in one of the folders for every home.
type SkillSourceKind string

const (
	SkillSourceHome   SkillSourceKind = "home"
	SkillSourceGlobal SkillSourceKind = "global"
)

// Names of a skill's files: the blueprint's manifest, and its built program in the dist folder.
const (
	BlueprintManifestName = "blueprint.json"
	BlueprintBundleName   = "blueprint.js"
)

// BlueprintAvatarFile is the blueprint's own square image, beside its manifest.
const BlueprintAvatarFile = "avatar.svg"

// DiscoveredSkill is a skill found on disk that has a blueprint.
type DiscoveredSkill struct {
	Name      string            `json:"name"`
	Dir       string            `json:"dir"`
	DistDir   string            `json:"distDir"`
	EntryPath string            `json:"entryPath"`
	UIPath    string            `json:"uiPath,omitempty"`
	Manifest  BlueprintManifest `json:"manifest"`
	Source    SkillSourceKind   `json:"source"`
	// BundleSha256 names the content of the dist folder. It is empty while the blueprint is not built.
	BundleSha256 string `json:"bundleSha256"`
	// Avatar is the content of avatar.svg beside the manifest, or empty.
	Avatar string `json:"-"`
}

// Built says whether the blueprint's program is built. The voss runs nothing else.
func (s DiscoveredSkill) Built() bool {
	return s.BundleSha256 != ""
}

// SkillScope says whose skills are meant: a home's, the person's, or both.
type SkillScope string

const (
	ScopeAll    SkillScope = "all"
	ScopeHome   SkillScope = "home"
	ScopePerson SkillScope = "person"
)
