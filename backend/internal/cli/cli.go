// Thin Baba Studio CLI (`baba`): daemon lifecycle, taskId sessions, view/act/--gen/-e batch, reload, permit, and diagnose.
package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/service"
	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// DefaultVersion is the fallback CLI version when Deps.Version is empty.
const DefaultVersion = "0.92.0"

const (
	daemonStartTimeout  = 8 * time.Second
	daemonPollInterval  = 40 * time.Millisecond
	daemonRestartPoll   = 120 * time.Millisecond
	daemonProbeTimeout  = 2 * time.Second
	apiRequestTimeout   = 60 * time.Second
	serviceShutdownPoll = 50 * time.Millisecond
	serviceShutdownMax  = 40
)

// Deps injects I/O streams, runtime identity, and foreground daemon execution into Run.
type Deps struct {
	Stdout              io.Writer
	Stderr              io.Writer
	Version             string
	WorkingDir          func() (string, error)
	Executable          func() (string, error)
	RunForegroundDaemon func(ctx context.Context, homeDir, projectDir string, port *int) error
}

// Run executes the baba CLI with argv (excluding argv[0]) and returns a process exit code.
func Run(ctx context.Context, argv []string, deps Deps) int {
	if ctx == nil {
		ctx = context.Background()
	}
	if deps.Stdout == nil {
		deps.Stdout = os.Stdout
	}
	if deps.Stderr == nil {
		deps.Stderr = os.Stderr
	}
	if deps.Version == "" {
		deps.Version = DefaultVersion
	}
	if deps.WorkingDir == nil {
		deps.WorkingDir = os.Getwd
	}
	if deps.Executable == nil {
		deps.Executable = os.Executable
	}

	code, err := run(ctx, argv, deps)
	if err != nil {
		fmt.Fprintln(deps.Stderr, err.Error())
		if code == 0 {
			return 1
		}
		return code
	}
	return code
}

func resolveProjectDir(override string, workingDir func() (string, error)) (string, error) {
	if strings.TrimSpace(override) != "" {
		if filepath.IsAbs(override) {
			return filepath.Clean(override), nil
		}
		wd, err := workingDir()
		if err != nil {
			abs, absErr := filepath.Abs(override)
			if absErr != nil {
				return "", err
			}
			return abs, nil
		}
		return filepath.Clean(filepath.Join(wd, override)), nil
	}
	wd, err := workingDir()
	if err != nil {
		return "", err
	}
	abs, err := filepath.Abs(wd)
	if err != nil {
		return filepath.Clean(wd), nil
	}
	return abs, nil
}

func writeJSON(w io.Writer, v any) error {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		return err
	}
	_, err := w.Write(buf.Bytes())
	return err
}

func writeIndentedRawJSON(w io.Writer, raw []byte) error {
	var buf bytes.Buffer
	if err := json.Indent(&buf, bytes.TrimSpace(raw), "", "  "); err != nil {
		return err
	}
	buf.WriteByte('\n')
	_, err := w.Write(buf.Bytes())
	return err
}

type apiErrorEnvelope struct {
	Error *contracts.SurfaceErrorShape `json:"error,omitempty"`
}

func extractAPIError(raw []byte, fallback string) string {
	var env apiErrorEnvelope
	if err := json.Unmarshal(raw, &env); err == nil && env.Error != nil && env.Error.Message != "" {
		return env.Error.Message
	}
	return fallback
}

func hasAPIError(raw []byte) bool {
	var env apiErrorEnvelope
	return json.Unmarshal(raw, &env) == nil && env.Error != nil && env.Error.Message != ""
}

func newHTTPClient(timeout time.Duration) *http.Client {
	return &http.Client{Timeout: timeout}
}

func apiRequest(
	ctx context.Context,
	client *http.Client,
	info *contracts.DaemonInfo,
	method string,
	path string,
	body any,
) (int, []byte, error) {
	var reqBody io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return 0, nil, err
		}
		reqBody = bytes.NewReader(encoded)
	}

	reqURL := fmt.Sprintf("http://127.0.0.1:%d%s", info.Port, path)
	req, err := http.NewRequestWithContext(ctx, method, reqURL, reqBody)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Authorization", "Bearer "+info.Token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	res, err := client.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer res.Body.Close()

	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return res.StatusCode, nil, err
	}
	return res.StatusCode, raw, nil
}

func readRunningDaemon(ctx context.Context, homeDir string) *contracts.DaemonInfo {
	paths := stores.ResolveSurfaceHome(homeDir)
	info, err := stores.ReadDaemonInfo(paths)
	if err != nil || info == nil || info.Port <= 0 {
		return nil
	}

	probeCtx, cancel := context.WithTimeout(ctx, daemonProbeTimeout)
	defer cancel()

	client := newHTTPClient(daemonProbeTimeout)
	status, _, err := apiRequest(probeCtx, client, info, http.MethodGet, "/__api/ping", nil)
	if err != nil || status < 200 || status >= 300 {
		return nil
	}
	return info
}

func waitForDaemon(ctx context.Context, homeDir string, timeout time.Duration) (*contracts.DaemonInfo, error) {
	deadline := time.Now().Add(timeout)
	for {
		if running := readRunningDaemon(ctx, homeDir); running != nil {
			return running, nil
		}
		if time.Now().After(deadline) {
			return nil, fmt.Errorf("Timed out waiting for babastudio daemon in %s to start", homeDir)
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(daemonPollInterval):
		}
	}
}

