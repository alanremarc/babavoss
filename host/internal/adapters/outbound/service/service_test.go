// Tests of the unit files and commands for both systems. No command runs on this machine, and no home is touched.
package service

import (
	"context"
	"encoding/xml"
	"errors"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// fakeSystem notes the commands it is given. fail decides which of them fail.
type fakeSystem struct {
	ran    []string
	output string
	fail   func(command string) bool
}

func (f *fakeSystem) run(_ context.Context, name string, args ...string) (string, error) {
	command := strings.Join(append([]string{name}, args...), " ")
	f.ran = append(f.ran, command)
	if f.fail != nil && f.fail(command) {
		return "it went wrong", errors.New("exit status 1")
	}
	return f.output, nil
}

func (f *fakeSystem) take() []string {
	ran := f.ran
	f.ran = nil
	return ran
}

func newTest(t *testing.T, goos string) (ports.ServiceManager, *fakeSystem, Spec) {
	t.Helper()
	t.Setenv("PATH", "/usr/bin:/opt/a&b")
	home := t.TempDir()
	system := &fakeSystem{}
	spec := Spec{Executable: `/opt/my "bin"/b$1%x&<y>`, DataDir: filepath.Join(home, "data"), DistDir: filepath.Join(home, "skills"), Port: 4242, HomeDir: home, Runner: system.run, GOOS: goos}
	return New(spec), system, spec
}

func wantRan(t *testing.T, system *fakeSystem, want ...string) {
	t.Helper()
	if ran := system.take(); !slices.Equal(ran, want) {
		t.Fatalf("ran  %q\nwant %q", ran, want)
	}
}

func TestSystemd(t *testing.T) {
	m, system, spec := newTest(t, "linux")
	ctx := context.Background()
	file := filepath.Join(spec.HomeDir, ".config/systemd/user/babavoss.service")
	const active = "systemctl --user is-active babavoss.service"

	system.fail = func(command string) bool { return command == active }
	if status, err := m.Inspect(ctx); err != nil || status != (ports.ServiceStatus{Supported: true, UnitFile: file}) {
		t.Fatalf("status = %+v, %v", status, err)
	}
	if err := m.Restart(ctx); !errors.Is(err, domain.ErrNotFound) {
		t.Fatalf("restart without a service: %v", err)
	}
	system.take()

	system.fail = nil
	status, err := m.Install(ctx)
	if err != nil || status != (ports.ServiceStatus{Supported: true, Installed: true, Running: true, UnitFile: file}) {
		t.Fatalf("installed = %+v, %v", status, err)
	}
	wantRan(t, system, "systemctl --user daemon-reload", "systemctl --user enable babavoss.service", "systemctl --user restart babavoss.service", active)
	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range []string{
		`ExecStart="/opt/my \"bin\"/b$$1%%x&<y>" "serve"`,
		`Environment="BABAVOSS_MODE=service"`,
		`Environment="BABAVOSS_DATA=` + spec.DataDir + `"`,
		`Environment="BABAVOSS_DIST=` + spec.DistDir + `"`,
		`Environment="BABAVOSS_PORT=4242"`,
		`Environment="PATH=/usr/bin:/opt/a&b"`,
		`StandardOutput=append:` + spec.DataDir + `/run/babavoss.log`,
		`Restart=on-failure`, `KillMode=process`, `WantedBy=default.target`,
	} {
		if !slices.Contains(strings.Split(string(raw), "\n"), line) {
			t.Errorf("the unit has no line %s\n%s", line, raw)
		}
	}
	if _, err := os.Stat(filepath.Join(spec.DataDir, "run")); err != nil {
		t.Error("the log has no directory")
	}

	if err := m.Restart(ctx); err != nil {
		t.Fatal(err)
	}
	wantRan(t, system, "systemctl --user restart babavoss.service")

	system.fail = func(string) bool { return true } // the service may be stopped already
	status, err = m.Remove(ctx)
	if err != nil || status.Installed || status.Running {
		t.Fatalf("removed = %+v, %v", status, err)
	}
	wantRan(t, system, "systemctl --user disable babavoss.service", "systemctl --user daemon-reload", "systemctl --user stop babavoss.service", active)
	if _, err := os.Stat(file); err == nil {
		t.Error("the unit file is still there")
	}
	if _, err := m.Install(ctx); err == nil || !strings.Contains(err.Error(), "it went wrong") {
		t.Errorf("an install that failed: %v", err)
	}
}

func TestLaunchd(t *testing.T) {
	m, system, spec := newTest(t, "darwin")
	ctx := context.Background()
	file := filepath.Join(spec.HomeDir, "Library/LaunchAgents/org.babavoss.daemon.plist")
	gui := "gui/" + strings.TrimSpace(uid(t))
	target := gui + "/org.babavoss.daemon"

	// Nothing to boot out is no reason not to start.
	system.fail = func(command string) bool { return strings.Contains(command, "bootout") }
	system.output = "org.babavoss.daemon = {\n\tstate = running\n}"
	status, err := m.Install(ctx)
	if err != nil || status != (ports.ServiceStatus{Supported: true, Installed: true, Running: true, UnitFile: file}) {
		t.Fatalf("installed = %+v, %v", status, err)
	}
	wantRan(t, system, "launchctl bootout "+target, "launchctl bootstrap "+gui+" "+file, "launchctl print "+target)

	raw, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	var texts []string
	for decoder := xml.NewDecoder(strings.NewReader(string(raw))); ; {
		token, err := decoder.Token()
		if err == io.EOF {
			break
		}
		if err != nil {
			t.Fatalf("the plist is no XML: %v\n%s", err, raw)
		}
		if text, ok := token.(xml.CharData); ok && strings.TrimSpace(string(text)) != "" {
			texts = append(texts, string(text))
		}
	}
	want := []string{
		"Label", "org.babavoss.daemon", "ProgramArguments", spec.Executable, "serve", "EnvironmentVariables",
		"BABAVOSS_MODE", "service", "BABAVOSS_DATA", spec.DataDir, "BABAVOSS_PORT", "4242", "PATH", "/usr/bin:/opt/a&b", "BABAVOSS_DIST", spec.DistDir,
		"RunAtLoad", "AbandonProcessGroup", "KeepAlive", "SuccessfulExit",
		"StandardOutPath", spec.DataDir + "/run/babavoss.log", "StandardErrorPath", spec.DataDir + "/run/babavoss.log",
	}
	if !slices.Equal(texts, want) {
		t.Errorf("plist = %q\nwant    %q", texts, want)
	}

	if err := m.Restart(ctx); err != nil {
		t.Fatal(err)
	}
	wantRan(t, system, "launchctl kickstart -k "+target)
	system.output = "org.babavoss.daemon = {\n\tstate = not running\n}"
	if status, err := m.Inspect(ctx); err != nil || status.Running || !status.Installed {
		t.Fatalf("a service that ended = %+v, %v", status, err)
	}
	system.take()
	if _, err := m.Remove(ctx); err != nil {
		t.Fatal(err)
	}
	wantRan(t, system, "launchctl bootout "+target, "launchctl print "+target)
	if _, err := os.Stat(file); err == nil {
		t.Error("the plist is still there")
	}
}

func uid(t *testing.T) string {
	t.Helper()
	out, err := runCommand(context.Background(), "id", "-u")
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestWhatCannotBeInstalled(t *testing.T) {
	ctx := context.Background()
	other, system, spec := newTest(t, "windows")
	if status, err := other.Inspect(ctx); err != nil || status != (ports.ServiceStatus{}) {
		t.Fatalf("status = %+v, %v", status, err)
	}
	if _, err := other.Install(ctx); err == nil {
		t.Error("installed on a system without a service")
	}
	if _, err := other.Remove(ctx); err == nil {
		t.Error("removed on a system without a service")
	}
	if other.Restart(ctx) == nil {
		t.Error("restarted on a system without a service")
	}
	spec.GOOS, spec.Port = "linux", 0
	if _, err := New(spec).Install(ctx); err == nil || !strings.Contains(err.Error(), "fixed port") {
		t.Errorf("install without a port: %v", err)
	}
	if ran := system.take(); len(ran) != 0 {
		t.Errorf("ran %q", ran)
	}
}
