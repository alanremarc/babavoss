// `baba service`: whether the voss starts at every login.
package cli

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	serviceShutdownPoll = 50 * time.Millisecond
	serviceShutdownMax  = 40
)

func (s *session) service(ctx context.Context) (int, error) {
	running := s.runningVoss(ctx)
	port := s.ResolvePort(s.Flags.Port)
	if running != nil {
		port = running.Port
	}
	exe, err := os.Executable()
	if err != nil {
		return 1, fmt.Errorf("resolve executable: %w", err)
	}
	manager := s.NewServiceManager(contracts.ServiceSpec{
		Executable: exe,
		Args:       []string{"voss", "start", "--foreground"},
		DataDir:    s.dataDir,
		Port:       port,
		BeforeStart: func() error {
			if running == nil {
				return nil
			}
			return s.shutdown(ctx, running)
		},
	})

	switch s.Subcommand {
	case "install":
		installed, err := manager.Install(ctx)
		if err != nil {
			return 1, err
		}
		if s.Flags.JSON {
			return 0, s.writeServiceChange("install", installed)
		}
		fmt.Fprintf(s.Stdout, "service installed: %s\n", installed.UnitFile)
		fmt.Fprintf(s.Stdout, "the voss starts at every login via %s\n", installed.Service.Manager)
	case "remove":
		removed, err := manager.Remove(ctx)
		if err != nil {
			return 1, err
		}
		if s.Flags.JSON {
			return 0, s.writeServiceChange("remove", removed)
		}
		if removed.UnitFile != "" {
			fmt.Fprintf(s.Stdout, "service removed: %s\n", removed.UnitFile)
		} else {
			fmt.Fprintln(s.Stdout, "service removed")
		}
	default:
		status, err := manager.Inspect(ctx)
		if err != nil {
			return 1, err
		}
		if s.Flags.JSON {
			return 0, writeJSON(s.Stdout, status)
		}
		s.sayService(status)
	}
	return 0, nil
}

func (s *session) writeServiceChange(action string, change contracts.ServiceChange) error {
	return writeJSON(s.Stdout, contracts.ApiServiceActionResponse{OK: true, Action: action, UnitFile: change.UnitFile, Service: change.Service})
}

func (s *session) sayService(status contracts.ServiceStatus) {
	if !status.Supported {
		fmt.Fprintln(s.Stdout, "service: unsupported on this platform (use `baba voss start`)")
		return
	}
	state := "not installed"
	if status.Installed && status.Active {
		state = "installed (active)"
	} else if status.Installed {
		state = "installed (inactive)"
	}
	fmt.Fprintf(s.Stdout, "service: %s\n", state)
	fmt.Fprintf(s.Stdout, "manager: %s\n", status.Manager)
	if status.UnitFile != "" {
		fmt.Fprintf(s.Stdout, "unit:    %s\n", status.UnitFile)
	}
}

// shutdown asks a voss to stop, so that the service can take its place, and waits a while until it is gone.
func (s *session) shutdown(ctx context.Context, running *contracts.VossInfo) error {
	_, _, _ = apiRequest(ctx, running, http.MethodPost, "/__api/shutdown", nil)
	for range serviceShutdownMax {
		if s.runningVoss(ctx) == nil {
			break
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(serviceShutdownPoll):
		}
	}
	return nil
}
