// Unit tests for OS user-service unit generation, run mode detection, and OsHostServiceManager.
package service

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func TestBuildServiceUnitAndDetectRunMode(t *testing.T) {
	linux := BuildServiceUnit(Options{
		Platform:    "linux",
		Home:        "/home/alice",
		Executable:  "/usr/bin/bun",
		Args:        []string{"/opt/baba/run.ts"},
		SurfaceHome: "/home/alice/.surface",
		Port:        7777,
		ProjectDir:  "/home/alice/Work/proj",
		Env:         map[string]string{"PATH": "/usr/bin"},
	})
	if linux == nil {
		t.Fatal("expected non-nil Linux unit spec")
	}
	if linux.Manager != ManagerSystemd {
		t.Fatalf("expected systemd manager, got %q", linux.Manager)
	}
	if linux.File != "/home/alice/.config/systemd/user/babastudio.service" {
		t.Fatalf("unexpected Linux unit path: %q", linux.File)
	}
	if !strings.Contains(linux.Text, "SURFACE_SERVICE=1") {
		t.Fatal("expected SURFACE_SERVICE=1 in systemd unit")
	}
	if !strings.Contains(linux.Text, "Restart=on-failure") {
		t.Fatal("expected Restart=on-failure in systemd unit")
	}
	if !strings.Contains(linux.Text, "\nKillMode=process\n") {
		t.Fatal("expected the systemd unit to stop only the daemon, not what its tasks started")
	}
	if !strings.Contains(linux.Text, "/opt/baba/run.ts") {
		t.Fatal("expected entry path in systemd unit")
	}
	if strings.Contains(linux.Text, "--project") {
		t.Fatal("systemd unit must not contain --project")
	}

	// Custom XDG_CONFIG_HOME on Linux + special characters escaping in systemd.
	linuxXDG := BuildServiceUnit(Options{
		Platform:    "linux",
		Home:        "/home/alice",
		Executable:  `/opt/my "bin"/baba$1%x`,
		SurfaceHome: "/home/alice/.surface",
		Port:        7777,
		Env: map[string]string{
			"XDG_CONFIG_HOME": "/home/alice/.xdg",
			"PATH":            "/usr/bin",
		},
	})
	if linuxXDG == nil || linuxXDG.File != "/home/alice/.xdg/systemd/user/babastudio.service" {
		t.Fatalf("expected XDG_CONFIG_HOME unit path, got %#v", linuxXDG)
	}
	if !strings.Contains(linuxXDG.Text, `"/opt/my \"bin\"/baba$$1%%x"`) {
		t.Fatalf("expected escaped systemd ExecStart word, got:\n%s", linuxXDG.Text)
	}

	darwin := BuildServiceUnit(Options{
		Platform:    "darwin",
		Home:        "/Users/alice",
		UID:         501,
		Executable:  "/opt/homebrew/bin/bun",
		Args:        []string{"/opt/baba/run.ts"},
		SurfaceHome: "/Users/alice/.surface",
		Port:        7777,
		Env:         map[string]string{"PATH": "/usr/bin"},
	})
	if darwin == nil {
		t.Fatal("expected non-nil macOS unit spec")
	}
	if darwin.Manager != ManagerLaunchd {
		t.Fatalf("expected launchd manager, got %q", darwin.Manager)
	}
	if darwin.File != "/Users/alice/Library/LaunchAgents/org.babavoss.babastudio.plist" {
		t.Fatalf("unexpected macOS plist path: %q", darwin.File)
	}
	if !strings.Contains(darwin.Text, "<key>AbandonProcessGroup</key><true/>") {
		t.Fatal("expected the launchd job to leave what its tasks started running")
	}
	if !strings.Contains(darwin.Text, "<key>RunAtLoad</key><true/>") {
		t.Fatal("expected RunAtLoad in launchd plist")
	}
	if !strings.Contains(darwin.Text, "<key>SURFACE_SERVICE</key><string>1</string>") {
		t.Fatal("expected SURFACE_SERVICE env var in launchd plist")
	}
	if !slices.Equal(darwin.Start[0], []string{"launchctl", "bootstrap", "gui/501", darwin.File}) {
		t.Fatalf("unexpected launchctl bootstrap command: %v", darwin.Start)
	}

	// XML escaping in plist.
	darwinXML := BuildServiceUnit(Options{
		Platform:    "darwin",
		Home:        "/Users/alice",
		UID:         501,
		Executable:  "/opt/a&b/<bin>",
		SurfaceHome: "/Users/alice/.surface",
		Port:        7777,
		Env:         map[string]string{},
	})
	if !strings.Contains(darwinXML.Text, "<string>/opt/a&#38;b/&#60;bin&#62;</string>") {
		t.Fatalf("expected XML escaping in plist, got:\n%s", darwinXML.Text)
	}

	win := BuildServiceUnit(Options{
		Platform:    "windows",
		Home:        `C:\Users\alice`,
		Executable:  "babavoss.exe",
		SurfaceHome: `C:\Users\alice\.surface`,
		Port:        7777,
	})
	if win != nil {
		t.Fatalf("expected nil spec on windows, got %#v", win)
	}

	if got := DetectRunMode(map[string]string{}); got != RunModeEphemeral {
		t.Fatalf("expected ephemeral mode, got %q", got)
	}
	if got := DetectRunMode(map[string]string{"SURFACE_SERVICE": "1"}); got != RunModeService {
		t.Fatalf("expected service mode from SURFACE_SERVICE=1, got %q", got)
	}
	if got := DetectRunMode(map[string]string{"BABAVOSS_HOST_MODE": "service"}); got != RunModeService {
		t.Fatalf("expected service mode from BABAVOSS_HOST_MODE=service, got %q", got)
	}
	if got := DetectRunMode(map[string]string{"BABAVOSS_HOST_MODE": "ephemeral", "SURFACE_SERVICE": "1"}); got != RunModeEphemeral {
		t.Fatalf("expected explicit BABAVOSS_HOST_MODE=ephemeral to win, got %q", got)
	}
	if !IsRunningAsService(map[string]string{"BABAVOSS_HOST_MODE": "service"}) {
		t.Fatal("expected IsRunningAsService true")
	}
	if IsRunningAsService(map[string]string{}) {
		t.Fatal("expected IsRunningAsService false")
	}
}

