//go:build unix

// How a daemon comes to be the only one of its data directory: started apart from the command, and let in by a lock.
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/alanremarc/babavoss/host/internal/ports"
)

const (
	// claimTimeout is longer than a daemon takes to stop, and shorter than a command waits for the one it started.
	claimTimeout = 12 * time.Second
	claimPoll    = 25 * time.Millisecond
	askTimeout   = 2 * time.Second
)

// spawnDaemon starts "babavoss serve" in a session of its own, so that it outlives the command and its terminal.
func (m *machine) spawnDaemon(context.Context) error {
	if err := os.MkdirAll(m.runDir(), 0o700); err != nil {
		return err
	}
	out, err := os.OpenFile(m.logPath(), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	defer out.Close()
	daemon := exec.Command(m.exe, "serve")
	daemon.Dir = m.dataDir // it must not hold on to the directory of the command
	daemon.Env = append(daemonEnv(os.Environ()), "BABAVOSS_DATA="+m.dataDir, "BABAVOSS_DIST="+m.distDir)
	daemon.Stdout, daemon.Stderr = out, out
	daemon.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := daemon.Start(); err != nil {
		return err
	}
	return daemon.Process.Release()
}

// daemonEnv leaves out that a command may itself be run by the login service.
func daemonEnv(env []string) []string {
	return slices.DeleteFunc(slices.Clone(env), func(pair string) bool { return strings.HasPrefix(pair, "BABAVOSS_MODE=") })
}

// startDetached starts a program and does not wait for it.
func startDetached(name string, args ...string) error {
	command := exec.Command(name, args...)
	command.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := command.Start(); err != nil {
		return err
	}
	return command.Process.Release()
}

// claim makes this process the one daemon of its data directory, until release or the end of the process. It waits for a
// daemon that is stopping. One that runs is left alone, except that the login service takes over from it.
func (m *machine) claim(ctx context.Context) (release func(), err error) {
	if err := os.MkdirAll(m.runDir(), 0o700); err != nil {
		return nil, err
	}
	lock, err := os.OpenFile(filepath.Join(m.runDir(), "babavoss.lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			_ = lock.Close()
		}
	}()

	ctx, cancel := context.WithTimeout(ctx, claimTimeout)
	defer cancel()
	asked := 0
	for {
		err := syscall.Flock(int(lock.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
		if err == nil {
			return func() { _ = lock.Close() }, nil
		}
		if !errors.Is(err, syscall.EWOULDBLOCK) && !errors.Is(err, syscall.EINTR) {
			return nil, fmt.Errorf("lock %s: %w", lock.Name(), err)
		}
		// A daemon that stops takes back where it is before anything else, so one that still says so runs.
		info, err := m.config.LoadRunInfo(ctx)
		if err != nil {
			return nil, err
		}
		if info != nil && !m.isService() {
			return nil, fmt.Errorf("babavoss runs already for %s (pid %d, port %d)", m.dataDir, info.PID, info.Port)
		}
		if info != nil && asked != info.PID {
			asked = info.PID
			if err := askToStop(ctx, info); err != nil {
				return nil, fmt.Errorf("take over from the daemon with pid %d: %w", info.PID, err)
			}
		}
		select {
		case <-ctx.Done():
			return nil, fmt.Errorf("another babavoss holds %s and does not stop", m.dataDir)
		case <-time.After(claimPoll):
		}
	}
}

func askToStop(ctx context.Context, info *ports.RunInfo) error {
	ctx, cancel := context.WithTimeout(ctx, askTimeout)
	defer cancel()
	address := "http://" + loopback + ":" + strconv.Itoa(info.Port) + "/__api/shutdown"
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, address, nil)
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+info.Token)
	answer, err := http.DefaultClient.Do(request)
	if err != nil {
		return err
	}
	defer answer.Body.Close()
	if answer.StatusCode != http.StatusOK {
		return fmt.Errorf("it answered %s", answer.Status)
	}
	return nil
}
