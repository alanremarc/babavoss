// Package service keeps the daemon running as a service of the person's login (systemd --user on Linux, launchd on macOS).
package service

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const commandTimeout = 30 * time.Second

// CommandRunner runs a command of the system and returns all it printed. A command that fails is an error.
type CommandRunner func(ctx context.Context, name string, args ...string) (output string, err error)

// Spec is the daemon to run. Only DataDir and Port are needed.
type Spec struct {
	Executable string   // default: this program
	Args       []string // default: serve
	DataDir    string
	DistDir    string // default: what the daemon takes for its DataDir
	Port       int
	HomeDir    string        // default: the home of the user
	Runner     CommandRunner // default: runs it on this machine
	GOOS       string        // default: this system
}

type manager struct {
	spec Spec
	unit *unit // nil on a system without a service to use
	err  error // why the unit could not be made up
}

var _ ports.ServiceManager = (*manager)(nil)

// New creates a manager for one daemon. It changes nothing yet.
func New(spec Spec) ports.ServiceManager {
	m := &manager{spec: spec}
	var errs []error
	if m.spec.Executable == "" {
		path, err := os.Executable()
		m.spec.Executable = path
		errs = append(errs, err)
	}
	if m.spec.HomeDir == "" {
		home, err := os.UserHomeDir()
		m.spec.HomeDir = home
		errs = append(errs, err)
	}
	dataDir, err := filepath.Abs(m.spec.DataDir)
	m.spec.DataDir = dataDir
	errs = append(errs, err)
	if len(m.spec.Args) == 0 {
		m.spec.Args = []string{"serve"}
	}
	if m.spec.Runner == nil {
		m.spec.Runner = runCommand
	}
	if m.spec.GOOS == "" {
		m.spec.GOOS = runtime.GOOS
	}
	m.unit, m.err = newUnit(m.spec), errors.Join(errs...)
	return m
}

func runCommand(ctx context.Context, name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, commandTimeout)
	defer cancel()
	output, err := exec.CommandContext(ctx, name, args...).CombinedOutput()
	return string(output), err
}

// usable fails when this system has no service to manage.
func (m *manager) usable() error {
	if m.unit == nil {
		return domain.NewError(domain.E_INVALID, "a login service needs systemd on Linux or launchd on macOS")
	}
	return m.err
}

func (m *manager) Inspect(ctx context.Context) (ports.ServiceStatus, error) {
	if m.unit == nil {
		return ports.ServiceStatus{}, nil
	}
	if m.err != nil {
		return ports.ServiceStatus{}, m.err
	}
	status := ports.ServiceStatus{Supported: true, UnitFile: m.unit.file}
	_, err := os.Stat(m.unit.file)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return status, err
	}
	status.Installed = err == nil
	output, err := m.spec.Runner(ctx, m.unit.inspect[0], m.unit.inspect[1:]...)
	status.Running = err == nil && m.unit.isRunning(output)
	return status, ctx.Err()
}

// Install writes the unit file and starts the service, or starts it anew when it was installed already.
func (m *manager) Install(ctx context.Context) (ports.ServiceStatus, error) {
	if err := m.usable(); err != nil {
		return ports.ServiceStatus{}, err
	}
	if m.spec.Port <= 0 {
		return ports.ServiceStatus{}, domain.NewError(domain.E_INVALID, "a login service needs a fixed port, such as 7777")
	}
	for _, dir := range []string{filepath.Dir(m.unit.file), filepath.Dir(logFile(m.spec))} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return ports.ServiceStatus{}, err
		}
	}
	if err := os.WriteFile(m.unit.file, []byte(m.unit.text), 0o644); err != nil {
		return ports.ServiceStatus{}, err
	}
	m.try(ctx, m.unit.beforeStart)
	if err := m.run(ctx, m.unit.start); err != nil {
		return ports.ServiceStatus{}, err
	}
	return m.Inspect(ctx)
}

// Remove deletes the unit file and stops the service. Stopping comes last, since the caller may be the service itself.
func (m *manager) Remove(ctx context.Context) (ports.ServiceStatus, error) {
	if err := m.usable(); err != nil {
		return ports.ServiceStatus{}, err
	}
	m.try(ctx, m.unit.disable)
	if err := os.Remove(m.unit.file); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return ports.ServiceStatus{}, err
	}
	m.try(ctx, m.unit.stop)
	return m.Inspect(ctx)
}

func (m *manager) Restart(ctx context.Context) error {
	if err := m.usable(); err != nil {
		return err
	}
	if _, err := os.Stat(m.unit.file); errors.Is(err, fs.ErrNotExist) {
		return domain.NewError(domain.E_NOT_FOUND, "the login service is not installed")
	}
	return m.run(ctx, m.unit.restart)
}

// run runs commands in order and stops at the first that fails.
func (m *manager) run(ctx context.Context, commands [][]string) error {
	for _, argv := range commands {
		output, err := m.spec.Runner(ctx, argv[0], argv[1:]...)
		if err != nil {
			return fmt.Errorf("%s: %w: %s", strings.Join(argv, " "), err, strings.TrimSpace(output))
		}
	}
	return nil
}

// try runs commands that fail when there is nothing to undo. Inspect tells what came of them.
func (m *manager) try(ctx context.Context, commands [][]string) {
	for _, argv := range commands {
		_, _ = m.spec.Runner(ctx, argv[0], argv[1:]...)
	}
}
