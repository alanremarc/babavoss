// Hexagonal port interfaces for runtime, capabilities, storage, audit, journal, settings, and discovery.
package contracts

import "context"

// HeadlessLaunchSpec contains everything a HeadlessRuntime adapter needs to boot a skill baba.
type HeadlessLaunchSpec struct {
	BabaID          string
	Skill           DiscoveredSkill
	BabaURL         string
	RPCURL          string
	LaunchToken     string
	EntryBundleCode string
}

// HeadlessInstance represents a running headless baba VM.
type HeadlessInstance interface {
	ID() string
	Backend() string
	Stop(ctx context.Context) error
}

// HeadlessRuntime launches headless skill babas (embedded QuickJS, or a stub in tests).
type HeadlessRuntime interface {
	Name() string
	IsAvailable(ctx context.Context) bool
	Launch(ctx context.Context, spec HeadlessLaunchSpec) (HeadlessInstance, error)
}

// HostSyscallContext identifies the calling baba, skill, and home for capability execution.
type HostSyscallContext struct {
	BabaID         string
	Skill          DiscoveredSkill
	HomeRoot       string
	Cause          CallCause
	EmitWatchEvent func(event FsWatchEvent)
}

// HostCapabilities checks, runs, and records host.* calls on behalf of a baba VM.
type HostCapabilities interface {
	Execute(ctx context.Context, method CapabilityName, params any, syscallCtx HostSyscallContext) (any, error)
	CloseWatches(ctx context.Context, babaID string) error
}

// BabaStore keeps each baba as one folder, <home>/.baba/babas/<babaId>/. The folder's place decides the home.
type BabaStore interface {
	// Find returns the home a baba lives in, or "" when no home has it.
	Find(ctx context.Context, babaID string) string
	// Load returns nil when the baba has no state. A state that cannot be read is an error, never a missing one.
	Load(ctx context.Context, babaID string) (*SaveEnvelope, error)
	Save(ctx context.Context, envelope SaveEnvelope) error
	List(ctx context.Context) ([]StoredBaba, error)
	Remove(ctx context.Context, babaID string) error
	// RemoveUnchanged deletes a baba in which nothing changed, and reports whether it did.
	RemoveUnchanged(ctx context.Context, homeDir, babaID string) (bool, error)

	// The reset methods keep what the last reset cleared, for one undo.
	LoadReset(ctx context.Context, babaID string) (*SaveEnvelope, error)
	SaveReset(ctx context.Context, envelope SaveEnvelope) error
	RemoveReset(ctx context.Context, babaID string) error

	// Code returns what the baba's code folder holds and where it is, or nil when it has none yet.
	Code(homeDir, babaID string) (*BabaCode, string)
	// StageCode copies a skill's built program next to the baba's code, to be tried before AdoptCode swaps it in.
	StageCode(homeDir, babaID string, skill DiscoveredSkill) (string, error)
	AdoptCode(homeDir, babaID string) error
	DropStagedCode(homeDir, babaID string) error
	FailedUpdate(homeDir, babaID string) *FailedUpdate
	SetFailedUpdate(homeDir, babaID string, failed *FailedUpdate) error

	Claim(homeDir, babaID string) *RuntimeClaim
	SetClaim(homeDir, babaID string, claim *RuntimeClaim) error
}

// AuditLog appends and reads per-baba JSONL audit events.
type AuditLog interface {
	Append(ctx context.Context, event AuditEvent) error
	Read(ctx context.Context, babaID string) ([]AuditEvent, error)
}

// JournalStore persists agent journals in the runtime dataDir, one per home directory. An empty homeDir selects
// the user-level journal.
type JournalStore interface {
	Append(ctx context.Context, homeDir string, entry JournalEntry) error
	Read(ctx context.Context, homeDir string) ([]JournalEntry, error)
	File(homeDir string) string
}

// SettingsStore reads and writes Studio appearance and layout settings across layers.
type SettingsStore interface {
	Load(ctx context.Context) (StudioSettings, error)
	Save(ctx context.Context, settings StudioSettings) error
	Patch(ctx context.Context, patch StudioSettingsPatch) (StudioSettings, error)
	LoadLayer(ctx context.Context, layer ConfigLayer, homeDir string) (StudioSettingsPatch, error)
	PatchLayer(ctx context.Context, layer ConfigLayer, patch StudioSettingsPatch, homeDir string) (StudioSettingsPatch, error)
	ResetLayer(ctx context.Context, layer ConfigLayer, keys []StudioSettingKey, homeDir string) (StudioSettingsPatch, error)
	LoadSkillLayer(ctx context.Context, skill string, layer ConfigLayer, homeDir string) (map[string]any, error)
	PatchSkillLayer(ctx context.Context, skill string, layer ConfigLayer, values map[string]any, homeDir string) (map[string]any, error)
	ResetSkillLayer(ctx context.Context, skill string, layer ConfigLayer, keys []string, homeDir string) (map[string]any, error)
	LayerFiles(homeDir string) LayerFiles
}

// SkillRegistry discovers skills in a home directory and global user skills directory.
type SkillRegistry interface {
	Discover(ctx context.Context, homeDir string) ([]DiscoveredSkill, error)
	Find(ctx context.Context, homeDir string, skillName string) (*DiscoveredSkill, error)
	// Avatars returns the images of a home's blueprints by skill name, "" where the author drew none.
	Avatars(ctx context.Context, homeDir string) (map[string]string, error)
}

// HomeStore persists the registry of known homes.
type HomeStore interface {
	List(ctx context.Context) ([]HomeRecord, error)
	GetBySlug(ctx context.Context, slug string) (*HomeRecord, error)
	GetByPath(ctx context.Context, homeDir string) (*HomeRecord, error)
	Touch(ctx context.Context, homeDir string, name string) (HomeRecord, error)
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
