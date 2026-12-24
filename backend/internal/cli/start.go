// How a command finds the running voss, and starts one in the background when none runs.
package cli

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"strconv"
	"syscall"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	vossStartTimeout = 8 * time.Second
	vossPollInterval = 40 * time.Millisecond
	vossProbeTimeout = 2 * time.Second
)

// runningVoss returns the voss of the data folder when it answers, or nil.
func (s *session) runningVoss(ctx context.Context) *contracts.VossInfo {
	info, err := s.ReadVossInfo(s.dataDir)
	if err != nil || info == nil || info.Port <= 0 {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, vossProbeTimeout)
	defer cancel()
	status, _, err := apiRequest(ctx, info, http.MethodGet, "/__api/ping", nil)
	if err != nil || status < 200 || status >= 300 {
		return nil
	}
	return info
}

// startVoss returns the running voss, or starts one that outlives this command and waits until it answers.
func (s *session) startVoss(ctx context.Context) (*contracts.VossInfo, error) {
	if running := s.runningVoss(ctx); running != nil {
		return running, nil
	}

	exe, err := os.Executable()
	if err != nil {
		return nil, fmt.Errorf("resolve executable: %w", err)
	}

	args := []string{
		"voss", "start", "--foreground",
		"--data", s.dataDir,
		"--folder", s.folder,
	}
	env := append(os.Environ(), "BABAVOSS_DATA="+s.dataDir) // the last value of a name counts
	if s.Flags.Port != nil {
		portStr := strconv.Itoa(*s.Flags.Port)
		args = append(args, "--port", portStr)
		env = append(env, "BABAVOSS_PORT="+portStr)
	}

	cmd := exec.Command(exe, args...)
	cmd.Env = env
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}

	if err := cmd.Start(); err != nil {
		return nil, err
	}
	_ = cmd.Process.Release()

	deadline := time.Now().Add(vossStartTimeout)
	for {
		if running := s.runningVoss(ctx); running != nil {
			return running, nil
		}
		if time.Now().After(deadline) {
			return nil, fmt.Errorf("Timed out waiting for the voss in %s to start", s.dataDir)
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(vossPollInterval):
		}
	}
}
