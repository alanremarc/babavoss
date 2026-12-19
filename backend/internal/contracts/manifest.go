// Manifest schema and discovered skill metadata types for surface.json.
package contracts

// CapabilityName identifies a host capability gated by human-approved permissions.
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

// ExecCapabilityScope restricts host.exec to allowlisted commands and optional cwds.
type ExecCapabilityScope struct {
	Commands []string `json:"commands"`
	Cwd      []string `json:"cwd,omitempty"`
}

// NetCapabilityScope restricts host.net to allowlisted host patterns.
type NetCapabilityScope struct {
	Hosts []string `json:"hosts"`
}

// CapabilityDeclarations holds optional per-capability scopes declared in surface.json or granted in permissions.
type CapabilityDeclarations struct {
	FsRead  *FsCapabilityScope   `json:"host.fs.read,omitempty"`
	FsWrite *FsCapabilityScope   `json:"host.fs.write,omitempty"`
	FsWatch *FsCapabilityScope   `json:"host.fs.watch,omitempty"`
	Exec    *ExecCapabilityScope `json:"host.exec,omitempty"`
	Net     *NetCapabilityScope  `json:"host.net,omitempty"`
}

// Has reports whether cap is present on the declarations struct.
func (c *CapabilityDeclarations) Has(cap CapabilityName) bool {
	if c == nil {
		return false
	}
	switch cap {
	case CapFsRead:
		return c.FsRead != nil
	case CapFsWrite:
		return c.FsWrite != nil
	case CapFsWatch:
		return c.FsWatch != nil
	case CapExec:
		return c.Exec != nil
	case CapNet:
		return c.Net != nil
	default:
		return false
	}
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
		if c.Has(cap) {
			out = append(out, cap)
		}
	}
	return out
}

// SurfaceManifest is the validated surface.json manifest for a skill.
type SurfaceManifest struct {
	SchemaVersion int                     `json:"schemaVersion"`
	Name          string                  `json:"name"`
	Version       string                  `json:"version"`
	Description   string                  `json:"description"`
	Icon          string                  `json:"icon,omitempty"`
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
	SkillSourceProject SkillSourceKind = "project"
	SkillSourceGlobal  SkillSourceKind = "global"
)

// SkillBundleMode distinguishes packed dist/ bundles from live dev builds.
type SkillBundleMode string

const (
	SkillBundlePacked SkillBundleMode = "packed"
	SkillBundleDev    SkillBundleMode = "dev"
)

// DiscoveredSkill is a skill located on disk with its manifest and bundle hash.
type DiscoveredSkill struct {
	Name         string          `json:"name"`
	Dir          string          `json:"dir"`
	DistDir      string          `json:"distDir"`
	EntryPath    string          `json:"entryPath"`
	UIPath       string          `json:"uiPath,omitempty"`
	Manifest     SurfaceManifest `json:"manifest"`
	Source       SkillSourceKind `json:"source"`
	Mode         SkillBundleMode `json:"mode"`
	BundleSha256 string          `json:"bundleSha256"`
}
