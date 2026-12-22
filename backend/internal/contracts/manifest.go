// Manifest schema and discovered skill metadata types for blueprint.json.
package contracts

// CapabilityName identifies a host capability.
type CapabilityName string

const (
	CapFsRead  CapabilityName = "host.fs.read"
	CapFsWrite CapabilityName = "host.fs.write"
	CapFsWatch CapabilityName = "host.fs.watch"
	CapExec    CapabilityName = "host.exec"
	CapNet     CapabilityName = "host.net"
)

// CapabilityNames lists all five canonical host capabilities in fixed order.
var CapabilityNames = []CapabilityName{
	CapFsRead,
	CapFsWrite,
	CapFsWatch,
	CapExec,
	CapNet,
}

// IsValidCapabilityName reports whether name is one of the five canonical capabilities.
func IsValidCapabilityName(name string) bool {
	switch CapabilityName(name) {
	case CapFsRead, CapFsWrite, CapFsWatch, CapExec, CapNet:
		return true
	default:
		return false
	}
}

// FsCapabilityScope restricts filesystem capabilities to allowed path globs.
type FsCapabilityScope struct {
	Paths []string `json:"paths"`
}

// CapabilityDeclarations holds the file paths a baba may reach, declared in blueprint.json. host.exec and host.net need
// no declaration: they are labelled, recorded, and controlled instead.
type CapabilityDeclarations struct {
	FsRead  *FsCapabilityScope `json:"host.fs.read,omitempty"`
	FsWrite *FsCapabilityScope `json:"host.fs.write,omitempty"`
	FsWatch *FsCapabilityScope `json:"host.fs.watch,omitempty"`
}

// FsScope returns the filesystem scope for host.fs.read/write/watch, or nil.
func (c *CapabilityDeclarations) FsScope(cap CapabilityName) *FsCapabilityScope {
	if c == nil {
		return nil
	}
	switch cap {
	case CapFsRead:
		return c.FsRead
	case CapFsWrite:
		return c.FsWrite
	case CapFsWatch:
		return c.FsWatch
	default:
		return nil
	}
}

// DeclaredNames returns all declared capability names in canonical order.
func (c *CapabilityDeclarations) DeclaredNames() []CapabilityName {
	if c == nil {
		return nil
	}
	out := make([]CapabilityName, 0, len(CapabilityNames))
	for _, cap := range CapabilityNames {
		if c.FsScope(cap) != nil {
			out = append(out, cap)
		}
	}
	return out
}

// BlueprintManifest is the validated blueprint.json manifest for a skill.
type BlueprintManifest struct {
	SchemaVersion int                     `json:"schemaVersion"`
	Name          string                  `json:"name"`
	Version       string                  `json:"version"`
	Description   string                  `json:"description"`
	Entry         string                  `json:"entry"`
	UI            string                  `json:"ui,omitempty"`
	Settings      bool                    `json:"settings,omitempty"`
	Dist          string                  `json:"dist"`
	CoopCoep      *bool                   `json:"coopCoep,omitempty"`
	Capabilities  *CapabilityDeclarations `json:"capabilities,omitempty"`
}

// SkillSourceKind distinguishes project-scoped skills from user-global skills.
type SkillSourceKind string

const (
	SkillSourceHome   SkillSourceKind = "home"
	SkillSourceGlobal SkillSourceKind = "global"
)

// SkillBundleMode distinguishes packed dist/ bundles from live dev builds.
type SkillBundleMode string

const (
	SkillBundlePacked SkillBundleMode = "packed"
	SkillBundleDev    SkillBundleMode = "dev"
)

// BlueprintAvatarFile is the blueprint's own square image, beside its manifest.
const BlueprintAvatarFile = "avatar.svg"

// DiscoveredSkill is a skill located on disk with its manifest and bundle hash.
type DiscoveredSkill struct {
	Name         string            `json:"name"`
	Dir          string            `json:"dir"`
	DistDir      string            `json:"distDir"`
	EntryPath    string            `json:"entryPath"`
	UIPath       string            `json:"uiPath,omitempty"`
	Manifest     BlueprintManifest `json:"manifest"`
	Source       SkillSourceKind   `json:"source"`
	Mode         SkillBundleMode   `json:"mode"`
	BundleSha256 string            `json:"bundleSha256"`
	// Avatar is the content of avatar.svg beside the manifest, or empty.
	Avatar string `json:"-"`
}
