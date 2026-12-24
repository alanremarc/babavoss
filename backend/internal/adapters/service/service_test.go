// Unit tests for OS user-service unit generation, run mode detection, and Manager.
package service

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestBuildUnitAndDetectRunMode(t *testing.T) {
	linux := buildUnit(Options{
		ServiceSpec: contracts.ServiceSpec{Executable: "/usr/bin/bun", Args: []string{"/opt/baba/run.ts"}, DataDir: "/home/alice/.program", Port: 7777},
		Platform:    "linux",
		UserHome:    "/home/alice",
		Env:         map[string]string{"PATH": "/usr/bin"},
	})
	if linux == nil {
		t.Fatal("expected non-nil Linux unit spec")
	}
	if linux.Manager != contracts.ServiceManagerSystemd {
		t.Fatalf("expected systemd manager, got %q", linux.Manager)
	}
	if linux.File != "/home/alice/.config/systemd/user/babavoss.service" {
		t.Fatalf("unexpected Linux unit path: %q", linux.File)
	}
	if !strings.Contains(linux.Text, "BABAVOSS_MODE=service") {
		t.Fatal("expected BABAVOSS_MODE=service in systemd unit")
	}
	if !strings.Contains(linux.Text, "Restart=on-failure") {
		t.Fatal("expected Restart=on-failure in systemd unit")
	}
	if !strings.Contains(linux.Text, "\nKillMode=process\n") {
		t.Fatal("expected the systemd unit to stop only the voss, not what its babas started")
	}
	if !strings.Contains(linux.Text, "/opt/baba/run.ts") {
		t.Fatal("expected entry path in systemd unit")
	}
	if strings.Contains(linux.Text, "--folder") {
		t.Fatal("systemd unit must not contain --folder")
	}

	// Custom XDG_CONFIG_HOME on Linux + special characters escaping in systemd.
	linuxXDG := buildUnit(Options{
		ServiceSpec: contracts.ServiceSpec{Executable: `/opt/my "bin"/baba$1%x`, DataDir: "/home/alice/.program", Port: 7777},
		Platform:    "linux",
		UserHome:    "/home/alice",
		Env: map[string]string{
			"XDG_CONFIG_HOME": "/home/alice/.xdg",
			"PATH":            "/usr/bin",
		},
	})
	if linuxXDG == nil || linuxXDG.File != "/home/alice/.xdg/systemd/user/babavoss.service" {
		t.Fatalf("expected XDG_CONFIG_HOME unit path, got %#v", linuxXDG)
	}
	if !strings.Contains(linuxXDG.Text, `"/opt/my \"bin\"/baba$$1%%x"`) {
		t.Fatalf("expected escaped systemd ExecStart word, got:\n%s", linuxXDG.Text)
	}

	darwin := buildUnit(Options{
		ServiceSpec: contracts.ServiceSpec{Executable: "/opt/homebrew/bin/bun", Args: []string{"/opt/baba/run.ts"}, DataDir: "/Users/alice/.program", Port: 7777},
		Platform:    "darwin",
		UserHome:    "/Users/alice",
		UID:         501,
		Env:         map[string]string{"PATH": "/usr/bin"},
	})
	if darwin == nil {
		t.Fatal("expected non-nil macOS unit spec")
	}
	if darwin.Manager != contracts.ServiceManagerLaunchd {
		t.Fatalf("expected launchd manager, got %q", darwin.Manager)
	}
	if darwin.File != "/Users/alice/Library/LaunchAgents/org.babavoss.voss.plist" {
		t.Fatalf("unexpected macOS plist path: %q", darwin.File)
	}
	if !strings.Contains(darwin.Text, "<key>AbandonProcessGroup</key><true/>") {
		t.Fatal("expected the launchd job to leave what its babas started running")
	}
	if !strings.Contains(darwin.Text, "<key>RunAtLoad</key><true/>") {
		t.Fatal("expected RunAtLoad in launchd plist")
	}
	if !strings.Contains(darwin.Text, "<key>BABAVOSS_MODE</key><string>service</string>") {
		t.Fatal("expected BABAVOSS_MODE env var in launchd plist")
	}
	if !slices.Equal(darwin.Start[0], []string{"launchctl", "bootstrap", "gui/501", darwin.File}) {
		t.Fatalf("unexpected launchctl bootstrap command: %v", darwin.Start)
	}

	// XML escaping in plist.
	darwinXML := buildUnit(Options{
		ServiceSpec: contracts.ServiceSpec{Executable: "/opt/a&b/<bin>", DataDir: "/Users/alice/.program", Port: 7777},
		Platform:    "darwin",
		UserHome:    "/Users/alice",
		UID:         501,
		Env:         map[string]string{},
	})
	if !strings.Contains(darwinXML.Text, "<string>/opt/a&#38;b/&#60;bin&#62;</string>") {
		t.Fatalf("expected XML escaping in plist, got:\n%s", darwinXML.Text)
	}

	win := buildUnit(Options{
		ServiceSpec: contracts.ServiceSpec{Executable: "babavoss.exe", DataDir: `C:\Users\alice\.program`, Port: 7777},
		Platform:    "windows",
		UserHome:    `C:\Users\alice`,
	})
	if win != nil {
		t.Fatalf("expected nil spec on windows, got %#v", win)
	}

	if got := DetectRunMode(map[string]string{}); got != contracts.VossRunModeTemporary {
		t.Fatalf("expected temporary mode, got %q", got)
	}
	if got := DetectRunMode(map[string]string{"BABAVOSS_MODE": "service"}); got != contracts.VossRunModeService {
		t.Fatalf("expected service mode from BABAVOSS_MODE=service, got %q", got)
	}
}