func withEnvOverrides(base []string, overrides map[string]string) []string {
	out := make([]string, 0, len(base)+len(overrides))
	for _, entry := range base {
		eq := strings.IndexByte(entry, '=')
		if eq > 0 {
			if _, replaced := overrides[entry[:eq]]; replaced {
				continue
			}
		}
		out = append(out, entry)
	}
	for k, v := range overrides {
		out = append(out, k+"="+v)
	}
	return out
}

func startDaemonBackground(
	ctx context.Context,
	flags CommonCliFlags,
	homeDir string,
	projectDir string,
	deps Deps,
) (*contracts.DaemonInfo, error) {
	if existing := readRunningDaemon(ctx, homeDir); existing != nil {
		return existing, nil
	}

	exe, err := deps.Executable()
	if err != nil {
		return nil, fmt.Errorf("resolve executable: %w", err)
	}

	args := []string{
		"daemon", "start", "--foreground",
		"--home", homeDir,
		"--project", projectDir,
	}
	overrides := map[string]string{
		"BABAVOSS_HOME": homeDir,
		"SURFACE_HOME":  homeDir,
	}
	if flags.Port != nil {
		portStr := strconv.Itoa(*flags.Port)
		args = append(args, "--port", portStr)
		overrides["BABAVOSS_PORT"] = portStr
		overrides["SURFACE_PORT"] = portStr
	}

	cmd := exec.Command(exe, args...)
	cmd.Env = withEnvOverrides(os.Environ(), overrides)
	cmd.Stdin = nil
	cmd.Stdout = nil
	cmd.Stderr = nil
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}

	if err := cmd.Start(); err != nil {
		return nil, err
	}
	if cmd.Process != nil {
		_ = cmd.Process.Release()
	}

	return waitForDaemon(ctx, homeDir, daemonStartTimeout)
}

func printHelp(w io.Writer) {
	fmt.Fprintln(w, `baba — Baba Studio Multi-Tab Skill Runtime CLI

Usage:
  baba open [skill] [--id <taskId>] [--headless]     Open Baba Studio, or create/resume a skill tab
  baba service [status|install|remove]               Inspect, install, or remove the OS auto-boot host daemon
  baba daemon start|stop|status|restart [--port N]   Manage the running host server/daemon (add --foreground)
  baba skills                                        List discovered skills
  baba tasks [--all]                                 List live tabs (add --all for saved closed tabs)
  baba close <taskId>                                Checkpoint and close a tab
  baba reload <taskId>                               Checkpoint and live-reload a tab
  baba snapshot <taskId> [label...]                  Save a manual snapshot of a tab
  baba snapshots <taskId>                            List saved snapshots for a tab
  baba restore <taskId> <snapshotId>                 Restore a snapshot (auto-snapshots current state first)
  baba reset <taskId>                                Reset a tab to clean state (auto-snapshots first)
  baba <taskId> [route] [--full]                     Read tab view (net diff by default)
  baba <taskId> [route] <handle> [k=v] --gen N       Execute a mutating action with CAS
  baba <taskId> act <handle> [k=v] --gen N           Explicit action form
  baba -e "<expr>" -e "<expr>" [--gen N]             Atomic multi-step batch
  baba permit <skill> | revoke <skill>               Approve or revoke hash-pinned capabilities
  baba diagnose [taskId]                             Run audit self-diagnostics
  baba <taskId|skill> journal "<what went wrong>"    Tell the skill's author why you struggled
  baba [taskId|skill] journal                        Read the workspace journal

Flags:
  --headless         Boot task in headless VM (Lightpanda / QuickJS)
  --id <taskId>      Explicit taskId when opening or resuming a saved checkpoint
  --all              Include closed auto-checkpointed tasks in `+"`baba tasks`"+`
  --gen <N>          Optimistic concurrency generation for mutations
  --full             Force full ViewSnapshot instead of net diff
  --json             Emit raw JSON response
  --home <dir>       Override BABAVOSS_HOME (default ~/.babavoss)
  --port <N>         Override BABAVOSS_PORT (0 for ephemeral)
  --project <dir>    Override project directory
  -v, --version      Print version
  -h, --help         Show this help`)
}

type rawApiActResponse struct {
	OK          bool                   `json:"ok"`
	Status      int                    `json:"status"`
	TaskID      string                 `json:"taskId"`
	Skill       string                 `json:"skill"`
	Gen         int                    `json:"gen,omitempty"`
	Quiet       bool                   `json:"quiet,omitempty"`
	Route       string                 `json:"route,omitempty"`
	Summary     string                 `json:"summary,omitempty"`
	Reason      string                 `json:"reason,omitempty"`
	ExpectedGen int                    `json:"expectedGen,omitempty"`
	CurrentGen  int                    `json:"currentGen,omitempty"`
	Diff        *contracts.ViewDiff    `json:"diff,omitempty"`
	ViewRaw     json.RawMessage        `json:"view,omitempty"`
	Notices     []contracts.TaskNotice `json:"notices"`
	Invite      bool                   `json:"journalInvite,omitempty"`
}

