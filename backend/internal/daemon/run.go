// Foreground daemon runner handling SIGINT/SIGTERM, self-re-exec restart, and graceful shutdown.
package daemon

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (d *Daemon) performRestart() {
	if d.onRestart != nil {
		d.onRestart()
		return
	}

	stopCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if d.mode == contracts.HostRunModeService {
		_ = d.Stop(stopCtx)
		os.Exit(1)
	}

	port := d.Port()
	home := d.paths.Root
	project := d.defaultProjectDir

	_ = d.Stop(stopCtx)

	exe, err := os.Executable()
	if err != nil || exe == "" {
		os.Exit(1)
	}

	args := []string{
		"daemon", "start", "--foreground",
		"--home", home,
		"--port", strconv.Itoa(port),
		"--project", project,
	}
	cmd := exec.Command(exe, args...)
	cmd.Env = append(
		os.Environ(),
		"BABAVOSS_HOME="+home,
		"BABAVOSS_PORT="+strconv.Itoa(port),
		"SURFACE_HOME="+home,
		"SURFACE_PORT="+strconv.Itoa(port),
	)
	cmd.Stdin = nil
	cmd.Stdout = nil
	cmd.Stderr = nil

	if err := cmd.Start(); err != nil {
		os.Exit(1)
	}
	_ = cmd.Process.Release()
	os.Exit(0)
}

// RunForeground runs the Baba Studio Host Daemon in the foreground until ctx cancels, SIGINT/SIGTERM arrives, or /__api/shutdown is called.
func RunForeground(ctx context.Context, homeDir, projectDir string, port *int) error {
	if ctx == nil {
		ctx = context.Background()
	}

	sigCtx, stopSignals := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stopSignals()

	d := New(Options{
		Home:              homeDir,
		Port:              port,
		DefaultProjectDir: projectDir,
	})

	info, err := d.Start(sigCtx)
	if err != nil {
		return err
	}

	fmt.Printf("surface-daemon listening on http://127.0.0.1:%d (pid=%d, home=%s)\n", info.Port, info.PID, info.Home)

	select {
	case <-sigCtx.Done():
	case <-d.Done():
		return nil
	case err := <-d.serveErr:
		stopCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		_ = d.Stop(stopCtx)
		cancel()
		return err
	}

	stopCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return d.Stop(stopCtx)
}