func TestManagerLifecycleLinux(t *testing.T) {
	fakeHome := t.TempDir()
	dataDir := filepath.Join(fakeHome, ".program")
	var calls [][]string
	active := false
	beforeStartCalled := false

	manager := NewManager(Options{
		ServiceSpec: contracts.ServiceSpec{
			Executable: "/usr/bin/bun",
			Args:       []string{"/opt/baba/run.ts"},
			DataDir:    dataDir,
			Port:       7777,
			BeforeStart: func() error {
				beforeStartCalled = true
				if len(calls) == 0 || !slices.Contains(calls[len(calls)-1], "daemon-reload") {
					t.Errorf("expected the new unit to be loaded before the voss stops, got %v", calls)
				}
				return nil
			},
		},
		Platform: "linux",
		UserHome: fakeHome,
		Env:      map[string]string{"PATH": "/usr/bin"},
		Run: func(argv []string) contracts.ExecResult {
			calls = append(calls, slices.Clone(argv))
			if slices.Contains(argv, "is-active") {
				if active {
					return contracts.ExecResult{ExitCode: 0, Stdout: "active\n"}
				}
				return contracts.ExecResult{ExitCode: 3, Stdout: "inactive\n"}
			}
			if slices.Contains(argv, "restart") {
				active = true
			}
			if slices.Contains(argv, "disable") {
				active = false
			}
			return contracts.ExecResult{ExitCode: 0}
		},
	})

	before, _ := manager.Inspect(t.Context())
	if !before.Supported || before.Installed || before.Active {
		t.Fatalf("unexpected initial status: %+v", before)
	}
	if before.InstallCommand != "baba service install" || before.RemoveCommand != "baba service remove" {
		t.Fatalf("unexpected install/remove commands: %+v", before)
	}

	installed, err := manager.Install(t.Context())
	if err != nil {
		t.Fatalf("Install failed: %v", err)
	}
	if !beforeStartCalled {
		t.Fatal("expected BeforeStart hook to be called")
	}
	unitBytes, err := os.ReadFile(installed.UnitFile)
	if err != nil {
		t.Fatalf("expected unit file to exist: %v", err)
	}
	if !strings.Contains(string(unitBytes), "BABAVOSS_PORT=7777") {
		t.Fatalf("expected BABAVOSS_PORT=7777 in unit file")
	}
	if !installed.Service.Installed || !installed.Service.Active {
		t.Fatalf("expected installed & active after Install, got %+v", installed.Service)
	}

	sawEnable := false
	for _, c := range calls {
		if slices.Contains(c, "enable") {
			sawEnable = true
		}
	}
	if !sawEnable {
		t.Fatalf("expected systemctl enable call, got %v", calls)
	}

	// Verify exact JSON field names for the answer about the service.
	rawJSON, err := json.Marshal(contracts.ApiServiceActionResponse{OK: true, Action: "install", UnitFile: installed.UnitFile, Service: installed.Service})
	if err != nil {
		t.Fatalf("marshal ApiServiceActionResponse: %v", err)
	}
	var obj map[string]any
	if err := json.Unmarshal(rawJSON, &obj); err != nil {
		t.Fatalf("unmarshal ApiServiceActionResponse: %v", err)
	}
	for _, key := range []string{"ok", "action", "unitFile", "service"} {
		if _, ok := obj[key]; !ok {
			t.Errorf("missing JSON key %q in ApiServiceActionResponse: %s", key, string(rawJSON))
		}
	}
	svcObj := obj["service"].(map[string]any)
	for _, key := range []string{"supported", "platform", "manager", "installed", "active", "unitFile", "installCommand", "removeCommand"} {
		if _, ok := svcObj[key]; !ok {
			t.Errorf("missing JSON key %q in Status: %s", key, string(rawJSON))
		}
	}

	if err := manager.Restart(t.Context()); err != nil {
		t.Fatalf("Restart failed: %v", err)
	}

	removed, err := manager.Remove(t.Context())
	if err != nil {
		t.Fatalf("Remove failed: %v", err)
	}
	if _, err := os.Stat(installed.UnitFile); !os.IsNotExist(err) {
		t.Fatalf("expected unit file removed, err=%v", err)
	}
	if removed.Service.Installed || removed.Service.Active {
		t.Fatalf("expected not installed and inactive after Remove, got %+v", removed.Service)
	}
}

