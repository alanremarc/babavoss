// Package service installs the voss as a service of the person's OS session (systemd --user on Linux, launchd on macOS), if they want it.
package service

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/command"
	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const commandTimeout = 15 * time.Second

var (
	errUnsupported = errors.New("auto-start user services are only supported on Linux (systemd) and macOS (launchd)")

	_ contracts.ServiceManager = (*Manager)(nil)
)

// Options is the service to install. The other fields replace what is otherwise taken from this machine.
type Options struct {
	contracts.ServiceSpec
	Platform string
	UserHome string
	UID      int
	Env      map[string]string
	Run      func(argv []string) contracts.ExecResult
}

// Manager installs, inspects, removes, and restarts the service.
type Manager struct{ opts Options }

// NewManager creates a Manager for one service.
func NewManager(opts Options) *Manager {
	if opts.Run == nil {
		opts.Run = runCommand
	}
	return &Manager{opts: opts}
}

func runCommand(argv []string) contracts.ExecResult {
	ctx, cancel := context.WithTimeout(context.Background(), commandTimeout)
	defer cancel()
	result, err := command.Run(ctx, "", argv[0], argv[1:]...)
	if err != nil {
		result.ExitCode = 1
		if result.Stderr == "" {
			result.Stderr = err.Error()
		}
	}
	return result
}

// mustRun runs a command whose failure is an error.
func (m *Manager) mustRun(argv []string) error {
	result := m.opts.Run(argv)
	if result.ExitCode == 0 {
		return nil
	}
	detail := strings.TrimSpace(result.Stderr)
	if detail == "" {
		detail = fmt.Sprintf("exit %d", result.ExitCode)
	}
	return fmt.Errorf("%s failed: %s", strings.Join(argv, " "), detail)
}

// Inspect says whether this system can have the service, and whether it is installed and active.
func (m *Manager) Inspect(context.Context) (contracts.ServiceStatus, error) {
	status := contracts.ServiceStatus{
		Platform:       "unsupported",
		Manager:        contracts.ServiceManagerNone,
		InstallCommand: "baba service install",
		RemoveCommand:  "baba service remove",
	}
	unit := buildUnit(m.opts)
	if unit == nil {
		return status, nil
	}
	status.Supported = true
	status.Platform, status.Manager, status.UnitFile = unit.Platform, unit.Manager, unit.File
	_, err := os.Stat(unit.File)
	status.Installed = err == nil
	status.Active = status.Installed && m.opts.Run(unit.IsActive).ExitCode == 0
	return status, nil
}

func (m *Manager) changed(ctx context.Context, unit *unitSpec) (contracts.ServiceChange, error) {
	status, err := m.Inspect(ctx)
	return contracts.ServiceChange{UnitFile: unit.File, Service: status}, err
}

// Install writes the unit file and starts the service.
func (m *Manager) Install(ctx context.Context) (contracts.ServiceChange, error) {
	unit := buildUnit(m.opts)
	if unit == nil {
		return contracts.ServiceChange{}, errUnsupported
	}
	if m.opts.Port <= 0 {
		return contracts.ServiceChange{}, errors.New("cannot install auto-start service on a port that changes (0); specify a fixed port such as 7777")
	}

	if err := os.MkdirAll(filepath.Dir(unit.File), 0o755); err != nil {
		return contracts.ServiceChange{}, err
	}
	if err := os.MkdirAll(filepath.Join(files.Abs(m.opts.DataDir), "runtime"), 0o755); err != nil {
		return contracts.ServiceChange{}, err
	}
	if err := os.WriteFile(unit.File, []byte(unit.Text), 0o644); err != nil {
		return contracts.ServiceChange{}, err
	}

	if unit.Platform == "darwin" {
		for _, argv := range unit.Stop {
			m.opts.Run(argv)
		}
	}
	for i, argv := range unit.Start {
		// systemd reloads before the running voss is told to stop, so that stop already follows the new unit.
		if i == unit.startsAt && m.opts.BeforeStart != nil {
			if err := m.opts.BeforeStart(); err != nil {
				return contracts.ServiceChange{}, err
			}
		}
		if err := m.mustRun(argv); err != nil {
			return contracts.ServiceChange{}, err
		}
	}
	return m.changed(ctx, unit)
}

// Remove stops the service and deletes its unit file.
func (m *Manager) Remove(ctx context.Context) (contracts.ServiceChange, error) {
	unit := buildUnit(m.opts)
	if unit == nil {
		return contracts.ServiceChange{}, errUnsupported
	}
	for _, argv := range unit.Stop {
		m.opts.Run(argv)
	}
	if err := files.Remove(unit.File); err != nil {
		return contracts.ServiceChange{}, err
	}
	return m.changed(ctx, unit)
}

// Restart restarts an installed service.
func (m *Manager) Restart(context.Context) error {
	unit := buildUnit(m.opts)
	if unit == nil {
		return errors.New("no OS service configured on this platform")
	}
	for _, argv := range unit.Restart {
		if err := m.mustRun(argv); err != nil {
			return err
		}
	}
	return nil
}
