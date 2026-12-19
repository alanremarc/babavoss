// Hexagonal port interfaces for runtime, capabilities, storage, audit, journal, permissions, settings, and discovery.
package contracts

import "context"

// HeadlessLaunchSpec contains everything a HeadlessRuntime adapter needs to boot a skill page.
type HeadlessLaunchSpec struct {
	PageID          string
	Skill           DiscoveredSkill
	PageURL         string
	RPCURL          string
	LaunchToken     string
	EntryBundleCode string
}

// HeadlessInstance represents a running headless page VM.
type HeadlessInstance interface {
	ID() string
	Backend() string
	Stop(ctx context.Context) error
}

// HeadlessRuntime launches headless skill pages (e.g., Lightpanda CDP or embedded JS runtime).
type HeadlessRuntime interface {
	Name() string
	IsAvailable(ctx context.Context) bool
	Launch(ctx context.Context, spec HeadlessLaunchSpec) (HeadlessInstance, error)
}

// HostSyscallContext identifies the calling page, skill, and workspace for capability execution.
type HostSyscallContext struct {
	PageID         string
	Skill          DiscoveredSkill
	WorkspaceRoot  string
	EmitWatchEvent func(event FsWatchEvent)
}

// HostCapabilities executes policy-approved host.* syscalls on behalf of a page VM.
type HostCapabilities interface {
	Execute(ctx context.Context, method CapabilityName, params any, syscallCtx HostSyscallContext) (any, error)
	CloseWatches(ctx context.Context, pageID string) error
}

// SaveStore persists per-page auto-checkpoints at saves/<pageId>.save.json.
type SaveStore interface {
	Load(ctx context.Context, pageID string) (*SaveEnvelope, error)
	Save(ctx context.Context, envelope SaveEnvelope) error
	List(ctx context.Context) ([]SaveEnvelope, error)
	Remove(ctx context.Context, pageID string) error
}

// SnapshotStore persists manual and auto snapshots at snapshots/<pageId>/<snapshotId>.snapshot.json.
type SnapshotStore interface {
	Save(ctx context.Context, snap PageSnapshotFile) (PageSnapshotMeta, error)
	Load(ctx context.Context, pageID, snapshotID string) (*PageSnapshotFile, error)
	List(ctx context.Context, pageID string) ([]PageSnapshotMeta, error)
	Count(ctx context.Context, pageID string) (int, error)
	Remove(ctx context.Context, pageID, snapshotID string) (bool, error)
	RemoveAll(ctx context.Context, pageID string) error
}

// AuditLog appends and reads per-page JSONL audit events.
type AuditLog interface {
	Append(ctx context.Context, event AuditEvent) error
	Read(ctx context.Context, pageID string) ([]AuditEvent, error)
}

// JournalStore appends and reads agent journal entries. A non-empty projectDir selects that workspace's
// git-ignored <projectDir>/.baba/journal.local.json; an empty one selects journal.json under SURFACE_HOME.
type JournalStore interface {
	Append(ctx context.Context, projectDir string, entry JournalEntry) error
	Read(ctx context.Context, projectDir string) ([]JournalEntry, error)
	File(projectDir string) string
}

// PermissionStore reads and writes human-approved capability grants across layers.
type PermissionStore interface {
	Load(ctx context.Context) (PermissionStoreData, error)
	Save(ctx context.Context, data PermissionStoreData) error
	GetGrant(ctx context.Context, skill string) (*PermissionGrant, error)
	SetGrant(ctx context.Context, skill string, grant PermissionGrant) error
	RevokeGrant(ctx context.Context, skill string) error
	LoadLayer(ctx context.Context, layer ConfigLayer, projectDir string) (PermissionStoreData, error)
	SetLayerGrant(ctx context.Context, layer ConfigLayer, skill string, grant PermissionGrant, projectDir string) error
	DeleteLayerGrant(ctx context.Context, layer ConfigLayer, skill string, projectDir string) error
	LayerFiles(projectDir string) LayerFiles
}

// SettingsStore reads and writes Studio appearance and layout settings across layers.
type SettingsStore interface {
	Load(ctx context.Context) (StudioSettings, error)
	Save(ctx context.Context, settings StudioSettings) error
	Patch(ctx context.Context, patch StudioSettingsPatch) (StudioSettings, error)
	LoadLayer(ctx context.Context, layer ConfigLayer, projectDir string) (StudioSettingsPatch, error)
	PatchLayer(ctx context.Context, layer ConfigLayer, patch StudioSettingsPatch, projectDir string) (StudioSettingsPatch, error)
	ResetLayer(ctx context.Context, layer ConfigLayer, keys []StudioSettingKey, projectDir string) (StudioSettingsPatch, error)
	LoadSkillLayer(ctx context.Context, skill string, layer ConfigLayer, projectDir string) (map[string]any, error)
	PatchSkillLayer(ctx context.Context, skill string, layer ConfigLayer, values map[string]any, projectDir string) (map[string]any, error)
	ResetSkillLayer(ctx context.Context, skill string, layer ConfigLayer, keys []string, projectDir string) (map[string]any, error)
	LayerFiles(projectDir string) LayerFiles
}

// SkillRegistry discovers skills in a project directory and global user skills directory.
type SkillRegistry interface {
	Discover(ctx context.Context, projectDir string) ([]DiscoveredSkill, error)
	Find(ctx context.Context, projectDir string, skillName string) (*DiscoveredSkill, error)
}

// ProjectStore persists the registry of known project workspaces.
type ProjectStore interface {
	List(ctx context.Context) ([]ProjectRecord, error)
	GetBySlug(ctx context.Context, slug string) (*ProjectRecord, error)
	GetByPath(ctx context.Context, projectDir string) (*ProjectRecord, error)
	Touch(ctx context.Context, projectDir string, name string) (ProjectRecord, error)
	Remove(ctx context.Context, slug string) (bool, error)
}

// ServiceInstallResult is returned by HostServiceManager.Install.
type ServiceInstallResult struct {
	UnitFile string
	Service  ServiceStatus
}

// ServiceRemoveResult is returned by HostServiceManager.Remove.
type ServiceRemoveResult struct {
	UnitFile string
	Service  ServiceStatus
}

// HostServiceManager manages OS-level daemon installation (systemd / launchd).
type HostServiceManager interface {
	Inspect(ctx context.Context) (ServiceStatus, error)
	Install(ctx context.Context) (ServiceInstallResult, error)
	Remove(ctx context.Context) (ServiceRemoveResult, error)
	Restart(ctx context.Context) error
}
