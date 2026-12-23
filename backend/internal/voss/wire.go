// Puts a voss together: its options, and the adapter for every port it was not given. No other file knows an adapter.
package voss

import (
	"cmp"
	"io"
	"os"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/adapters/fspicker"
	"github.com/alanremarc/babavoss/backend/internal/adapters/git"
	"github.com/alanremarc/babavoss/backend/internal/adapters/hostcalls"
	"github.com/alanremarc/babavoss/backend/internal/adapters/machine"
	"github.com/alanremarc/babavoss/backend/internal/adapters/service"
	"github.com/alanremarc/babavoss/backend/internal/adapters/skills"
	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/adapters/vm"
	"github.com/alanremarc/babavoss/backend/internal/adapters/watcher"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
	"github.com/alanremarc/babavoss/backend/internal/salience"
)

// Options configures a voss. What is left out comes from the environment and the machine.
type Options struct {
	DataDir        string
	Port           *int
	DefaultHomeDir string
	RunMode        contracts.VossRunMode
	WatchSkills    *bool
	RestAfter      time.Duration // how long a baba stays awake unseen and unused; 15 minutes when zero
	ScreenGrace    time.Duration // how long a baba counts as shown after its last screen left; 1.5 seconds when zero
	LogWriter      io.Writer
	OnRestart      func()

	VMRunner          contracts.VMRunner
	NewServiceManager contracts.NewServiceManager
}

// promptware is the port to what agents read of skills. It lies here because salience is above the contracts.
type promptware interface {
	List(homeDir string, scope contracts.SkillScope) salience.SkillsView
	// Detail returns nil when the scope has no such skill.
	Detail(homeDir, slug string, scope contracts.SkillScope) *salience.SkillDetailView
}

// New puts a voss together without listening yet.
func New(opts Options) *Voss {
	paths := stores.ResolveDataDir(opts.DataDir)
	disk, here := files.Disk{}, machine.Machine{}

	v := &Voss{
		dataDir:       paths.Root,
		requestedPort: stores.ResolveVossPort(opts.Port),
		mode:          cmp.Or(opts.RunMode, service.DetectRunMode(nil)),
		token:         randomHex(32),
		bootID:        randomHex(6),

		files:         disk,
		machine:       here,
		inspectGit:    git.Inspect,
		history:       git.History{},
		folders:       fspicker.Picker{},
		vms:           opts.VMRunner,
		homes:         stores.NewFileHomeStore(paths),
		settings:      stores.NewFileSettingsStore(paths),
		auditSettings: stores.NewFileAuditSettingsStore(paths),
		audit:         stores.NewFileAuditLog(paths),
		journal:       stores.NewFileJournalStore(paths),
		self:          stores.NewFileVossStore(paths),
		promptware:    skills.NewPromptware(paths.GlobalSkillDirs...),
		newService:    opts.NewServiceManager,
		restart:       opts.OnRestart,
		exit:          os.Exit,
		logWriter:     opts.LogWriter,

		babas:         core.NewBabaRegistry(nowISO),
		cursors:       core.NewRouteCursorStore(),
		friction:      core.NewFrictionStreaks(),
		live:          make(map[string]*liveBaba),
		settingsPages: make(map[*screen]bool),
		cpu:           cpuMeter{used: here.CPUTime(), at: time.Now()},
		closing:       make(chan struct{}),
		done:          make(chan struct{}),
		serveErr:      make(chan error, 1),

		askTimeout:  10 * time.Second,
		pageWait:    30 * time.Second,
		restAfter:   cmp.Or(opts.RestAfter, 15*time.Minute),
		screenGrace: cmp.Or(opts.ScreenGrace, 1500*time.Millisecond),
	}

	// Without a home of its own, the voss takes the folder it was started in.
	v.defaultHomeDir = disk.Abs(strings.TrimSpace(opts.DefaultHomeDir))
	v.saves = stores.NewFileBabaStore(v.knownHomes)
	v.open.restore(v.self)
	v.hostCalls = hostcalls.NewRunner(v.appendAudit, v.gateCall)

	v.given = stores.NewFileGivenStore(paths)
	v.skills = skills.NewRegistry(v.describe, v.given, func(file, problem string) {
		v.logf("%s cannot be used: %s", file, problem)
	}, paths.GlobalSkillDirs...)

	if opts.WatchSkills == nil || *opts.WatchSkills {
		v.watchSkills = func(onCode, onPromptware func(key string)) (contracts.SkillWatcher, error) {
			return watcher.NewSkillWatcher(onCode, onPromptware)
		}
	}
	if v.vms == nil {
		v.vms = vm.NewQuickJS()
	}
	if v.newService == nil {
		v.newService = func(spec contracts.ServiceSpec) contracts.ServiceManager {
			return service.NewManager(service.Options{ServiceSpec: spec})
		}
	}
	if v.restart == nil {
		v.restart = v.runAgain
	}
	if v.logWriter == nil {
		v.logWriter = os.Stderr
	}
	return v
}
