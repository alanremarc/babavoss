// The baba command: it starts the voss when none runs, asks its HTTP API, and prints the answers.
package cli

import (
	"bytes"
	"cmp"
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
const DefaultVersion = "0.95.0-dev"

const (
	vossStartTimeout    = 8 * time.Second
	vossPollInterval    = 40 * time.Millisecond
	vossRestartPoll     = 120 * time.Millisecond
	vossProbeTimeout    = 2 * time.Second
	apiRequestTimeout   = 60 * time.Second
	serviceShutdownPoll = 50 * time.Millisecond
	serviceShutdownMax  = 40
)

// Deps is what Run needs from its process: streams, version, folders, and how to run the voss itself.
type Deps struct {
	Stdout            io.Writer
	Stderr            io.Writer
	Version           string
	WorkingDir        func() (string, error)
	Executable        func() (string, error)
	RunForegroundVoss func(ctx context.Context, dataDir, homeDir string, port *int) error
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

func resolveHomeDir(override string, workingDir func() (string, error)) (string, error) {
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
	Error *contracts.HostErrorShape `json:"error,omitempty"`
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
	info *contracts.VossInfo,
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

func readRunningVoss(ctx context.Context, dataDir string) *contracts.VossInfo {
	paths := stores.ResolveDataDir(dataDir)
	info, err := stores.ReadVossInfo(paths)
	if err != nil || info == nil || info.Port <= 0 {
		return nil
	}

	probeCtx, cancel := context.WithTimeout(ctx, vossProbeTimeout)
	defer cancel()

	client := newHTTPClient(vossProbeTimeout)
	status, _, err := apiRequest(probeCtx, client, info, http.MethodGet, "/__api/ping", nil)
	if err != nil || status < 200 || status >= 300 {
		return nil
	}
	return info
}

func waitForVoss(ctx context.Context, dataDir string, timeout time.Duration) (*contracts.VossInfo, error) {
	deadline := time.Now().Add(timeout)
	for {
		if running := readRunningVoss(ctx, dataDir); running != nil {
			return running, nil
		}
		if time.Now().After(deadline) {
			return nil, fmt.Errorf("Timed out waiting for the voss in %s to start", dataDir)
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(vossPollInterval):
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

func startVossBackground(
	ctx context.Context,
	flags CommonCliFlags,
	dataDir string,
	homeDir string,
	deps Deps,
) (*contracts.VossInfo, error) {
	if existing := readRunningVoss(ctx, dataDir); existing != nil {
		return existing, nil
	}

	exe, err := deps.Executable()
	if err != nil {
		return nil, fmt.Errorf("resolve executable: %w", err)
	}

	args := []string{
		"voss", "start", "--foreground",
		"--data", dataDir,
		"--home", homeDir,
	}
	overrides := map[string]string{
		"BABAVOSS_DATA": dataDir,
	}
	if flags.Port != nil {
		portStr := strconv.Itoa(*flags.Port)
		args = append(args, "--port", portStr)
		overrides["BABAVOSS_PORT"] = portStr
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

	return waitForVoss(ctx, dataDir, vossStartTimeout)
}

func printHelp(w io.Writer) {
	fmt.Fprintln(w, `baba — opens, reads, and changes the babas of this computer

Usage:
  baba open                                          Open Baba Studio on this home
  baba open <skill> [--id <babaId>]                  Create a baba, or wake the one with this babaId
  baba list [--all]                                  List open babas (add --all for every saved one)
  baba skills                                        List the skills that have a blueprint
  baba <babaId> [route] [--full]                     Read a baba: what changed since your last read
  baba <babaId> [route] <action> [k=v] --gen N       Run an action on the state you read at gen N
  baba -e "<expr>" -e "<expr>" [--gen N]             Read and act in several steps, one after another
  baba close <babaId>                                Save a baba and put it to sleep
  baba reload <babaId>                               Save a baba and start it again from its blueprint's newest code
  baba reset <babaId>                                Give a baba a clean state
  baba undo <babaId>                                 Undo the last reset of a baba
  baba rename <babaId> "<name>"                      Name a baba ("" brings back the name from its birth)
  baba avatar <babaId> [file.svg]                    Draw a baba a new avatar, or give it a square SVG
  baba diagnose [babaId]                             Report friction from the audit log
  baba <babaId|skill> journal "<what went wrong>"    Tell the author of any skill what misled you
  baba [babaId|skill] journal                        Read the home journal, shared by its worktrees
  baba voss start|stop|status|restart [--port N]     Manage the running voss (add --foreground)
  baba service [status|install|remove]               Start the voss at every login, or stop doing so

A <babaId> may be the baba's address instead: name, home/name, or voss/home/name (`+"`baba list`"+` shows it).

Flags:
  --id <babaId>      The babaId to create or wake
  --all              Also list saved babas that are closed
  --gen <N>          The gen you read. An older one gets 409 and the changes since, and does not run
  --full             Read the whole view instead of what changed
  --json             Print the answer as JSON
  --data <dir>       Data folder (BABAVOSS_DATA, default ~/.babavoss)
  --port <N>         Port of the voss (BABAVOSS_PORT, default 7777, 0 for any free one)
  --home <dir>       Act from another home (default: the current folder)
  -v, --version      Print version
  -h, --help         Show this help`)
}

type rawApiActResponse struct {
	OK          bool                   `json:"ok"`
	Status      int                    `json:"status"`
	BabaID      string                 `json:"babaId"`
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
	Notices     []contracts.BabaNotice `json:"notices"`
	Waiting     *contracts.HeldCall    `json:"waiting,omitempty"`
	Invite      bool                   `json:"journalInvite,omitempty"`
}

func (r rawApiActResponse) toContract() (contracts.ApiActResponse, error) {
	out := contracts.ApiActResponse{
		OK:          r.OK,
		Status:      r.Status,
		BabaID:      r.BabaID,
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
		Waiting:     r.Waiting,

		JournalInvite: r.Invite,
	}

	trimmed := bytes.TrimSpace(r.ViewRaw)
	if len(trimmed) > 0 && !bytes.Equal(trimmed, []byte("null")) {
		if r.Status == 409 {
			var view contracts.BabaView
			if err := json.Unmarshal(trimmed, &view); err != nil {
				return contracts.ApiActResponse{}, err
			}
			out.ConflictView = &view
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
	Index  int                       `json:"index"`
	Step   contracts.ApiBatchStep    `json:"step"`
	OK     bool                      `json:"ok"`
	Status int                       `json:"status"`
	Gen    *int                      `json:"gen,omitempty"`
	View   *contracts.ViewReadResult `json:"view,omitempty"`
	Act    *rawApiActResponse        `json:"act,omitempty"`
	Error  *contracts.HostErrorShape `json:"error,omitempty"`
}

type rawApiBatchResponse struct {
	OK      bool                    `json:"ok"`
	Notices []contracts.BabaNotice  `json:"notices"`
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

// exitWaiting means the operation has not finished: a host call waits for the person's answer.
const exitWaiting = 4

func formatActOutcome(res contracts.ApiActResponse) (int, string) {
	noticeLine := core.FormatNotices(res.Notices)
	prefix := ""
	if noticeLine != "" {
		prefix = noticeLine + "\n"
	}
	label := fmt.Sprintf("%s (%s)", res.Skill, res.BabaID)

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

	if res.Status == http.StatusAccepted && res.Waiting != nil {
		return exitWaiting, fmt.Sprintf(
			"%s202 Waiting %s (gen %d): %s\n  do not repeat the act: it continues once they answer, and your next baba command reports how it ended",
			prefix, label, res.Gen, core.FormatHeldCall(*res.Waiting),
		)
	}

	if res.Status == 422 {
		return 2, fmt.Sprintf("%s422 Refused %s (gen %d): %s", prefix, label, res.Gen, res.Reason) + journalInviteLine(res)
	}

	lines := []string{
		fmt.Sprintf("%s409 Conflict %s: expected gen %d, current gen %d", prefix, label, res.ExpectedGen, res.CurrentGen),
	}
	if res.Diff != nil && !res.Diff.Empty {
		lines = append(lines, core.FormatViewDiff(label, res.ExpectedGen, res.CurrentGen, *res.Diff))
	} else if res.ConflictView != nil {
		lines = append(lines, core.FormatView(label, res.CurrentGen, *res.ConflictView))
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
		if r.Status == http.StatusAccepted {
			return exitWaiting
		}
	}
	return 2
}

// declaredWords lists which kinds of paths a blueprint declares.
func declaredWords(paths contracts.DeclaredPaths) []string {
	words := make([]string, 0, 3)
	for _, kind := range []struct {
		word  string
		globs []string
	}{{"read", paths.Read}, {"write", paths.Write}, {"watch", paths.Watch}} {
		if len(kind.globs) > 0 {
			words = append(words, kind.word)
		}
	}
	return words
}

type vossRunningStatusJSON struct {
	Running bool `json:"running"`
	contracts.ApiStatusResponse
}

type openStudioHomeJSON struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
	Path string `json:"path"`
}

type openStudioJSON struct {
	Home             openStudioHomeJSON    `json:"home"`
	StudioURL        string                `json:"studioUrl"`
	VossURL          string                `json:"vossUrl"`
	Mode             contracts.VossRunMode `json:"mode"`
	ServiceInstalled bool                  `json:"serviceInstalled"`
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

	dataDir := stores.ResolveDataDir(cmd.Flags.DataDir).Root

	homeDir, err := resolveHomeDir(cmd.Flags.HomeDir, deps.WorkingDir)
	if err != nil {
		return 1, err
	}

	client := newHTTPClient(apiRequestTimeout)

	if cmd.Kind == CommandService {
		return runServiceCommand(ctx, cmd, dataDir, homeDir, client, deps)
	}

	if cmd.Kind == CommandVoss {
		return runVossCommand(ctx, cmd, dataDir, homeDir, client, deps)
	}

	info, err := startVossBackground(ctx, cmd.Flags, dataDir, homeDir, deps)
	if err != nil {
		return 1, err
	}

	if err := findAddressed(ctx, client, info, homeDir, &cmd); err != nil {
		fmt.Fprintln(deps.Stderr, err.Error())
		return 1, nil
	}

	switch cmd.Kind {
	case CommandSkills:
		return runSkillsCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandList:
		return runListCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandOpen:
		if cmd.Skill == "" {
			return runOpenStudioCommand(ctx, cmd, info, homeDir, client, deps)
		}
		return runOpenSkillCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandClose:
		return runCloseCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandReload:
		return runReloadCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandUndo:
		return runUndoCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandReset:
		return runResetCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandRename:
		return runRenameCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandAvatar:
		return runAvatarCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandDiagnose:
		return runDiagnoseCommand(ctx, cmd, info, client, deps)
	case CommandJournal:
		return runJournalCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandView:
		return runViewCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandAct:
		return runActCommand(ctx, cmd, info, homeDir, client, deps)
	case CommandBatch:
		return runBatchCommand(ctx, cmd, info, homeDir, client, deps)
	default:
		return 1, fmt.Errorf("Unsupported command: %s", cmd.Kind)
	}
}

// findAddressed puts a babaId in place of every address the command names, such as "foru" or "cl/foru".
func findAddressed(ctx context.Context, client *http.Client, info *contracts.VossInfo, homeDir string, cmd *ParsedCliCommand) error {
	switch cmd.Kind {
	case CommandClose, CommandReload, CommandUndo, CommandReset, CommandRename, CommandAvatar, CommandDiagnose, CommandJournal, CommandView, CommandAct:
		id, err := babaAt(ctx, client, info, homeDir, cmd.BabaID)
		if err != nil {
			return err
		}
		cmd.BabaID = id
	case CommandBatch:
		found := make(map[string]string, len(cmd.Steps))
		for i, step := range cmd.Steps {
			id, asked := found[step.BabaID]
			if !asked {
				var err error
				if id, err = babaAt(ctx, client, info, homeDir, step.BabaID); err != nil {
					return err
				}
				found[step.BabaID] = id
			}
			cmd.Steps[i].BabaID = id
		}
	}
	return nil
}

// babaAt asks the voss which baba an address names. A single word that names none may be a skill,
// so it comes back as it is.
func babaAt(ctx context.Context, client *http.Client, info *contracts.VossInfo, homeDir, target string) (string, error) {
	if strings.TrimSpace(target) == "" {
		return target, nil
	}
	query := url.Values{"target": {target}, "homeDir": {homeDir}}
	status, raw, err := apiRequest(ctx, client, info, http.MethodGet, "/__api/address?"+query.Encode(), nil)
	if err != nil {
		return "", err
	}
	if status != http.StatusOK {
		return "", errors.New(extractAPIError(raw, fmt.Sprintf("No baba at %q", target)))
	}
	var res contracts.ApiAddressResponse
	if err := json.Unmarshal(raw, &res); err != nil {
		return "", err
	}
	return cmp.Or(res.BabaID, target), nil
}

func runServiceCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	dataDir string,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	port := stores.ResolveVossPort(cmd.Flags.Port)
	running := readRunningVoss(ctx, dataDir)
	servicePort := port
	if running != nil {
		servicePort = running.Port
	}

	exe, err := deps.Executable()
	if err != nil {
		return 1, fmt.Errorf("resolve executable: %w", err)
	}

	manager := service.NewManager(service.Options{
		Executable: exe,
		Args:       []string{"voss", "start", "--foreground"},
		DataDir:    dataDir,
		Port:       servicePort,
		HomeDir:    homeDir,
		BeforeStart: func() error {
			if running == nil {
				return nil
			}
			_, _, _ = apiRequest(ctx, client, running, http.MethodPost, "/__api/shutdown", nil)
			for range serviceShutdownMax {
				if readRunningVoss(ctx, dataDir) == nil {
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
			fmt.Fprintln(deps.Stdout, "service: unsupported on this platform (use `baba voss start`)")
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
		fmt.Fprintf(deps.Stdout, "the voss starts at every login via %s\n", installed.Service.Manager)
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

func runVossCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	dataDir string,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	switch cmd.Subcommand {
	case "status":
		running := readRunningVoss(ctx, dataDir)
		if running == nil {
			if cmd.Flags.JSON {
				if err := writeJSON(deps.Stdout, map[string]any{"running": false, "dataDir": dataDir}); err != nil {
					return 1, err
				}
			} else {
				fmt.Fprintf(deps.Stdout, "voss: stopped (data=%s)\n", dataDir)
			}
			return 1, nil
		}

		status, raw, err := apiRequest(ctx, client, running, http.MethodGet, "/__api/status", nil)
		if err != nil {
			return 1, err
		}
		if status != http.StatusOK {
			fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to read voss status"))
			return 1, nil
		}

		var data contracts.ApiStatusResponse
		if err := json.Unmarshal(raw, &data); err != nil {
			return 1, err
		}

		if cmd.Flags.JSON {
			if err := writeJSON(deps.Stdout, vossRunningStatusJSON{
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
			"voss: running http://localhost:%d/ mode=%s pid=%d rss=%.1fMB cpu=%s%%\n",
			data.Port,
			data.Mode,
			data.PID,
			rssMb,
			cpuStr,
		)
		return 0, nil

	case "restart":
		running := readRunningVoss(ctx, dataDir)
		if running == nil {
			info, err := startVossBackground(ctx, cmd.Flags, dataDir, homeDir, deps)
			if err != nil {
				return 1, err
			}
			if cmd.Flags.JSON {
				if err := writeJSON(deps.Stdout, info); err != nil {
					return 1, err
				}
			} else {
				fmt.Fprintf(deps.Stdout, "voss: started http://localhost:%d/ (pid=%d)\n", info.Port, info.PID)
			}
			return 0, nil
		}

		status, raw, err := apiRequest(ctx, client, running, http.MethodPost, "/__api/restart", nil)
		if err != nil {
			return 1, err
		}
		if status != http.StatusOK {
			fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to restart voss"))
			return 1, nil
		}

		deadline := time.Now().Add(vossStartTimeout)
		for time.Now().Before(deadline) {
			select {
			case <-ctx.Done():
				return 1, ctx.Err()
			case <-time.After(vossRestartPoll):
			}
			fresh := readRunningVoss(ctx, dataDir)
			if fresh != nil && fresh.PID != running.PID {
				if cmd.Flags.JSON {
					if err := writeJSON(deps.Stdout, fresh); err != nil {
						return 1, err
					}
				} else {
					fmt.Fprintf(deps.Stdout, "voss: restarted http://localhost:%d/ (pid=%d)\n", fresh.Port, fresh.PID)
				}
				return 0, nil
			}
		}

		fmt.Fprintln(deps.Stdout, "voss: restart triggered")
		return 0, nil

	case "stop":
		paths := stores.ResolveDataDir(dataDir)
		info, _ := stores.ReadVossInfo(paths)
		running := readRunningVoss(ctx, dataDir)
		if running != nil {
			_, _, _ = apiRequest(ctx, client, running, http.MethodPost, "/__api/shutdown", nil)
			if !waitProcessExit(running.PID, 2*time.Second) {
				_ = terminateProcess(running.PID, 2*time.Second)
				_ = stores.RemoveVossInfo(paths)
			}
			fmt.Fprintf(deps.Stdout, "voss: stopped (pid=%d)\n", running.PID)
			return 0, nil
		}

		if info != nil && info.PID > 0 && isProcessAlive(info.PID) {
			if err := terminateProcess(info.PID, 2*time.Second); err != nil {
				return 1, err
			}
			_ = stores.RemoveVossInfo(paths)
			fmt.Fprintf(deps.Stdout, "voss: stopped (pid=%d)\n", info.PID)
			return 0, nil
		}

		if info != nil {
			_ = stores.RemoveVossInfo(paths)
		}
		fmt.Fprintln(deps.Stdout, "voss: already stopped")
		return 0, nil

	default: // start
		if cmd.Foreground {
			if deps.RunForegroundVoss == nil {
				return 1, errors.New("foreground voss runner is not configured")
			}
			if err := deps.RunForegroundVoss(ctx, dataDir, homeDir, cmd.Flags.Port); err != nil {
				return 1, err
			}
			return 0, nil
		}

		info, err := startVossBackground(ctx, cmd.Flags, dataDir, homeDir, deps)
		if err != nil {
			return 1, err
		}
		if cmd.Flags.JSON {
			if err := writeJSON(deps.Stdout, info); err != nil {
				return 1, err
			}
		} else {
			fmt.Fprintf(deps.Stdout, "voss: started http://localhost:%d/ (pid=%d)\n", info.Port, info.PID)
		}
		return 0, nil
	}
}

func runSkillsCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	q := url.Values{}
	q.Set("homeDir", homeDir)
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
		note := ""
		if s.BundleSha256 == "" {
			note = "  not built"
		}
		fmt.Fprintf(deps.Stdout, "  %s  %s  paths=[%s]%s\n", s.Name, kind, strings.Join(declaredWords(s.Paths), ","), note)
	}
	return 0, nil
}

func runListCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	path := "/__api/babas?homeDir=" + url.QueryEscape(homeDir)
	if cmd.Flags.All {
		path += "&all=1"
	}
	status, raw, err := apiRequest(ctx, client, info, http.MethodGet, path, nil)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, "Failed to list babas"))
		return 1, nil
	}

	var data contracts.ApiBabasResponse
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
	if len(data.Babas) == 0 {
		fmt.Fprintln(deps.Stdout, "  (no open babas — open one in Baba Studio or run `baba open <skill>`)")
		return 0, nil
	}
	for _, p := range data.Babas {
		fmt.Fprintf(
			deps.Stdout,
			"  %s  %s  [%s]  gen=%d  %s  %s\n",
			p.BabaID,
			p.Skill,
			p.Status,
			p.Gen,
			p.Route,
			p.StudioURL,
		)
		for _, line := range describeBaba(p, time.Now()) {
			fmt.Fprintf(deps.Stdout, "      %s\n", line)
		}
	}
	return 0, nil
}

// describeBaba says what a list row cannot: what the baba is called, who changed it last, and what keeps it from running or updating.
func describeBaba(p contracts.ApiBabaSummary, now time.Time) []string {
	parts := make([]string, 0, 3)
	if p.Name != "" {
		parts = append(parts, p.Name)
	}
	if p.Address != "" {
		parts = append(parts, "at "+p.Address)
	}
	if p.Title != "" {
		parts = append(parts, strconv.Quote(p.Title))
	}
	if c := p.Change; c != nil {
		change := fmt.Sprintf("last change: %s by %s", c.Action, c.By)
		if at, err := time.Parse(time.RFC3339, c.At); err == nil {
			change += ", " + formatAge(now.Sub(at))
		}
		if summary := strings.Join(strings.Fields(c.Summary), " "); summary != "" {
			change += " (" + summary + ")"
		}
		parts = append(parts, change)
	}
	lines := make([]string, 0, 3)
	if len(parts) > 0 {
		lines = append(lines, strings.Join(parts, "  "))
	}
	if p.RunsElsewhere {
		lines = append(lines, "runs in another voss on this computer")
	}
	if p.UpdateFailed != "" {
		lines = append(lines, "Runs its old code. "+p.UpdateFailed)
	}
	return lines
}

func formatAge(age time.Duration) string {
	switch {
	case age < time.Minute:
		return "just now"
	case age < time.Hour:
		return fmt.Sprintf("%dm ago", int(age.Minutes()))
	case age < 48*time.Hour:
		return fmt.Sprintf("%dh ago", int(age.Hours()))
	default:
		return fmt.Sprintf("%dd ago", int(age.Hours()/24))
	}
}

func runOpenStudioCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	var (
		homeStatus int
		homeRaw    []byte
		homeErr    error
		statusCode int
		statusRaw  []byte
		statusErr  error
		wg         sync.WaitGroup
	)

	wg.Add(2)
	go func() {
		defer wg.Done()
		homeStatus, homeRaw, homeErr = apiRequest(
			ctx,
			client,
			info,
			http.MethodPost,
			"/__api/homes",
			contracts.ApiAddHomeRequest{Path: homeDir},
		)
	}()
	go func() {
		defer wg.Done()
		statusCode, statusRaw, statusErr = apiRequest(ctx, client, info, http.MethodGet, "/__api/status", nil)
	}()
	wg.Wait()

	if homeErr != nil {
		return 1, homeErr
	}
	if homeStatus != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(homeRaw, fmt.Sprintf("Failed to add home %s", homeDir)))
		return 1, nil
	}
	if statusErr != nil {
		return 1, statusErr
	}
	if statusCode != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(statusRaw, "Failed to read voss status"))
		return 1, nil
	}

	var home contracts.ApiHomeSummary
	if err := json.Unmarshal(homeRaw, &home); err != nil {
		return 1, err
	}
	var statusData contracts.ApiStatusResponse
	if err := json.Unmarshal(statusRaw, &statusData); err != nil {
		return 1, err
	}

	studioURL := fmt.Sprintf("http://localhost:%d/%s", info.Port, url.PathEscape(home.Slug))
	vossURL := fmt.Sprintf("http://localhost:%d/", info.Port)
	serviceInstalled := statusData.Mode == contracts.VossRunModeService || statusData.Service.Installed

	if cmd.Flags.JSON {
		payload := openStudioJSON{
			Home: openStudioHomeJSON{
				Slug: home.Slug,
				Name: home.Name,
				Path: home.Path,
			},
			StudioURL:        studioURL,
			VossURL:          vossURL,
			Mode:             statusData.Mode,
			ServiceInstalled: serviceInstalled,
			ServiceSupported: statusData.Service.Supported,
		}
		return 0, writeJSON(deps.Stdout, payload)
	}

	fmt.Fprintf(deps.Stdout, "studio:  %s\n", studioURL)
	fmt.Fprintf(deps.Stdout, "home:    %s (%s)\n", home.Name, home.Path)
	if serviceInstalled {
		fmt.Fprintf(deps.Stdout, "voss:    installed (%s)\n", statusData.Service.Manager)
	} else {
		fmt.Fprintln(deps.Stdout, "voss:    temporary (it does not start at login)")
		fmt.Fprintf(deps.Stdout, "homes:   %s\n", vossURL)
		fmt.Fprintf(
			deps.Stdout,
			"tip:     let the voss start at login from Settings, so it is always there on port %d\n",
			info.Port,
		)
	}
	return 0, nil
}

func runOpenSkillCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	req := contracts.ApiOpenBabaRequest{
		Skill:   cmd.Skill,
		BabaID:  cmd.Flags.ID,
		HomeDir: homeDir,
	}
	status, raw, err := apiRequest(ctx, client, info, http.MethodPost, "/__api/babas", req)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to open %s", cmd.Skill)))
		return 1, nil
	}

	var data contracts.ApiOpenBabaResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(
		deps.Stdout,
		"%s  %s  [%s]  gen=%d  %s\n",
		data.BabaID,
		data.Skill,
		data.Status,
		data.Gen,
		data.StudioURL,
	)
	if data.Name != "" {
		fmt.Fprintf(deps.Stdout, "name: %s\n", data.Name)
	}
	return 0, nil
}

func runCloseCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		fmt.Sprintf("/__api/babas/%s/close", url.PathEscape(cmd.BabaID)),
		contracts.ApiHomeRequest{HomeDir: homeDir},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to close %s", cmd.BabaID)))
		return 1, nil
	}

	var data contracts.ApiCloseBabaResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(deps.Stdout, "closed %s (gen %d, saved=%t)\n", data.BabaID, data.Gen, data.Saved)
	return 0, nil
}

func runReloadCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		fmt.Sprintf("/__api/babas/%s/reload", url.PathEscape(cmd.BabaID)),
		contracts.ApiHomeRequest{HomeDir: homeDir},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to reload %s", cmd.BabaID)))
		return 1, nil
	}

	var data contracts.ApiReloadBabaResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(deps.Stdout, "reloaded %s (%s, gen %d, sha=%s)\n", data.BabaID, data.Skill, data.Gen, data.BundleSha256)
	if data.UpdateFailed != "" {
		fmt.Fprintln(deps.Stdout, "Runs its old code. "+data.UpdateFailed)
	}
	return 0, nil
}

func runRenameCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	path := fmt.Sprintf("/__api/babas/%s/rename", url.PathEscape(cmd.BabaID))
	status, raw, err := apiRequest(ctx, client, info, http.MethodPost, path, contracts.ApiRenameBabaRequest{Name: cmd.Text, HomeDir: homeDir})
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to rename %s", cmd.BabaID)))
		return 1, nil
	}

	var data contracts.ApiRenameBabaResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(deps.Stdout, "renamed %s to %q\n", data.BabaID, data.Name)
	return 0, nil
}

func runAvatarCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	req := contracts.ApiAvatarBabaRequest{HomeDir: homeDir}
	if cmd.Text != "" {
		svg, err := os.ReadFile(cmd.Text)
		if err != nil {
			fmt.Fprintln(deps.Stderr, err)
			return 1, nil
		}
		if req.SVG = string(svg); strings.TrimSpace(req.SVG) == "" {
			fmt.Fprintf(deps.Stderr, "%s is empty\n", cmd.Text)
			return 1, nil
		}
	}
	status, raw, err := apiRequest(ctx, client, info, http.MethodPost, fmt.Sprintf("/__api/babas/%s/avatar", url.PathEscape(cmd.BabaID)), req)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to change the avatar of %s", cmd.BabaID)))
		return 1, nil
	}
	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}
	var data contracts.ApiAvatarBabaResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}
	fmt.Fprintf(deps.Stdout, "%s (%s) has a new avatar\n", data.Name, data.BabaID)
	if data.Problem != "" {
		fmt.Fprintln(deps.Stdout, "note:", data.Problem)
	}
	return 0, nil
}

func runResetCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	path := fmt.Sprintf("/__api/babas/%s/reset", url.PathEscape(cmd.BabaID))
	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		path,
		contracts.ApiHomeRequest{HomeDir: homeDir},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to reset %s", cmd.BabaID)))
		return 1, nil
	}

	var data contracts.ApiResetBabaResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(deps.Stdout, "reset %s (%s, gen %d)\n", data.BabaID, data.Skill, data.Gen)
	if data.CanUndo {
		fmt.Fprintf(deps.Stdout, "undo: baba undo %s\n", data.BabaID)
	}
	return 0, nil
}

func runUndoCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	path := fmt.Sprintf("/__api/babas/%s/undo", url.PathEscape(cmd.BabaID))
	status, raw, err := apiRequest(ctx, client, info, http.MethodPost, path, contracts.ApiHomeRequest{HomeDir: homeDir})
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to undo the reset of %s", cmd.BabaID)))
		return 1, nil
	}

	var data contracts.ApiUndoResetResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	fmt.Fprintf(deps.Stdout, "undid the reset of %s (%s, gen %d)\n", data.BabaID, data.Skill, data.Gen)
	if data.CanUndo {
		fmt.Fprintf(deps.Stdout, "work done since the reset is kept: baba undo %s returns to it\n", data.BabaID)
	}
	return 0, nil
}

func runDiagnoseCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	client *http.Client,
	deps Deps,
) (int, error) {
	path := "/__api/diagnose"
	if cmd.BabaID != "" {
		q := url.Values{}
		q.Set("babaId", cmd.BabaID)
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

	scope := data.BabaID
	if scope == "" {
		scope = "all babas"
	}
	fmt.Fprintf(deps.Stdout, "scope: %s\n", scope)
	fmt.Fprintln(deps.Stdout, core.FormatDiagnosticReport(data.Report))
	return 0, nil
}

// agentSession names the agent session running this command, so a journal entry can be traced to its transcript.
func agentSession(getenv func(string) string) string {
	for _, harness := range [][2]string{
		{"claude", "CLAUDE_CODE_SESSION_ID"},
		{"codex", "CODEX_THREAD_ID"},
		{"t3", "T3CODE_THREAD_ID"},
	} {
		if id := strings.TrimSpace(getenv(harness[1])); id != "" {
			return harness[0] + ":" + id
		}
	}
	return ""
}

// journalInviteLine asks for testimony on the outcome that completed a friction streak, and only then.
func journalInviteLine(res contracts.ApiActResponse) string {
	if !res.JournalInvite {
		return ""
	}
	return fmt.Sprintf(
		"\nThis keeps happening. If the skill misled you, tell its author in one line: baba %s journal \"<what you expected, what happened>\"",
		res.BabaID,
	)
}

func runJournalCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	if cmd.Text == "" {
		q := url.Values{}
		q.Set("homeDir", homeDir)
		if cmd.BabaID != "" {
			q.Set("target", cmd.BabaID)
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
		Target:  cmd.BabaID,
		Text:    cmd.Text,
		HomeDir: homeDir,
		Session: agentSession(os.Getenv),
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
	info *contracts.VossInfo,
	homeDir string,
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
			BabaID:  cmd.BabaID,
			Route:   cmd.Route,
			Full:    cmd.Flags.Full,
			HomeDir: homeDir,
		},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to read %s", cmd.BabaID)))
		if status == http.StatusAccepted {
			return exitWaiting, nil
		}
		return 1, nil
	}

	var data contracts.ApiViewResponse
	if err := json.Unmarshal(raw, &data); err != nil {
		return 1, err
	}

	if cmd.Flags.JSON {
		return 0, writeIndentedRawJSON(deps.Stdout, raw)
	}

	label := fmt.Sprintf("%s (%s)", data.Skill, data.BabaID)
	fmt.Fprintln(deps.Stdout, core.FormatViewRead(label, data.Result, data.Notices))
	for _, call := range data.Waiting {
		fmt.Fprintf(deps.Stdout, "waiting: %s\n", core.FormatHeldCall(call))
	}
	return 0, nil
}

func runActCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	info *contracts.VossInfo,
	homeDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	if cmd.Flags.Gen == nil {
		fmt.Fprintf(deps.Stderr, "Missing --gen <N> for mutating action %q\n", cmd.BabaID+" "+cmd.Action)
		return 1, nil
	}

	status, raw, err := apiRequest(
		ctx,
		client,
		info,
		http.MethodPost,
		"/__api/act",
		contracts.ApiActRequest{
			BabaID:  cmd.BabaID,
			Action:  cmd.Action,
			Payload: cmd.Payload,
			Gen:     *cmd.Flags.Gen,
			Route:   cmd.Route,
			HomeDir: homeDir,
		},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK && status != http.StatusAccepted && status != http.StatusConflict && status != http.StatusUnprocessableEntity && hasAPIError(raw) {
		fmt.Fprintln(deps.Stderr, extractAPIError(raw, fmt.Sprintf("Failed to act on %s", cmd.BabaID)))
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
		if data.Status == http.StatusAccepted {
			return exitWaiting, nil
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
	info *contracts.VossInfo,
	homeDir string,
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
			StartGen: cmd.Flags.Gen,
			HomeDir:  homeDir,
			Steps:    cmd.Steps,
		},
	)
	if err != nil {
		return 1, err
	}
	if status != http.StatusOK && status != http.StatusAccepted && status != http.StatusConflict && status != http.StatusUnprocessableEntity && hasAPIError(raw) {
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
			fmt.Fprintf(deps.Stdout, "[step %d] %s\n", r.Index+1, core.FormatViewRead(r.Step.BabaID, *r.View, nil))
		} else if r.Act != nil {
			_, text := formatActOutcome(*r.Act)
			fmt.Fprintf(deps.Stdout, "[step %d] %s\n", r.Index+1, text)
		} else if r.Error != nil {
			fmt.Fprintf(deps.Stdout, "[step %d] error (%s): %s\n", r.Index+1, r.Error.Code, r.Error.Message)
		}
	}

	return exitCode, nil
}