func (r rawApiActResponse) toContract() (contracts.ApiActResponse, error) {
	out := contracts.ApiActResponse{
		OK:          r.OK,
		Status:      r.Status,
		TaskID:      r.TaskID,
		Skill:       r.Skill,
		Gen:         r.Gen,
		Quiet:       r.Quiet,
		Route:       r.Route,
		Summary:     r.Summary,
		Reason:      r.Reason,
		ExpectedGen: r.ExpectedGen,
		CurrentGen:  r.CurrentGen,
		Diff:        r.Diff,
		Notices:     r.Notices,

		JournalInvite: r.Invite,
	}

	trimmed := bytes.TrimSpace(r.ViewRaw)
	if len(trimmed) > 0 && !bytes.Equal(trimmed, []byte("null")) {
		if r.Status == 409 {
			var snap contracts.ViewSnapshot
			if err := json.Unmarshal(trimmed, &snap); err != nil {
				return contracts.ApiActResponse{}, err
			}
			out.ViewSnap = &snap
		} else {
			var view contracts.ViewReadResult
			if err := json.Unmarshal(trimmed, &view); err != nil {
				return contracts.ApiActResponse{}, err
			}
			out.View = &view
		}
	}

	return out, nil
}

func decodeActResponse(raw []byte) (contracts.ApiActResponse, error) {
	var wire rawApiActResponse
	if err := json.Unmarshal(raw, &wire); err != nil {
		return contracts.ApiActResponse{}, err
	}
	return wire.toContract()
}

type rawApiBatchStepResult struct {
	Index  int                          `json:"index"`
	Step   contracts.ApiBatchStep       `json:"step"`
	OK     bool                         `json:"ok"`
	Status int                          `json:"status"`
	Gen    *int                         `json:"gen,omitempty"`
	View   *contracts.ViewReadResult    `json:"view,omitempty"`
	Act    *rawApiActResponse           `json:"act,omitempty"`
	Error  *contracts.SurfaceErrorShape `json:"error,omitempty"`
}

type rawApiBatchResponse struct {
	OK      bool                    `json:"ok"`
	Notices []contracts.TaskNotice  `json:"notices"`
	Results []rawApiBatchStepResult `json:"results"`
}

func decodeBatchResponse(raw []byte) (contracts.ApiBatchResponse, error) {
	var wire rawApiBatchResponse
	if err := json.Unmarshal(raw, &wire); err != nil {
		return contracts.ApiBatchResponse{}, err
	}
	out := contracts.ApiBatchResponse{
		OK:      wire.OK,
		Notices: wire.Notices,
		Results: make([]contracts.ApiBatchStepResult, 0, len(wire.Results)),
	}
	for _, item := range wire.Results {
		res := contracts.ApiBatchStepResult{
			Index:  item.Index,
			Step:   item.Step,
			OK:     item.OK,
			Status: item.Status,
			Gen:    item.Gen,
			View:   item.View,
			Error:  item.Error,
		}
		if item.Act != nil {
			act, err := item.Act.toContract()
			if err != nil {
				return contracts.ApiBatchResponse{}, err
			}
			res.Act = &act
		}
		out.Results = append(out.Results, res)
	}
	return out, nil
}

func formatActOutcome(res contracts.ApiActResponse) (int, string) {
	noticeLine := core.FormatNotices(res.Notices)
	prefix := ""
	if noticeLine != "" {
		prefix = noticeLine + "\n"
	}
	label := fmt.Sprintf("%s (%s)", res.Skill, res.TaskID)

	if res.OK {
		quietPart := ""
		if res.Quiet {
			quietPart = ", quiet"
		}
		summaryPart := ""
		if res.Summary != "" {
			summaryPart = " — " + res.Summary
		}
		header := fmt.Sprintf("200 OK %s (gen %d%s)%s", label, res.Gen, quietPart, summaryPart)
		viewText := ""
		if res.View != nil {
			viewText = "\n" + core.FormatViewRead(label, *res.View, nil)
		}
		return 0, prefix + header + viewText
	}

	if res.Status == 422 {
		return 2, fmt.Sprintf("%s422 Refused %s (gen %d): %s", prefix, label, res.Gen, res.Reason) + journalInviteLine(res)
	}

	lines := []string{
		fmt.Sprintf("%s409 Conflict %s: expected gen %d, current gen %d", prefix, label, res.ExpectedGen, res.CurrentGen),
	}
	if res.Diff != nil && !res.Diff.Empty {
		lines = append(lines, core.FormatViewDiff(label, res.ExpectedGen, res.CurrentGen, *res.Diff))
	} else if res.ViewSnap != nil {
		lines = append(lines, core.FormatViewSnapshot(label, res.CurrentGen, *res.ViewSnap))
	}

	return 3, strings.Join(lines, "\n") + journalInviteLine(res)
}

func batchExitCode(data contracts.ApiBatchResponse) int {
	if data.OK {
		return 0
	}
	for _, r := range data.Results {
		if r.Status == 409 || (r.Act != nil && !r.Act.OK && r.Act.Status == 409) {
			return 3
		}
	}
	return 2
}

func capabilityNamesToStrings(caps []contracts.CapabilityName) []string {
	out := make([]string, len(caps))
	for i, c := range caps {
		out[i] = string(c)
	}
	return out
}

type daemonRunningStatusJSON struct {
	Running bool `json:"running"`
	contracts.ApiStatusResponse
}

type openStudioProjectJSON struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
	Path string `json:"path"`
}

type openStudioJSON struct {
	Project          openStudioProjectJSON `json:"project"`
	StudioURL        string                `json:"studioUrl"`
	HomeURL          string                `json:"homeUrl"`
	Mode             contracts.HostRunMode `json:"mode"`
	DaemonInstalled  bool                  `json:"daemonInstalled"`
	ServiceSupported bool                  `json:"serviceSupported"`
}

