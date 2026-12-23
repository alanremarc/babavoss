// Runs a voss as a process of its own: until a signal or a request ends it, and again after a restart.
package voss

import (
	"context"
	"fmt"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// RunForeground runs a voss until ctx ends, SIGINT or SIGTERM arrives, or it is asked to stop.
func RunForeground(ctx context.Context, dataDir, homeDir string, port *int) error {
	ctx, stopSignals := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stopSignals()

	v := New(Options{DataDir: dataDir, Port: port, DefaultHomeDir: homeDir})
	info, err := v.Start(ctx)
	if err != nil {
		return err
	}
	fmt.Printf("voss listening on http://127.0.0.1:%d (pid=%d, dataDir=%s)\n", info.Port, info.PID, info.DataDir)

	var failed error
	select {
	case <-v.done:
		if v.endsItself.Load() {
			select {} // runAgain or the handover to the service ends this process when its work is done
		}
		return nil
	case failed = <-v.serveErr:
	case <-ctx.Done():
	}
	if err := v.stopSoon(); failed == nil {
		return err
	}
	return failed
}

func (v *Voss) stopSoon() error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	return v.Stop(ctx)
}

// runAgain ends this process and starts the voss again: as a service the system does that, otherwise a new process.
func (v *Voss) runAgain() {
	port := strconv.Itoa(v.port())
	v.endsItself.Store(true)
	_ = v.stopSoon()
	if v.mode == contracts.VossRunModeService {
		v.exit(1)
	}
	err := v.machine.Relaunch(
		[]string{"voss", "start", "--foreground", "--data", v.dataDir, "--port", port, "--home", v.defaultHomeDir},
		[]string{"BABAVOSS_DATA=" + v.dataDir, "BABAVOSS_PORT=" + port},
	)
	if err != nil {
		v.exit(1)
	}
	v.exit(0)
}
