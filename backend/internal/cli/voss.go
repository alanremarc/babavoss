// `baba voss`: starts, stops, restarts, and describes the voss.
package cli

import (
	"context"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	vossRestartPoll = 120 * time.Millisecond
	vossStopWait    = 2 * time.Second
)

func (s *session) manageVoss(ctx context.Context) (int, error) {
	switch s.Subcommand {
	case "status":
		return s.vossStatus(ctx)
	case "restart":
		return s.restartVoss(ctx)
	case "stop":
		return s.stopVoss(ctx)
	}
	if s.Foreground {
		return 0, s.RunForegroundVoss(ctx, s.dataDir, s.homeDir, s.Flags.Port)
	}
	return s.startAndSay(ctx)
}

func (s *session) startAndSay(ctx context.Context) (int, error) {
	info, err := s.startVoss(ctx)
	if err != nil {
		return 1, err
	}
	return 0, s.sayVoss("started", info)
}

func (s *session) sayVoss(happened string, info *contracts.VossInfo) error {
	if s.Flags.JSON {
		return writeJSON(s.Stdout, info)
	}
	fmt.Fprintf(s.Stdout, "voss: %s http://localhost:%d/ (pid=%d)\n", happened, info.Port, info.PID)
	return nil
}

func (s *session) vossStatus(ctx context.Context) (int, error) {
	if s.voss = s.runningVoss(ctx); s.voss == nil {
		if s.Flags.JSON {
			return 1, writeJSON(s.Stdout, map[string]any{"running": false, "dataDir": s.dataDir})
		}
		fmt.Fprintf(s.Stdout, "voss: stopped (data=%s)\n", s.dataDir)
		return 1, nil
	}

	data, _, err := fetch[contracts.ApiStatusResponse](ctx, s, http.MethodGet, "/__api/status", nil, "Failed to read voss status")
	if err != nil {
		return 1, err
	}
	if s.Flags.JSON {
		return 0, writeJSON(s.Stdout, struct {
			Running bool `json:"running"`
			contracts.ApiStatusResponse
		}{Running: true, ApiStatusResponse: data})
	}
	fmt.Fprintf(
		s.Stdout,
		"voss: running http://localhost:%d/ mode=%s pid=%d rss=%.1fMB cpu=%s%%\n",
		data.Port,
		data.Mode,
		data.PID,
		float64(data.Health.RSSBytes)/(1024.0*1024.0),
		strconv.FormatFloat(data.Health.CPUPercent, 'f', -1, 64),
	)
	return 0, nil
}

func (s *session) restartVoss(ctx context.Context) (int, error) {
	if s.voss = s.runningVoss(ctx); s.voss == nil {
		return s.startAndSay(ctx)
	}
	if _, _, err := fetch[contracts.ApiRestartResponse](ctx, s, http.MethodPost, "/__api/restart", nil, "Failed to restart voss"); err != nil {
		return 1, err
	}
	deadline := time.Now().Add(vossStartTimeout)
	for time.Now().Before(deadline) {
		select {
		case <-ctx.Done():
			return 1, ctx.Err()
		case <-time.After(vossRestartPoll):
		}
		if fresh := s.runningVoss(ctx); fresh != nil && fresh.PID != s.voss.PID {
			return 0, s.sayVoss("restarted", fresh)
		}
	}
	fmt.Fprintln(s.Stdout, "voss: restart triggered")
	return 0, nil
}

func (s *session) stopVoss(ctx context.Context) (int, error) {
	if running := s.runningVoss(ctx); running != nil {
		_, _, _ = apiRequest(ctx, running, http.MethodPost, "/__api/shutdown", nil)
		if !waitProcessExit(running.PID, vossStopWait) {
			_ = terminateProcess(running.PID, vossStopWait)
			_ = s.RemoveVossInfo(s.dataDir)
		}
		fmt.Fprintf(s.Stdout, "voss: stopped (pid=%d)\n", running.PID)
		return 0, nil
	}

	// A voss that does not answer still wrote where it runs.
	info, _ := s.ReadVossInfo(s.dataDir)
	if info == nil {
		fmt.Fprintln(s.Stdout, "voss: already stopped")
		return 0, nil
	}
	alive := isProcessAlive(info.PID)
	if alive {
		if err := terminateProcess(info.PID, vossStopWait); err != nil {
			return 1, err
		}
	}
	_ = s.RemoveVossInfo(s.dataDir)
	if alive {
		fmt.Fprintf(s.Stdout, "voss: stopped (pid=%d)\n", info.PID)
	} else {
		fmt.Fprintln(s.Stdout, "voss: already stopped")
	}
	return 0, nil
}