func TestManagerDarwinAndErrors(t *testing.T) {
	fakeHome := t.TempDir()
	dataDir := filepath.Join(fakeHome, ".program")
	var calls [][]string
	active := false

	macMgr := NewManager(Options{
		ServiceSpec: contracts.ServiceSpec{Executable: "/usr/local/bin/babavoss", DataDir: dataDir, Port: 7777},
		Platform:    "darwin",
		UserHome:    fakeHome,
		UID:         501,
		Env:         map[string]string{"PATH": "/usr/bin"},
		Run: func(argv []string) contracts.ExecResult {
			calls = append(calls, slices.Clone(argv))
			if len(argv) >= 2 {
				switch argv[1] {
				case "bootstrap":
					active = true
				case "bootout":
					active = false
				case "print":
					if active {
						return contracts.ExecResult{ExitCode: 0}
					}
					return contracts.ExecResult{ExitCode: 113}
				}
			}
			return contracts.ExecResult{ExitCode: 0}
		},
	})

	installed, err := macMgr.Install(t.Context())
	if err != nil {
		t.Fatalf("macOS Install failed: %v", err)
	}
	if !installed.Service.Installed || !installed.Service.Active || installed.Service.Manager != contracts.ServiceManagerLaunchd {
		t.Fatalf("unexpected macOS status: %+v", installed.Service)
	}
	// On macOS, bootout is called before bootstrap during install.
	if len(calls) < 2 || calls[0][1] != "bootout" || calls[1][1] != "bootstrap" {
		t.Fatalf("expected bootout then bootstrap on darwin install, got %v", calls)
	}

	// A port that changes at every start is refused.
	changingPortMgr := NewManager(Options{
		ServiceSpec: contracts.ServiceSpec{Executable: "/usr/local/bin/babavoss", DataDir: dataDir, Port: 0},
		Platform:    "linux",
		UserHome:    fakeHome,
		Env:         map[string]string{},
	})
	if _, err := changingPortMgr.Install(t.Context()); err == nil || !strings.Contains(err.Error(), "a port that changes") {
		t.Fatalf("expected a port error, got %v", err)
	}

	// Unsupported platform.
	winMgr := NewManager(Options{
		ServiceSpec: contracts.ServiceSpec{Executable: "babavoss.exe", DataDir: dataDir, Port: 7777},
		Platform:    "windows",
		UserHome:    fakeHome,
		Env:         map[string]string{},
	})
	st, _ := winMgr.Inspect(t.Context())
	if st.Supported || st.Platform != "unsupported" || st.Manager != contracts.ServiceManagerNone {
		t.Fatalf("unexpected unsupported status: %+v", st)
	}
	if _, err := winMgr.Install(t.Context()); err == nil {
		t.Fatal("expected error installing on unsupported platform")
	}
	if _, err := winMgr.Remove(t.Context()); err == nil {
		t.Fatal("expected error removing on unsupported platform")
	}
	if err := winMgr.Restart(t.Context()); err == nil {
		t.Fatal("expected error restarting on unsupported platform")
	}

	// Failing start command programs stderr.
	failMgr := NewManager(Options{
		ServiceSpec: contracts.ServiceSpec{Executable: "/usr/local/bin/babavoss", DataDir: dataDir, Port: 7777},
		Platform:    "linux",
		UserHome:    fakeHome,
		Env:         map[string]string{},
		Run: func(argv []string) contracts.ExecResult {
			return contracts.ExecResult{ExitCode: 1, Stderr: "Failed to connect to bus\n"}
		},
	})
	if _, err := failMgr.Install(t.Context()); err == nil || !strings.Contains(err.Error(), "Failed to connect to bus") {
		t.Fatalf("expected command stderr error, got %v", err)
	}
}

func TestBuildUnitExplicitHomeIgnoresEnvXDGConfigHome(t *testing.T) {
	badDir := filepath.Join(t.TempDir(), "should-not-use")
	fakeHome := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", badDir)

	spec := buildUnit(Options{
		ServiceSpec: contracts.ServiceSpec{Executable: "/usr/local/bin/babavoss", DataDir: filepath.Join(fakeHome, ".program"), Port: 7777},
		Platform:    "linux",
		UserHome:    fakeHome,
	})
	if spec == nil {
		t.Fatal("expected non-nil Linux unit spec")
	}
	expected := filepath.Join(fakeHome, ".config", "systemd", "user", unitName)
	if spec.File != expected {
		t.Fatalf("expected unit file %q, got %q (leaked real XDG_CONFIG_HOME %q)", expected, spec.File, badDir)
	}
	if strings.HasPrefix(spec.File, badDir) {
		t.Fatalf("unit file unexpectedly used the real XDG_CONFIG_HOME: %q", spec.File)
	}
}
