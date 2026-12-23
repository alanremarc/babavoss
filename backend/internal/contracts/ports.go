// The ports: what the voss and the CLI need from a machine, for adapters to provide.
package contracts

import (
	"context"
	"encoding/json"
	"time"
)

// VMSpec is what a VMRunner needs to start one baba's program.
type VMSpec struct {
	ID     string // names this run
	BabaID string
	Skill  DiscoveredSkill
	Code   string // the whole program: one file that imports nothing
	Calls  VMCalls
	// Seed decides every chance value of the run. StartedAt is the time the program is given while it loads.
	Seed      string
	StartedAt time.Time
}

// VMCalls is a program's only outside: the host calls it makes. Call runs on a goroutine of its own, so several calls of
// one program can be in flight, some even before Launch returns. Its ctx ends with the VM. The program gets the result,
// or the error as a HostErrorShape. vm is the one that calls, and later events of a watch go to its WatchEvent.
type VMCalls interface {
	Call(ctx context.Context, vm VM, name HostCallName, params json.RawMessage, cause *CallCause) (any, error)
}

// VM is one running program. It answers its requests in the order they came. A request fails with a ProgramError when the
// program itself failed. A cause comes back with every host call that descends from the request. The program's clock stands
// at the host's time of whatever reached it last. View and Act return the time the program was given for that request.
type VM interface {
	ID() string
	// Describe returns what the program said of itself when it started.
	Describe() Description
	// Boot gives the program the body it goes on from, or nil to make the first one. It comes once, before any view, act,
	// or dump. The program refuses a body by failing.
	Boot(ctx context.Context, found *Found) error
	View(ctx context.Context, route string, cause *CallCause) (view BabaView, at time.Time, err error)
	// Act runs an action. route is the one the operator is at, or "".
	Act(ctx context.Context, action string, payload any, route string, cause *CallCause) (result ActResult, at time.Time, err error)
	Dump(ctx context.Context) (any, error)
	// Birth asks the program's birth rule. rule is false when it has none.
	Birth(ctx context.Context, input BirthInput) (birth Birth, rule bool, err error)
	// WatchEvent tells the program of a change it watches. A request made after it already knows the change.
	WatchEvent(event FsWatchEvent)
	// Done is closed when the VM ended, by Stop or by itself.
	Done() <-chan struct{}
	Stop(ctx context.Context) error
}

// VMRunner starts VMs (embedded QuickJS). Launch returns when the program has described itself and is ready to boot; ctx bounds only the start.
type VMRunner interface {
	Name() string
	Launch(ctx context.Context, spec VMSpec) (VM, error)
}

// CallContext says which baba makes a host call, and why.
type CallContext struct {
	BabaID         string
	Skill          DiscoveredSkill
	HomeDir        string
	Cause          CallCause
	EmitWatchEvent func(event FsWatchEvent)
}

// HostCalls checks, runs, and records host.* calls for the baba that makes them.
type HostCalls interface {
	Execute(ctx context.Context, call HostCallName, params any, callCtx CallContext) (any, error)
	CloseWatches(ctx context.Context, babaID string) error
}