func TestOsHostServiceManagerLifecycleLinux(t *testing.T) {
	fakeHome := t.TempDir()
	surfaceHome := filepath.Join(fakeHome, ".surface")
	var calls [][]string
	active := false
	beforeStartCalled := false

	manager := NewManager(Options{
		Platform:    "linux",
		Home:        fakeHome,
		Executable:  "/usr/bin/bun",
		Args:        []string{"/opt/baba/run.ts"},
		SurfaceHome: surfaceHome,
		Port:        7777,
		Env:         map[string]string{"PATH": "/usr/bin"},
		BeforeStart: func() error {
			beforeStartCalled = true
			if len(calls) == 0 || !slices.Contains(calls[len(calls)-1], "daemon-reload") {
				t.Errorf("expected the new unit to be loaded before the daemon stops, got %v", calls)
			}
			return nil
		},
		Run: func(argv []string) CommandResult {
			calls = append(calls, slices.Clone(argv))
			if slices.Contains(argv, "is-active") {
				if active {
					return CommandResult{Status: 0, Stdout: "active\n"}
				}
				return CommandResult{Status: 3, Stdout: "inactive\n"}
			}
			if slices.Contains(argv, "restart") {
				active = true
			}
			if slices.Contains(argv, "disable") {
				active = false
			}
			return CommandResult{Status: 0}
		},
	})

	before := manager.Inspect()
	if !before.Supported || before.Installed || before.Active {
		t.Fatalf("unexpected initial status: %+v", before)
	}
	if before.InstallCommand != "baba service install" || before.RemoveCommand != "baba service remove" {
		t.Fatalf("unexpected install/remove commands: %+v", before)
	}

	installed, err := manager.Install()
	if err != nil {
		t.Fatalf("Install failed: %v", err)
	}
	if !beforeStartCalled {
		t.Fatal("expected BeforeStart hook to be called")
	}
	if !installed.OK || installed.Action != "install" {
		t.Fatalf("unexpected ActionResult: %+v", installed)
	}
	unitBytes, err := os.ReadFile(installed.UnitFile)
	if err != nil {
		t.Fatalf("expected unit file to exist: %v", err)
	}
	if !strings.Contains(string(unitBytes), "SURFACE_PORT=7777") {
		t.Fatalf("expected SURFACE_PORT=7777 in unit file")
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

	// Verify exact JSON field names for ActionResult & Status.
	rawJSON, err := json.Marshal(installed)
	if err != nil {
		t.Fatalf("marshal ActionResult: %v", err)
	}
	var obj map[string]any
	if err := json.Unmarshal(rawJSON, &obj); err != nil {
		t.Fatalf("unmarshal ActionResult: %v", err)
	}
	for _, key := range []string{"ok", "action", "unitFile", "service"} {
		if _, ok := obj[key]; !ok {
			t.Errorf("missing JSON key %q in ActionResult: %s", key, string(rawJSON))
		}
	}
	svcObj := obj["service"].(map[string]any)
	for _, key := range []string{"supported", "platform", "manager", "installed", "active", "unitFile", "installCommand", "removeCommand"} {
		if _, ok := svcObj[key]; !ok {
			t.Errorf("missing JSON key %q in Status: %s", key, string(rawJSON))
		}
	}

	if err := manager.Restart(); err != nil {
		t.Fatalf("Restart failed: %v", err)
	}

	removed, err := manager.Remove()
	if err != nil {
		t.Fatalf("Remove failed: %v", err)
	}
	if !removed.OK || removed.Action != "remove" {
		t.Fatalf("unexpected remove ActionResult: %+v", removed)
	}
	if _, err := os.Stat(installed.UnitFile); !os.IsNotExist(err) {
		t.Fatalf("expected unit file removed, err=%v", err)
	}
	if removed.Service.Installed || removed.Service.Active {
		t.Fatalf("expected not installed and inactive after Remove, got %+v", removed.Service)
	}
}

func TestOsHostServiceManagerDarwinAndErrors(t *testing.T) {
	fakeHome := t.TempDir()
	surfaceHome := filepath.Join(fakeHome, ".surface")
	var calls [][]string
	active := false

	macMgr := NewManager(Options{
		Platform:    "darwin",
		Home:        fakeHome,
		UID:         501,
		Executable:  "/usr/local/bin/babavoss",
		SurfaceHome: surfaceHome,
		Port:        7777,
		Env:         map[string]string{"PATH": "/usr/bin"},
		Run: func(argv []string) CommandResult {
			calls = append(calls, slices.Clone(argv))
			if len(argv) >= 2 {
				switch argv[1] {
				case "bootstrap":
					active = true
				case "bootout":
					active = false
				case "print":
					if active {
						return CommandResult{Status: 0}
					}
					return CommandResult{Status: 113}
				}
			}
			return CommandResult{Status: 0}
		},
	})

	installed, err := macMgr.Install()
	if err != nil {
		t.Fatalf("macOS Install failed: %v", err)
	}
	if !installed.Service.Installed || !installed.Service.Active || installed.Service.Manager != ManagerLaunchd {
		t.Fatalf("unexpected macOS status: %+v", installed.Service)
	}
	// On macOS, bootout is called before bootstrap during install.
	if len(calls) < 2 || calls[0][1] != "bootout" || calls[1][1] != "bootstrap" {
		t.Fatalf("expected bootout then bootstrap on darwin install, got %v", calls)
	}

	// Ephemeral port rejected.
	ephemeralMgr := NewManager(Options{
		Platform:    "linux",
		Home:        fakeHome,
		Executable:  "/usr/local/bin/babavoss",
		SurfaceHome: surfaceHome,
		Port:        0,
		Env:         map[string]string{},
	})
	if _, err := ephemeralMgr.Install(); err == nil || !strings.Contains(err.Error(), "ephemeral port") {
		t.Fatalf("expected ephemeral port error, got %v", err)
	}

	// Unsupported platform.
	winMgr := NewManager(Options{
		Platform:    "windows",
		Home:        fakeHome,
		Executable:  "babavoss.exe",
		SurfaceHome: surfaceHome,
		Port:        7777,
		Env:         map[string]string{},
	})
	st := winMgr.Inspect()
	if st.Supported || st.Platform != "unsupported" || st.Manager != ManagerNone {
		t.Fatalf("unexpected unsupported status: %+v", st)
	}
	if _, err := winMgr.Install(); err == nil {
		t.Fatal("expected error installing on unsupported platform")
	}
	if _, err := winMgr.Remove(); err == nil {
		t.Fatal("expected error removing on unsupported platform")
	}
	if err := winMgr.Restart(); err == nil {
		t.Fatal("expected error restarting on unsupported platform")
	}

	// Failing start command surfaces stderr.
	failMgr := NewManager(Options{
		Platform:    "linux",
		Home:        fakeHome,
		Executable:  "/usr/local/bin/babavoss",
		SurfaceHome: surfaceHome,
		Port:        7777,
		Env:         map[string]string{},
		Run: func(argv []string) CommandResult {
			return CommandResult{Status: 1, Stderr: "Failed to connect to bus\n"}
		},
	})
	if _, err := failMgr.Install(); err == nil || !strings.Contains(err.Error(), "Failed to connect to bus") {
		t.Fatalf("expected command stderr error, got %v", err)
	}
}

func TestBuildServiceUnitExplicitHomeIgnoresHostXDGConfigHome(t *testing.T) {
	badDir := filepath.Join(t.TempDir(), "should-not-use")
	fakeHome := t.TempDir()
	t.Setenv("XDG_CONFIG_HOME", badDir)

	spec := BuildServiceUnit(Options{
		Platform:    "linux",
		Home:        fakeHome,
		Executable:  "/usr/local/bin/babavoss",
		SurfaceHome: filepath.Join(fakeHome, ".surface"),
		Port:        7777,
	})
	if spec == nil {
		t.Fatal("expected non-nil Linux unit spec")
	}
	expected := filepath.Join(fakeHome, ".config", "systemd", "user", ServiceUnitName)
	if spec.File != expected {
		t.Fatalf("expected unit file %q, got %q (leaked host XDG_CONFIG_HOME %q)", expected, spec.File, badDir)
	}
	if strings.HasPrefix(spec.File, badDir) {
		t.Fatalf("unit file unexpectedly used host XDG_CONFIG_HOME: %q", spec.File)
	}
}