func run(ctx context.Context, argv []string, deps Deps) (int, error) {
	cmd, err := ParseCliArgs(argv)
	if err != nil {
		return 1, err
	}

	if cmd.Kind == CommandHelp {
		printHelp(deps.Stdout)
		return 0, nil
	}

	if cmd.Kind == CommandVersion {
		if cmd.Flags.JSON {
			if err := writeJSON(deps.Stdout, map[string]string{"version": deps.Version}); err != nil {
				return 1, err
			}
		} else {
			fmt.Fprintf(deps.Stdout, "baba %s\n", deps.Version)
		}
		return 0, nil
	}

	homePaths := stores.ResolveSurfaceHome(cmd.Flags.Home)
	homeDir := homePaths.Root

	projectDir, err := resolveProjectDir(cmd.Flags.ProjectDir, deps.WorkingDir)
	if err != nil {
		return 1, err
	}

	client := newHTTPClient(apiRequestTimeout)

	if cmd.Kind == CommandService {
		return runServiceCommand(ctx, cmd, homeDir, projectDir, client, deps)
	}

	if cmd.Kind == CommandDaemon {
		return runDaemonCommand(ctx, cmd, homeDir, projectDir, client, deps)
	}

	info, err := startDaemonBackground(ctx, cmd.Flags, homeDir, projectDir, deps)
	if err != nil {
		return 1, err
	}

	switch cmd.Kind {
	case CommandSkills:
		return runSkillsCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandTasks:
		return runTasksCommand(ctx, cmd, info, client, deps)
	case CommandOpen:
		if cmd.Skill == "" {
			return runOpenStudioCommand(ctx, cmd, info, projectDir, client, deps)
		}
		return runOpenSkillCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandClose:
		return runCloseCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandReload:
		return runReloadCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandSnapshot:
		return runSnapshotCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandSnapshots:
		return runSnapshotsCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandRestore:
		return runRestoreCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandReset:
		return runResetCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandPermit:
		return runPermitCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandRevoke:
		return runRevokeCommand(ctx, cmd, info, client, deps)
	case CommandDiagnose:
		return runDiagnoseCommand(ctx, cmd, info, client, deps)
	case CommandJournal:
		return runJournalCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandView:
		return runViewCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandAct:
		return runActCommand(ctx, cmd, info, projectDir, client, deps)
	case CommandBatch:
		return runBatchCommand(ctx, cmd, info, projectDir, client, deps)
	default:
		return 1, fmt.Errorf("Unsupported command: %s", cmd.Kind)
	}
}

func runServiceCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	homeDir string,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	port := stores.ResolveDaemonPort(cmd.Flags.Port)
	running := readRunningDaemon(ctx, homeDir)
	servicePort := port
	if running != nil {
		servicePort = running.Port
	}

	exe, err := deps.Executable()
	if err != nil {
		return 1, fmt.Errorf("resolve executable: %w", err)
	}

	manager := service.NewManager(service.Options{
		Executable:  exe,
		Args:        []string{"daemon", "start", "--foreground"},
		SurfaceHome: homeDir,
		Port:        servicePort,
		ProjectDir:  projectDir,
		BeforeStart: func() error {
			if running == nil {
				return nil
			}
			_, _, _ = apiRequest(ctx, client, running, http.MethodPost, "/__api/shutdown", nil)
			for range serviceShutdownMax {
				if readRunningDaemon(ctx, homeDir) == nil {
					break
				}
				select {
				case <-ctx.Done():
					return ctx.Err()
				case <-time.After(serviceShutdownPoll):
				}
			}
			return nil
		},
	})

	switch cmd.Subcommand {
	case "status":
		status := manager.Inspect()
		if cmd.Flags.JSON {
			if err := writeJSON(deps.Stdout, status); err != nil {
				return 1, err
			}
			return 0, nil
		}
		if !status.Supported {
			fmt.Fprintln(deps.Stdout, "service: unsupported on this platform (use `baba daemon start`)")
			return 0, nil
		}
		state := "not installed"
		if status.Installed {
			if status.Active {
				state = "installed (active)"
			} else {
				state = "installed (inactive)"
			}
		}
		fmt.Fprintf(deps.Stdout, "service: %s\n", state)
		fmt.Fprintf(deps.Stdout, "manager: %s\n", status.Manager)
		if status.UnitFile != "" {
			fmt.Fprintf(deps.Stdout, "unit:    %s\n", status.UnitFile)
		}
		return 0, nil

	case "install":
		installed, err := manager.Install()
		if err != nil {
			return 1, err
		}
		if cmd.Flags.JSON {
			if err := writeJSON(deps.Stdout, installed); err != nil {
				return 1, err
			}
			return 0, nil
		}
		fmt.Fprintf(deps.Stdout, "service installed: %s\n", installed.UnitFile)
		fmt.Fprintf(deps.Stdout, "babastudio auto-starts at login via %s\n", installed.Service.Manager)
		return 0, nil

	default:
		removed, err := manager.Remove()
		if err != nil {
			return 1, err
		}
		if cmd.Flags.JSON {
			if err := writeJSON(deps.Stdout, removed); err != nil {
				return 1, err
			}
			return 0, nil
		}
		if removed.UnitFile != "" {
			fmt.Fprintf(deps.Stdout, "service removed: %s\n", removed.UnitFile)
		} else {
			fmt.Fprintln(deps.Stdout, "service removed")
		}
		return 0, nil
	}
}

func runDaemonCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	homeDir string,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	switch cmd.Subcommand {
	case "status":
		running := readRunningDaemon(ctx, homeDir)
		if running == nil {
			if cmd.Flags.JSON {
				if err := writeJSON(deps.Stdout, map[string]any{"running": false, "home": homeDir}); err != nil {
					return 1, err
				}
			} else {
				fmt.Fprintf(deps.Stdout, "babastudio: stopped (home=%s)\n", homeDir)
			}
			return 1, nil
		}

		status, raw, err := apiRequest(ctx, client, running, http.MethodGet, "/__api/status", nil)
		if err != nil {
			return 1, err
		}
		if status != http.StatusOK {
			fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to read daemon status"))
			return 1, nil
		}

		var data contracts.ApiStatusResponse
		if err := json.Unmarshal(raw, &data); err != nil {
			return 1, err
		}

		if cmd.Flags.JSON {
			if err := writeJSON(deps.Stdout, daemonRunningStatusJSON{
				Running:           true,
				ApiStatusResponse: data,
			}); err != nil {
				return 1, err
			}
			return 0, nil
		}

		rssMb := float64(data.Health.RSSBytes) / (1024.0 * 1024.0)
		cpuStr := strconv.FormatFloat(data.Health.CPUPercent, 'f', -1, 64)
		fmt.Fprintf(
			deps.Stdout,
			"babastudio: running http://localhost:%d/ mode=%s pid=%d rss=%.1fMB cpu=%s%% backend=%s\n",
			data.Port,
			data.Mode,
			data.PID,
			rssMb,
			cpuStr,
			data.HeadlessBackend,
		)
		return 0, nil

	case "restart":
		running := readRunningDaemon(ctx, homeDir)
		if running == nil {
			info, err := startDaemonBackground(ctx, cmd.Flags, homeDir, projectDir, deps)
			if err != nil {
				return 1, err
			}
			if cmd.Flags.JSON {
				if err := writeJSON(deps.Stdout, info); err != nil {
					return 1, err
				}
			} else {
				fmt.Fprintf(deps.Stdout, "babastudio: started http://localhost:%d/ (pid=%d)\n", info.Port, info.PID)
			}
			return 0, nil
		}

		status, raw, err := apiRequest(ctx, client, running, http.MethodPost, "/__api/restart", nil)
		if err != nil {
			return 1, err
		}
		if status != http.StatusOK {
			fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to restart daemon"))
			return 1, nil
		}

		deadline := time.Now().Add(daemonStartTimeout)
		for time.Now().Before(deadline) {
			select {
			case <-ctx.Done():
				return 1, ctx.Err()
			case <-time.After(daemonRestartPoll):
			}
			fresh := readRunningDaemon(ctx, homeDir)
			if fresh != nil && fresh.PID != running.PID {
				if cmd.Flags.JSON {
					if err := writeJSON(deps.Stdout, fresh); err != nil {
						return 1, err
					}
				} else {
					fmt.Fprintf(deps.Stdout, "babastudio: restarted http://localhost:%d/ (pid=%d)\n", fresh.Port, fresh.PID)
				}
				return 0, nil
			}
		}

		fmt.Fprintln(deps.Stdout, "babastudio: restart triggered")
		return 0, nil

	case "stop":
		paths := stores.ResolveSurfaceHome(homeDir)
		info, _ := stores.ReadDaemonInfo(paths)
		running := readRunningDaemon(ctx, homeDir)
		if running != nil {
			_, _, _ = apiRequest(ctx, client, running, http.MethodPost, "/__api/shutdown", nil)
			if !waitProcessExit(running.PID, 2*time.Second) {
				_ = terminateProcess(running.PID, 2*time.Second)
				_ = stores.RemoveDaemonInfo(paths)
			}
			fmt.Fprintf(deps.Stdout, "babastudio: stopped (pid=%d)\n", running.PID)
			return 0, nil
		}

		if info != nil && info.PID > 0 && isProcessAlive(info.PID) {
			if err := terminateProcess(info.PID, 2*time.Second); err != nil {
				return 1, err
			}
			_ = stores.RemoveDaemonInfo(paths)
			fmt.Fprintf(deps.Stdout, "babastudio: stopped (pid=%d)\n", info.PID)
			return 0, nil
		}

		if info != nil {
			_ = stores.RemoveDaemonInfo(paths)
		}
		fmt.Fprintln(deps.Stdout, "babastudio: already stopped")
		return 0, nil

	default: // start
		if cmd.Foreground {
			if deps.RunForegroundDaemon == nil {
				return 1, errors.New("foreground daemon runner is not configured")
			}
			if err := deps.RunForegroundDaemon(ctx, homeDir, projectDir, cmd.Flags.Port); err != nil {
				return 1, err
			}
			return 0, nil
		}

		info, err := startDaemonBackground(ctx, cmd.Flags, homeDir, projectDir, deps)
		if err != nil {
			return 1, err
		}
		if cmd.Flags.JSON {
			if err := writeJSON(deps.Stdout, info); err != nil {
				return 1, err
			}
		} else {
			fmt.Fprintf(deps.Stdout, "babastudio: started http://localhost:%d/ (pid=%d)\n", info.Port, info.PID)
		}
		return 0, nil
	}
}

func runSkillsCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	q := url.Values{}
	q.Set("projectDir", projectDir)
	status, raw, err := apiRequest(ctx, client, info, http.MethodGet, "/__api/skills?"+q.Encode(), nil)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to list skills"))
		return 1, nil
	}

	var data contracts.ApiSkillsResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(deps.Stdout, "studio: http://localhost:%d/\n", info.Port)
	if len(data.Skills) == 0 {
		fmt.Fprintln(deps.Stdout, "  (no skills discovered)")
		return 0, nil
	}
	for _, s := range data.Skills {
		kind := "script"
		if s.HasUI {
			kind = "visual"
		}
		caps := capabilityNamesToStrings(s.Capabilities.DeclaredNames())
		fmt.Fprintf(
			deps.Stdout,
			"  %s  %s  %s  grant=%s  caps=[%s]\n",
			s.Name,
			kind,
			s.Mode,
			s.GrantStatus,
			strings.Join(caps, ","),
		)
	}
	return 0, nil
}

func runTasksCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	client *http.Client,
	deps Deps,
) (int, error) {
	path := "/__api/tasks"
	if cmd.Flags.All {
		path = "/__api/tasks?all=1"
	}
	status, raw, err := apiRequest(ctx, client, info, http.MethodGet, path, nil)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to list tasks"))
		return 1, nil
	}

	var data contracts.ApiTasksResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	if notices := core.FormatNotices(data.Notices); notices != "" {
		fmt.Fprintln(deps.Stdout, notices)
	}
	fmt.Fprintf(deps.Stdout, "studio: http://localhost:%d/\n", info.Port)
	if len(data.Tasks) == 0 {
		fmt.Fprintln(deps.Stdout, "  (no open tasks — open one in Baba Studio or run `baba open <skill>`)")
		return 0, nil
	}
	for _, p := range data.Tasks {
		fmt.Fprintf(
			deps.Stdout,
			"  %s  %s  [%s]  gen=%d  %s  %s\n",
			p.TaskID,
			p.Skill,
			p.Runtime,
			p.Gen,
			p.Route,
			p.StudioURL,
		)
	}
	return 0, nil
}

func runOpenStudioCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	var (
		projStatus int
		projRaw    []byte
		projErr    error
		statusCode int
		statusRaw  []byte
		statusErr  error
		wg         sync.WaitGroup
	)

	wg.Add(2)
	go func() {
		defer wg.Done()
		projStatus, projRaw, projErr = apiRequest(
			ctx,
			client,
			info,
			http.MethodPost,
			"/__api/projects",
			contracts.ApiAddProjectRequest{Path: projectDir},
		)
	}()
	go func() {
		defer wg.Done()
		statusCode, statusRaw, statusErr = apiRequest(ctx, client, info, http.MethodGet, "/__api/status", nil)
	}()
	wg.Wait()

	if projErr != nil {
		return 1, projErr
	}
	if projStatus != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(projRaw, fmt.Sprintf("Failed to register project %s", projectDir)))
		return 1, nil
	}
	if statusErr != nil {
		return 1, statusErr
	}
	if statusCode != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(statusRaw, "Failed to read daemon status"))
		return 1, nil
	}

	var project contracts.ApiProjectSummary
	if err := json.Unmarshal(projRaw, &project); err != nil {
		return 1, err
	}
	var statusData contracts.ApiStatusResponse
	if err := json.Unmarshal(statusRaw, &statusData); err != nil {
		return 1, err
	}

	studioURL := fmt.Sprintf("http://localhost:%d/w/%s/", info.Port, url.PathEscape(project.Slug))
	homeURL := fmt.Sprintf("http://localhost:%d/", info.Port)
	daemonInstalled := statusData.Mode == contracts.HostRunModeService || statusData.Service.Installed

	if cmd.Flags.JSON {
		payload := openStudioJSON{
			Project: openStudioProjectJSON{
				Slug: project.Slug,
				Name: project.Name,
				Path: project.Path,
			},
			StudioURL:        studioURL,
			HomeURL:          homeURL,
			Mode:             statusData.Mode,
			DaemonInstalled:  daemonInstalled,
			ServiceSupported: statusData.Service.Supported,
		}
		return 0, writeJSON(deps.Stdout, payload)
	}

	fmt.Fprintf(deps.Stdout, "studio:  %s\n", studioURL)
	fmt.Fprintf(deps.Stdout, "project: %s (%s)\n", project.Name, project.Path)
	if daemonInstalled {
		fmt.Fprintf(deps.Stdout, "daemon:  installed (%s)\n", statusData.Service.Manager)
	} else {
		fmt.Fprintln(deps.Stdout, "daemon:  temporary (auto-start service not installed)")
		fmt.Fprintf(deps.Stdout, "home:    %s\n", homeURL)
		fmt.Fprintf(
			deps.Stdout,
			"tip:     install the auto-start daemon from Home so the next run is faster and babavoss stays on port %d\n",
			info.Port,
		)
	}
	return 0, nil
}

func runOpenSkillCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	req := contracts.ApiOpenTaskRequest{
		Skill:      cmd.Skill,
		TaskID:     cmd.Flags.ID,
		Headless:   cmd.Flags.Headless,
		ProjectDir: projectDir,
	}
	status, raw, err := apiRequest(ctx, client, info, http.MethodPost, "/__api/open", req)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to open %s", cmd.Skill)))
		return 1, nil
	}

	var data contracts.ApiOpenTaskResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(
		deps.Stdout,
		"%s  %s  [%s]  gen=%d  %s\n",
		data.TaskID,
		data.Skill,
		data.Runtime,
		data.Gen,
		data.StudioURL,
	)
	return 0, nil
}

func runCloseCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		"/__api/close",
		contracts.ApiCloseTaskRequest{TaskID: cmd.TaskID, ProjectDir: projectDir},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to close %s", cmd.TaskID)))
		return 1, nil
	}

	var data contracts.ApiCloseTaskResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(deps.Stdout, "closed %s (gen %d, saved=%t)\n", data.TaskID, data.Gen, data.Saved)
	return 0, nil
}

func runReloadCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		"/__api/reload",
		contracts.ApiReloadTaskRequest{TaskID: cmd.TaskID, ProjectDir: projectDir},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to reload %s", cmd.TaskID)))
		return 1, nil
	}

	var data contracts.ApiReloadTaskResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(deps.Stdout, "reloaded %s (%s, gen %d, sha=%s)\n", data.TaskID, data.Skill, data.Gen, data.BundleSha256)
	return 0, nil
}

func runSnapshotCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	path := fmt.Sprintf("/__api/tasks/%s/snapshots", url.PathEscape(cmd.TaskID))
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		path,
		contracts.ApiSaveSnapshotRequest{Label: cmd.Label, ProjectDir: projectDir},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to snapshot %s", cmd.TaskID)))
		return 1, nil
	}

	var data contracts.ApiSaveSnapshotResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	label := data.Snapshot.Label
	if label == "" {
		label = data.Snapshot.Title
	}
	if label != "" {
		fmt.Fprintf(deps.Stdout, "snapshot %s (%s, gen %d) — %s\n", data.Snapshot.ID, data.Skill, data.Snapshot.Gen, label)
	} else {
		fmt.Fprintf(deps.Stdout, "snapshot %s (%s, gen %d)\n", data.Snapshot.ID, data.Skill, data.Snapshot.Gen)
	}
	return 0, nil
}

func runSnapshotsCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	q := url.Values{}
	if projectDir != "" {
		q.Set("projectDir", projectDir)
	}
	path := fmt.Sprintf("/__api/tasks/%s/snapshots?%s", url.PathEscape(cmd.TaskID), q.Encode())
	status, raw, err := apiRequest(ctx, client, info, http.MethodGet, path, nil)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to list snapshots for %s", cmd.TaskID)))
		return 1, nil
	}

	var data contracts.ApiListSnapshotsResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	if len(data.Snapshots) == 0 {
		fmt.Fprintf(deps.Stdout, "no snapshots for %s (%s)\n", data.Skill, data.TaskID)
		return 0, nil
	}
	for _, s := range data.Snapshots {
		tag := "manual"
		if s.Auto {
			tag = "auto"
		}
		label := s.Label
		if label == "" {
			label = s.Title
		}
		if label != "" {
			fmt.Fprintf(deps.Stdout, "  %s  [%s]  gen=%d  %s  %s\n", s.ID, tag, s.Gen, s.CreatedAt, label)
		} else {
			fmt.Fprintf(deps.Stdout, "  %s  [%s]  gen=%d  %s\n", s.ID, tag, s.Gen, s.CreatedAt)
		}
	}
	return 0, nil
}

func runRestoreCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	path := fmt.Sprintf("/__api/tasks/%s/snapshots/%s/restore", url.PathEscape(cmd.TaskID), url.PathEscape(cmd.SnapshotID))
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		path,
		contracts.ApiRestoreSnapshotRequest{ProjectDir: projectDir},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to restore snapshot %s", cmd.SnapshotID)))
		return 1, nil
	}

	var data contracts.ApiRestoreSnapshotResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(deps.Stdout, "restored %s -> %s (%s, gen %d)\n", data.Restored.ID, data.TaskID, data.Skill, data.Gen)
	return 0, nil
}

func runResetCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	path := fmt.Sprintf("/__api/tasks/%s/reset", url.PathEscape(cmd.TaskID))
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		path,
		contracts.ApiResetTaskRequest{ProjectDir: projectDir},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to reset %s", cmd.TaskID)))
		return 1, nil
	}

	var data contracts.ApiResetTaskResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	if data.AutoSnapshot != nil {
		fmt.Fprintf(deps.Stdout, "reset %s (%s, gen %d, auto-snapshot=%s)\n", data.TaskID, data.Skill, data.Gen, data.AutoSnapshot.ID)
	} else {
		fmt.Fprintf(deps.Stdout, "reset %s (%s, gen %d)\n", data.TaskID, data.Skill, data.Gen)
	}
	return 0, nil
}

func runPermitCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		"/__api/permit",
		contracts.ApiPermitRequest{Skill: cmd.Skill, ProjectDir: projectDir},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to permit %s", cmd.Skill)))
		return 1, nil
	}

	var data contracts.ApiPermitResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	caps := capabilityNamesToStrings(data.Capabilities.DeclaredNames())
	fmt.Fprintf(deps.Stdout, "permitted %s (%s, bundleSha256=%s)\n", data.Skill, data.Mode, data.BundleSha256)
	if len(caps) > 0 {
		fmt.Fprintf(deps.Stdout, "capabilities: %s\n", strings.Join(caps, ", "))
	} else {
		fmt.Fprintln(deps.Stdout, "capabilities: (none)")
	}
	return 0, nil
}

func runRevokeCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	client *http.Client,
	deps Deps,
) (int, error) {
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		"/__api/revoke",
		contracts.ApiRevokeRequest{Skill: cmd.Skill},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to revoke %s", cmd.Skill)))
		return 1, nil
	}

	var data contracts.ApiRevokeResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(deps.Stdout, "revoked %s\n", data.Skill)
	return 0, nil
}

func runDiagnoseCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	client *http.Client,
	deps Deps,
) (int, error) {
	path := "/__api/diagnose"
	if cmd.TaskID != "" {
		q := url.Values{}
		q.Set("taskId", cmd.TaskID)
		path += "?" + q.Encode()
	}

	status, raw, err := apiRequest(ctx, client, info, http.MethodGet, path, nil)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to run diagnostics"))
		return 1, nil
	}

	var data contracts.ApiDiagnoseResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	scope := data.TaskID
	if scope == "" {
		scope = "all tasks"
	}
	fmt.Fprintf(deps.Stdout, "scope: %s\n", scope)
	fmt.Fprintln(deps.Stdout, core.FormatDiagnosticReport(data.Report))
	return 0, nil
}