// BabaStore keeps each baba as one folder, <home>/.baba/babas/<babaId>/. The folder's place decides the home.
type BabaStore interface {
	// HoldsBabas says whether babas live in a folder.
	HoldsBabas(homeDir string) bool
	// Find returns the home a baba lives in, or "" when no home has it.
	Find(ctx context.Context, babaID string) string
	// Load returns nil when the baba has no state. A state that cannot be read is an error, never a missing one.
	Load(ctx context.Context, babaID string) (*SavedBaba, error)
	Save(ctx context.Context, saved SavedBaba) error
	List(ctx context.Context) ([]StoredBaba, error)
	Remove(ctx context.Context, babaID string) error
	// RemoveUnchanged deletes a baba in which nothing changed, and reports whether it did.
	RemoveUnchanged(ctx context.Context, homeDir, babaID string) (bool, error)

	// Snapshots returns the snapshots of a baba, the newest first.
	Snapshots(ctx context.Context, babaID string) ([]Snapshot, error)
	// SaveSnapshot keeps a snapshot under its gen, and drops the oldest ones beyond KeptSnapshots.
	SaveSnapshot(ctx context.Context, snapshot Snapshot) error

	// Code returns what the baba's code folder holds and where it is, or nil when it has none yet.
	Code(homeDir, babaID string) (*BabaCode, string)
	// StageCode copies a firmware and the files beside it next to the baba's code, for AdoptCode to swap in.
	StageCode(homeDir, babaID string, skill DiscoveredSkill) (string, error)
	AdoptCode(homeDir, babaID string) error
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

// JournalStore persists agent journals in the data folder, one per home. An empty homeDir selects
// the person's own journal.
type JournalStore interface {
	Append(ctx context.Context, homeDir string, entry JournalEntry) error
	Read(ctx context.Context, homeDir string) ([]JournalEntry, error)
	File(homeDir string) string
}

// SettingsStore reads and writes Studio appearance and layout settings across layers.
type SettingsStore interface {
	LoadLayer(ctx context.Context, layer ConfigLayer, homeDir string) (StudioSettingsPatch, error)
	PatchLayer(ctx context.Context, layer ConfigLayer, patch StudioSettingsPatch, homeDir string) (StudioSettingsPatch, error)
	ResetLayer(ctx context.Context, layer ConfigLayer, keys []StudioSettingKey, homeDir string) (StudioSettingsPatch, error)
	LoadSkillLayer(ctx context.Context, skill string, layer ConfigLayer, homeDir string) (map[string]any, error)
	PatchSkillLayer(ctx context.Context, skill string, layer ConfigLayer, values map[string]any, homeDir string) (map[string]any, error)
	ResetSkillLayer(ctx context.Context, skill string, layer ConfigLayer, keys []string, homeDir string) (map[string]any, error)
	LayerFiles(homeDir string) LayerFiles
}

// AuditSettingsStore reads and writes what is recorded and what counts as trouble, across layers.
type AuditSettingsStore interface {
	LoadLayer(ctx context.Context, layer ConfigLayer, homeDir string) (AuditSettingsPatch, error)
	PatchLayer(ctx context.Context, layer ConfigLayer, patch AuditSettingsPatch, homeDir string) (AuditSettingsPatch, error)
	ResetLayer(ctx context.Context, layer ConfigLayer, homeDir string) (AuditSettingsPatch, error)
	LayerFiles(homeDir string) LayerFiles
}

// VossStore keeps what a voss says of itself: where it runs, and which babas were open.
type VossStore interface {
	SetRunning(info VossInfo) error
	ClearRunning() error
	OpenBabas() ([]OpenBabaRecord, error)
	SetOpenBabas(babas []OpenBabaRecord) error
}

// SkillRegistry knows the firmware a home can use: what was given to it, and what lies in its skill folders and in the
// folders for every home. Of two with one name, a given one comes first, and the one given last before the others.
type SkillRegistry interface {
	// Discover lists the firmware, also files that cannot be described, which say why in Broken.
	Discover(ctx context.Context, homeDir string) ([]DiscoveredSkill, error)
	// Read describes the firmware at a path, or returns nil when no file is there.
	Read(ctx context.Context, homeDir, file string) (*DiscoveredSkill, error)
	Find(ctx context.Context, homeDir string, skillName string) (*DiscoveredSkill, error)
	// All returns every firmware file, also the ones that Discover leaves out because another one has their name.
	All(ctx context.Context, homeDir string) ([]DiscoveredSkill, error)
	// Avatars returns the images of a home's blueprints by skill name, "" where the author drew none.
	Avatars(ctx context.Context, homeDir string) (map[string]string, error)
	// Refresh forgets what was read before, so that the next look sees code that was just built.
	Refresh()
}

// GivenStore remembers the firmware files a home was given, as absolute paths.
type GivenStore interface {
	// Paths returns the paths given to a home, the last one first.
	Paths(homeDir string) ([]string, error)
	Give(homeDir, file string) error
}

// SkillWatcher tells when the files of a skill change. key names the skill to whoever is told.
type SkillWatcher interface {
	WatchSkill(key, skillDir, distDir string) error
	Close() error
}

// WatchSkills starts a SkillWatcher that reports built code and promptware apart.
type WatchSkills func(onCode, onPromptware func(key string)) (SkillWatcher, error)

// HomeStore persists the registry of known homes.
type HomeStore interface {
	List(ctx context.Context) ([]HomeRecord, error)
	GetBySlug(ctx context.Context, slug string) (*HomeRecord, error)
	GetByPath(ctx context.Context, homeDir string) (*HomeRecord, error)
	Touch(ctx context.Context, homeDir string, name string) (HomeRecord, error)
	Remove(ctx context.Context, slug string) (bool, error)
}

// ServiceSpec is the voss to run as a service: its program and arguments, its data folder, and its port.
type ServiceSpec struct {
	Executable string
	Args       []string
	DataDir    string
	Port       int
	// BeforeStart, when set, runs right before the service starts, to stop the voss that runs now.
	BeforeStart func() error
}

// ServiceChange is what installing or removing the service leaves behind.
type ServiceChange struct {
	UnitFile string
	Service  ServiceStatus
}

// ServiceManager manages the voss as a service of the OS (systemd / launchd).
type ServiceManager interface {
	Inspect(ctx context.Context) (ServiceStatus, error)
	Install(ctx context.Context) (ServiceChange, error)
	Remove(ctx context.Context) (ServiceChange, error)
	Restart(ctx context.Context) error
}

// NewServiceManager gives the manager of one service.
type NewServiceManager func(spec ServiceSpec) ServiceManager

// Files is what is asked of the file system itself. What the voss keeps there goes through its stores.
type Files interface {
	// Abs makes a path absolute and clean.
	Abs(path string) string
	// ExpandUser is Abs for a path a person typed, where "~" is their home folder.
	ExpandUser(typed string) string
	UserHome() string
	IsDir(path string) bool
	// ReadInside reads a file below dir. It fails with ErrOutside when the path or a link leads out of dir, and with
	// fs.ErrNotExist when no plain file lies there.
	ReadInside(dir, path string) ([]byte, error)
}

// Checkout is what git knows of a folder. RepoRoot is the main checkout, also for a linked worktree.
type Checkout struct {
	IsGit      bool
	IsWorktree bool
	Branch     string
	RepoRoot   string
}

// InspectCheckout reads the checkout at dir. A folder that is none gives a zero Checkout.
type InspectCheckout func(dir string) Checkout

// FirmwareHistory finds older versions of a firmware file in the git repository around it. Without git, a repository, or
// a commit that holds the version, there is none to find, and that is no error.
type FirmwareHistory interface {
	// Holds says whether a commit holds the version at the file's place.
	Holds(ctx context.Context, file, version string) bool
	// Take writes the firmware and the files beside it, as a commit with that version holds them, into a folder of its own.
	// It returns the path of the firmware there, or "" when there is none. remove deletes the folder, and is never nil.
	Take(ctx context.Context, file, version string) (taken string, remove func())
}

// FolderPicker helps a person choose the folder of a home.
type FolderPicker interface {
	// Discover finds folders that look like homes, in the usual places and in roots.
	Discover(roots []string) ApiFsDiscoverResponse
	Browse(path string) ApiFsBrowseResponse
	// Pick opens the system's own dialog.
	Pick(ctx context.Context, startDir string) ApiFsPickResponse
}

// Machine is the computer the voss runs on.
type Machine interface {
	// Name is what the person calls the computer, or "".
	Name() string
	ProcessAlive(pid int) bool
	// Memory and CPUTime are what this process uses.
	Memory() int64
	CPUTime() time.Duration
	Executable() (string, error)
	// Relaunch starts this program again, on its own.
	Relaunch(args, env []string) error
}