// journalInviteLine asks for testimony on the outcome that completed a friction streak, and only then.
func journalInviteLine(res contracts.ApiActResponse) string {
	if !res.JournalInvite {
		return ""
	}
	return fmt.Sprintf(
		"\nThis keeps happening. If the skill misled you, tell its author in one line: baba %s journal \"<what you expected, what happened>\"",
		res.TaskID,
	)
}

func runJournalCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	if cmd.Text == "" {
		q := url.Values{}
		q.Set("projectDir", projectDir)
		if cmd.TaskID != "" {
			q.Set("target", cmd.TaskID)
		}
		status, raw, err := apiRequest(ctx, client, info, http.MethodGet, "/__api/journal?"+q.Encode(), nil)
		if err != nil {
			return 1, err
		}
		if status != http.StatusOK {
			fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to read the journal"))
			return 1, nil
		}
		if cmd.Flags.JSON {
			return 0, writeIndentedRawJSON(deps.Stdout, raw)
		}
		var data contracts.ApiJournalResponse
		if err := json.Unmarshal(raw, &data); err != nil {
			return 1, err
		}
		fmt.Fprintf(deps.Stdout, "journal: %s\n", data.File)
		fmt.Fprintln(deps.Stdout, core.FormatJournal(data.Entries))
		return 0, nil
	}

	status, raw, err := apiRequest(ctx, client, info, http.MethodPost, "/__api/journal", contracts.ApiJournalWriteRequest{
		Target:     cmd.TaskID,
		Text:       cmd.Text,
		ProjectDir: projectDir,
	})
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to write the journal entry"))
		return 1, nil
	}
	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}
	var data contracts.ApiJournalWriteResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}
	anchor := ""
	if data.Entry.After != nil {
		anchor = " (after " + core.FormatJournalAnchor(*data.Entry.After) + ")"
	}
	fmt.Fprintf(deps.Stdout, "journaled for %s%s -> %s\n", data.Entry.Skill, anchor, data.File)
	return 0, nil
}

func runViewCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		"/__api/view",
		contracts.ApiViewRequest{
			TaskID:     cmd.TaskID,
			Route:      cmd.Route,
			Full:       cmd.Flags.Full,
			ProjectDir: projectDir,
		},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to read %s", cmd.TaskID)))
		return 1, nil
	}

	var data contracts.ApiViewResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	label := fmt.Sprintf("%s (%s)", data.Skill, data.TaskID)
	fmt.Fprintln(deps.Stdout, core.FormatViewRead(label, data.Result, data.Notices))
	return 0, nil
}

func runActCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	if cmd.Flags.Gen == nil {
		fmt.Fprintf(deps.Stderr, "Missing --gen <N> for mutating action %q\n", cmd.TaskID+" "+cmd.Handle)
		return 1, nil
	}

	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		"/__api/act",
		contracts.ApiActRequest{
			TaskID:     cmd.TaskID,
			Handle:     cmd.Handle,
			Payload:    cmd.Payload,
			Gen:        *cmd.Flags.Gen,
			Route:      cmd.Route,
			ProjectDir: projectDir,
		},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK && status != http.StatusConflict && status != http.StatusUnprocessableEntity && hasAPIError(raw) {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to act on %s", cmd.TaskID)))
		return 1, nil
	}

	data, err := decodeActResponse(raw)
	if err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		if err := writeIndentedRawJSON(deps.Stdout, raw); err != nil {
			return 1, err
		}
		if data.OK {
			return 0, nil
		}
		if data.Status == http.StatusConflict {
			return 3, nil
		}
		return 2, nil
	}

	exitCode, text := formatActOutcome(data)
	fmt.Fprintln(deps.Stdout, text)
	return exitCode, nil
}

func runBatchCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.DaemonInfo,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		"/__api/batch",
		contracts.ApiBatchRequest{
			StartGen:   cmd.Flags.Gen,
			ProjectDir: projectDir,
			Steps:      cmd.Steps,
		},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK && status != http.StatusConflict && status != http.StatusUnprocessableEntity && hasAPIError(raw) {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to execute batch"))
		return 1, nil
	}

	data, err := decodeBatchResponse(raw)
	if err != nil {
		return 1, err
	}

	exitCode := batchExitCode(data)
	if cmd.Flags.JSON {
		if err := writeIndentedRawJSON(deps.Stdout, raw); err != nil {
			return 1, err
		}
		return exitCode, nil
	}

	if noticeText := core.FormatNotices(data.Notices); noticeText != "" {
		fmt.Fprintln(deps.Stdout, noticeText)
	}
	for _, r := range data.Results {
		if r.Step.Kind == "view" && r.View != nil {
			fmt.Fprintf(deps.Stdout, "[step %d] %s\n", r.Index+1, core.FormatViewRead(r.Step.TaskID, *r.View, nil))
		} else if r.Act != nil {
			_, text := formatActOutcome(*r.Act)
			fmt.Fprintf(deps.Stdout, "[step %d] %s\n", r.Index+1, text)
		} else if r.Error != nil {
			fmt.Fprintf(deps.Stdout, "[step %d] error (%s): %s\n", r.Index+1, r.Error.Code, r.Error.Message)
		}
	}

	return exitCode, nil
}
