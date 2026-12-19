// Unit and HTTP-mocked integration tests for backend/internal/cli argument parsing and command execution.
package cli

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func intPtr(v int) *int {
	return &v
}

// --- Parser unit tests and Go CLI integration tests ---

func TestTokenizeExpressionAndPayloadTokens(t *testing.T) {
	gotTokens := TokenizeExpression(`p-a1 add title="Hello World" pinned=true count=3`)
	wantTokens := []string{"p-a1", "add", "title=Hello World", "pinned=true", "count=3"}
	if !reflect.DeepEqual(gotTokens, wantTokens) {
		t.Fatalf("TokenizeExpression mismatch:\ngot:  %#v\nwant: %#v", gotTokens, wantTokens)
	}

	gotEscaped := TokenizeExpression(`p-a1 add text="say \"hi\"" note='a\b c'`)
	wantEscaped := []string{"p-a1", "add", `text=say "hi"`, `note=a\b c`}
	if !reflect.DeepEqual(gotEscaped, wantEscaped) {
		t.Fatalf("TokenizeExpression escape/quote mismatch:\ngot:  %#v\nwant: %#v", gotEscaped, wantEscaped)
	}

	kvPayload, err := ParsePayloadTokens([]string{"title=Hello", "count=2", "done=false", "meta=null"})
	if err != nil {
		t.Fatalf("ParsePayloadTokens k=v error: %v", err)
	}
	wantKV := map[string]any{
		"title": "Hello",
		"count": float64(2),
		"done":  false,
		"meta":  nil,
	}
	if !reflect.DeepEqual(kvPayload, wantKV) {
		t.Fatalf("ParsePayloadTokens k=v mismatch:\ngot:  %#v\nwant: %#v", kvPayload, wantKV)
	}

	jsonPayload, err := ParsePayloadTokens([]string{`{"title":"JSON Note","tags":["a","b"]}`})
	if err != nil {
		t.Fatalf("ParsePayloadTokens JSON error: %v", err)
	}
	wantJSON := map[string]any{
		"title": "JSON Note",
		"tags":  []any{"a", "b"},
	}
	if !reflect.DeepEqual(jsonPayload, wantJSON) {
		t.Fatalf("ParsePayloadTokens JSON mismatch:\ngot:  %#v\nwant: %#v", jsonPayload, wantJSON)
	}

	if _, err := ParsePayloadTokens([]string{`{"broken":`}); err == nil {
		t.Fatalf("expected invalid JSON payload error")
	}

	if _, err := ParsePayloadTokens([]string{"a=1", "bare"}); err == nil {
		t.Fatalf("expected error for mixed bare token in k=v payload")
	}
}

func TestParseCliArgsAllCommands(t *testing.T) {
	t.Run("service subcommands", func(t *testing.T) {
		cmd, err := ParseCliArgs([]string{"service"})
		if err != nil || cmd.Kind != CommandService || cmd.Subcommand != "status" {
			t.Fatalf("unexpected service default: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"service", "install"})
		if err != nil || cmd.Kind != CommandService || cmd.Subcommand != "install" {
			t.Fatalf("unexpected service install: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"service", "remove"})
		if err != nil || cmd.Kind != CommandService || cmd.Subcommand != "remove" {
			t.Fatalf("unexpected service remove: %#v, err=%v", cmd, err)
		}
		if _, err := ParseCliArgs([]string{"service", "bogus"}); err == nil {
			t.Fatalf("expected error for unknown service subcommand")
		}
	})

	t.Run("daemon subcommands", func(t *testing.T) {
		cmd, err := ParseCliArgs([]string{"daemon", "start", "--port", "0", "--foreground"})
		if err != nil {
			t.Fatalf("daemon start parse error: %v", err)
		}
		if cmd.Kind != CommandDaemon || cmd.Subcommand != "start" || !cmd.Foreground || cmd.Flags.Port == nil || *cmd.Flags.Port != 0 {
			t.Fatalf("unexpected daemon start: %#v", cmd)
		}

		cmd, err = ParseCliArgs([]string{"daemon", "restart"})
		if err != nil || cmd.Kind != CommandDaemon || cmd.Subcommand != "restart" {
			t.Fatalf("unexpected daemon restart: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"daemon", "stop"})
		if err != nil || cmd.Kind != CommandDaemon || cmd.Subcommand != "stop" {
			t.Fatalf("unexpected daemon stop: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"daemon", "status"})
		if err != nil || cmd.Kind != CommandDaemon || cmd.Subcommand != "status" {
			t.Fatalf("unexpected daemon status: %#v, err=%v", cmd, err)
		}
		if _, err := ParseCliArgs([]string{"daemon"}); err == nil {
			t.Fatalf("expected error for missing daemon subcommand")
		}
	})

	t.Run("skills, pages, open, close, reload, permit, revoke, diagnose", func(t *testing.T) {
		cmd, err := ParseCliArgs([]string{"skills"})
		if err != nil || cmd.Kind != CommandSkills {
			t.Fatalf("unexpected skills: %#v, err=%v", cmd, err)
		}

		cmd, err = ParseCliArgs([]string{"pages", "--all"})
		if err != nil || cmd.Kind != CommandPages || !cmd.Flags.All {
			t.Fatalf("unexpected pages --all: %#v, err=%v", cmd, err)
		}

		for _, alias := range []string{"ls", "/"} {
			cmd, err = ParseCliArgs([]string{alias})
			if err != nil || cmd.Kind != CommandPages {
				t.Fatalf("unexpected alias %q: %#v, err=%v", alias, cmd, err)
			}
		}

		openStudio, err := ParseCliArgs([]string{"open"})
		if err != nil || openStudio.Kind != CommandOpen || openStudio.Skill != "" {
			t.Fatalf("unexpected open studio: %#v, err=%v", openStudio, err)
		}

		openSkill, err := ParseCliArgs([]string{"open", "board", "--headless"})
		if err != nil || openSkill.Kind != CommandOpen || openSkill.Skill != "board" || !openSkill.Flags.Headless {
			t.Fatalf("unexpected open skill: %#v, err=%v", openSkill, err)
		}
		openCustom, err := ParseCliArgs([]string{"open", "board", "--id", "p-custom"})
		if err != nil || openCustom.Kind != CommandOpen || openCustom.Skill != "board" || openCustom.Flags.ID != "p-custom" {
			t.Fatalf("unexpected open with --id: %#v, err=%v", openCustom, err)
		}
		snapCmd, err := ParseCliArgs([]string{"snapshot", "review", "Before", "cleanup"})
		if err != nil || snapCmd.Kind != CommandSnapshot || snapCmd.PageID != "review" || snapCmd.Label != "Before cleanup" {
			t.Fatalf("unexpected snapshot cmd: %#v, err=%v", snapCmd, err)
		}
		snapsCmd, err := ParseCliArgs([]string{"snapshots", "review"})
		if err != nil || snapsCmd.Kind != CommandSnapshots || snapsCmd.PageID != "review" {
			t.Fatalf("unexpected snapshots cmd: %#v, err=%v", snapsCmd, err)
		}
		restoreCmd, err := ParseCliArgs([]string{"restore", "review", "snap-123"})
		if err != nil || restoreCmd.Kind != CommandRestore || restoreCmd.PageID != "review" || restoreCmd.SnapshotID != "snap-123" {
			t.Fatalf("unexpected restore cmd: %#v, err=%v", restoreCmd, err)
		}
		resetCmd, err := ParseCliArgs([]string{"reset", "review"})
		if err != nil || resetCmd.Kind != CommandReset || resetCmd.PageID != "review" {
			t.Fatalf("unexpected reset cmd: %#v, err=%v", resetCmd, err)
		}

		cmd, err = ParseCliArgs([]string{"close", "p-a1"})
		if err != nil || cmd.Kind != CommandClose || cmd.PageID != "p-a1" {
			t.Fatalf("unexpected close: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"reload", "p-a1"})
		if err != nil || cmd.Kind != CommandReload || cmd.PageID != "p-a1" {
			t.Fatalf("unexpected reload: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"permit", "notes"})
		if err != nil || cmd.Kind != CommandPermit || cmd.Skill != "notes" {
			t.Fatalf("unexpected permit: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"revoke", "notes"})
		if err != nil || cmd.Kind != CommandRevoke || cmd.Skill != "notes" {
			t.Fatalf("unexpected revoke: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"diagnose", "p-a1"})
		if err != nil || cmd.Kind != CommandDiagnose || cmd.PageID != "p-a1" {
			t.Fatalf("unexpected diagnose p-a1: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"diagnose"})
		if err != nil || cmd.Kind != CommandDiagnose || cmd.PageID != "" {
			t.Fatalf("unexpected diagnose all: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"journal"})
		if err != nil || cmd.Kind != CommandJournal || cmd.PageID != "" || cmd.Text != "" {
			t.Fatalf("unexpected journal read-all: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"notes", "journal"})
		if err != nil || cmd.Kind != CommandJournal || cmd.PageID != "notes" || cmd.Text != "" {
			t.Fatalf("unexpected journal read: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"p-a1", "journal", "add refused me", "twice", "--json"})
		if err != nil || cmd.Kind != CommandJournal || cmd.PageID != "p-a1" || cmd.Text != "add refused me twice" || !cmd.Flags.JSON {
			t.Fatalf("unexpected journal write: %#v, err=%v", cmd, err)
		}
		if _, err := ParseCliArgs([]string{"pack", "notes"}); err == nil {
			t.Fatalf("expected pack to return clear rejection error")
		}
	})

	t.Run("view and act forms", func(t *testing.T) {
		viewCmd, err := ParseCliArgs([]string{"p-a1", "/archive", "--full"})
		if err != nil {
			t.Fatalf("view parse error: %v", err)
		}
		if viewCmd.Kind != CommandView || viewCmd.PageID != "p-a1" || viewCmd.Route != "/archive" || !viewCmd.Flags.Full {
			t.Fatalf("unexpected view: %#v", viewCmd)
		}

		actJSON, err := ParseCliArgs([]string{"p-a1", "act", "add", "--gen", "2", `{"text":"hi"}`})
		if err != nil {
			t.Fatalf("act JSON parse error: %v", err)
		}
		if actJSON.Kind != CommandAct || actJSON.PageID != "p-a1" || actJSON.Handle != "add" ||
			actJSON.Flags.Gen == nil || *actJSON.Flags.Gen != 2 ||
			!reflect.DeepEqual(actJSON.Payload, map[string]any{"text": "hi"}) {
			t.Fatalf("unexpected act JSON: %#v", actJSON)
		}

		actRouteKV, err := ParseCliArgs([]string{"p-b2", "/", "add_card", "title=Ship it", "col=todo", "--gen", "4"})
		if err != nil {
			t.Fatalf("act route k=v parse error: %v", err)
		}
		if actRouteKV.Kind != CommandAct || actRouteKV.PageID != "p-b2" || actRouteKV.Route != "/" ||
			actRouteKV.Handle != "add_card" || actRouteKV.Flags.Gen == nil || *actRouteKV.Flags.Gen != 4 ||
			!reflect.DeepEqual(actRouteKV.Payload, map[string]any{"title": "Ship it", "col": "todo"}) {
			t.Fatalf("unexpected act route k=v: %#v", actRouteKV)
		}
	})

	t.Run("help, version, and invalid flags", func(t *testing.T) {
		cmd, err := ParseCliArgs(nil)
		if err != nil || cmd.Kind != CommandHelp {
			t.Fatalf("empty argv should return help: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"-h"})
		if err != nil || cmd.Kind != CommandHelp {
			t.Fatalf("-h should return help: %#v, err=%v", cmd, err)
		}
		cmd, err = ParseCliArgs([]string{"--version", "--json"})
		if err != nil || cmd.Kind != CommandVersion || !cmd.Flags.JSON {
			t.Fatalf("--version --json mismatch: %#v, err=%v", cmd, err)
		}
		if _, err := ParseCliArgs([]string{"p-a1", "add", "--gen", "-1"}); err == nil {
			t.Fatalf("expected error for negative --gen")
		}
		if _, err := ParseCliArgs([]string{"daemon", "start", "--port", "70000"}); err == nil {
			t.Fatalf("expected error for out-of-range --port")
		}
	})
}

func TestParseCliArgsBatchExpressions(t *testing.T) {
	parsed, err := ParseCliArgs([]string{
		"--gen", "0",
		"-e", `p-a1 add text="first note"`,
		"-e", `p-a1 add text="second note"`,
		"-e", `p-a1 /`,
	})
	if err != nil {
		t.Fatalf("batch parse error: %v", err)
	}
	if parsed.Kind != CommandBatch {
		t.Fatalf("expected batch kind, got %s", parsed.Kind)
	}
	if parsed.Flags.Gen == nil || *parsed.Flags.Gen != 0 {
		t.Fatalf("expected gen=0, got %v", parsed.Flags.Gen)
	}
	wantSteps := []contracts.ApiBatchStep{
		{Kind: "act", PageID: "p-a1", Handle: "add", Payload: map[string]any{"text": "first note"}},
		{Kind: "act", PageID: "p-a1", Handle: "add", Payload: map[string]any{"text": "second note"}},
		{Kind: "view", PageID: "p-a1", Route: "/"},
	}
	if !reflect.DeepEqual(parsed.Steps, wantSteps) {
		t.Fatalf("batch steps mismatch:\ngot:  %#v\nwant: %#v", parsed.Steps, wantSteps)
	}

	// Verify --gen and --full inside -e steps
	inStep, err := ParseCliArgs([]string{
		"-e", `p-a1 add title=Hello --gen 5`,
		"-e", `p-a1 /archive --full`,
	})
	if err != nil {
		t.Fatalf("in-step flag batch parse error: %v", err)
	}
	if inStep.Flags.Gen == nil || *inStep.Flags.Gen != 5 {
		t.Fatalf("expected gen=5 from step, got %v", inStep.Flags.Gen)
	}
	if len(inStep.Steps) != 2 || !inStep.Steps[1].Full || inStep.Steps[1].Route != "/archive" {
		t.Fatalf("unexpected in-step parsed steps: %#v", inStep.Steps)
	}
}

// --- Mock daemon test harness ---

type testDaemonEnv struct {
	homeDir    string
	projectDir string
	port       int
	token      string
	server     *httptest.Server
}

func setupMockDaemon(t *testing.T, handler http.HandlerFunc) *testDaemonEnv {
	t.Helper()
	homeDir := t.TempDir()
	projectDir := filepath.Join(t.TempDir(), "my-project")
	token := "test-secret-token"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+token {
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"error": map[string]any{"code": "E_UNAUTHORIZED", "message": "unauthorized"},
			})
			return
		}
		handler(w, r)
	}))
	t.Cleanup(srv.Close)

	tcpAddr, ok := srv.Listener.Addr().(*net.TCPAddr)
	if !ok {
		t.Fatalf("expected TCP listener, got %T", srv.Listener.Addr())
	}

	paths := stores.ResolveSurfaceHome(homeDir)
	err := stores.WriteDaemonInfo(paths, contracts.DaemonInfo{
		PID:       99999999,
		Port:      tcpAddr.Port,
		Version:   DefaultVersion,
		Token:     token,
		StartedAt: "2026-01-01T00:00:00.000Z",
		Home:      homeDir,
	})
	if err != nil {
		t.Fatalf("WriteDaemonInfo failed: %v", err)
	}

	return &testDaemonEnv{
		homeDir:    homeDir,
		projectDir: projectDir,
		port:       tcpAddr.Port,
		token:      token,
		server:     srv,
	}
}

func (e *testDaemonEnv) runCLI(args ...string) (int, string, string) {
	var stdout, stderr bytes.Buffer
	fullArgs := append([]string{"--home", e.homeDir}, args...)
	code := Run(context.Background(), fullArgs, Deps{
		Stdout:  &stdout,
		Stderr:  &stderr,
		Version: "0.92.0",
		WorkingDir: func() (string, error) {
			return e.projectDir, nil
		},
	})
	return code, stdout.String(), stderr.String()
}

func writeJSONResp(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func sampleStatus(port int, mode contracts.HostRunMode, installed bool) contracts.ApiStatusResponse {
	return contracts.ApiStatusResponse{
		PID:             4242,
		Port:            port,
		Version:         "0.92.0",
		Home:            "/tmp/home",
		UptimeMs:        1234,
		HeadlessBackend: "qjs",
		Mode:            mode,
		Service: contracts.ServiceStatus{
			Supported:      true,
			Platform:       "linux",
			Manager:        contracts.ServiceManagerSystemd,
			Installed:      installed,
			Active:         installed,
			InstallCommand: "baba service install",
			RemoveCommand:  "baba service remove",
		},
		Health: contracts.HostHealth{
			Status:     "ok",
			RSSBytes:   52 * 1024 * 1024,
			CPUPercent: 1.5,
		},
	}
}

// --- CLI execution tests ---

func TestOpenStudioTemporaryAndInstalled(t *testing.T) {
	var env *testDaemonEnv
	mode := contracts.HostRunModeEphemeral
	installed := false

	env = setupMockDaemon(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": DefaultVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, mode, installed))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/projects":
			var req contracts.ApiAddProjectRequest
			_ = json.NewDecoder(r.Body).Decode(&req)
			writeJSONResp(w, http.StatusOK, contracts.ApiProjectSummary{
				ProjectRecord: contracts.ProjectRecord{
					Slug:       "my-project",
					Name:       "my-project",
					Path:       req.Path,
					AddedAt:    "2026-01-01T00:00:00.000Z",
					LastSeenAt: "2026-01-01T00:00:00.000Z",
				},
				Exists: true,
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})

	// Temporary daemon (text)
	code, out, errOut := env.runCLI("open")
	if code != 0 || errOut != "" {
		t.Fatalf("open temporary failed: code=%d stderr=%q", code, errOut)
	}
	for _, want := range []string{
		"studio:  http://localhost:",
		"/w/my-project/",
		"project: my-project (" + env.projectDir + ")",
		"daemon:  temporary (auto-start service not installed)",
		"home:    http://localhost:",
		"tip:     install the auto-start daemon from Home",
	} {
		if !strings.Contains(out, want) {
			t.Fatalf("open temporary text missing %q:\n%s", want, out)
		}
	}

	// Temporary daemon (--json)
	code, out, errOut = env.runCLI("open", "--json")
	if code != 0 || errOut != "" {
		t.Fatalf("open temporary --json failed: code=%d stderr=%q", code, errOut)
	}
	var parsed map[string]any
	if err := json.Unmarshal([]byte(out), &parsed); err != nil {
		t.Fatalf("invalid JSON from open --json: %v\n%s", err, out)
	}
	if parsed["daemonInstalled"] != false || parsed["serviceSupported"] != true || parsed["mode"] != "ephemeral" {
		t.Fatalf("unexpected open temporary JSON: %#v", parsed)
	}
	projObj, _ := parsed["project"].(map[string]any)
	if projObj["slug"] != "my-project" || projObj["path"] != env.projectDir {
		t.Fatalf("unexpected project object in JSON: %#v", projObj)
	}

	// Installed daemon (text + json)
	mode = contracts.HostRunModeService
	installed = true
	code, out, errOut = env.runCLI("open")
	if code != 0 || errOut != "" {
		t.Fatalf("open installed failed: code=%d stderr=%q", code, errOut)
	}
	if !strings.Contains(out, "daemon:  installed (systemd)") {
		t.Fatalf("expected installed daemon line:\n%s", out)
	}
	if strings.Contains(out, "home:") || strings.Contains(out, "tip:") {
		t.Fatalf("installed daemon output should omit home/tip:\n%s", out)
	}

	code, out, _ = env.runCLI("open", "--json")
	if code != 0 {
		t.Fatalf("open installed --json failed: code=%d", code)
	}
	parsed = nil
	if err := json.Unmarshal([]byte(out), &parsed); err != nil {
		t.Fatalf("invalid JSON: %v", err)
	}
	if parsed["daemonInstalled"] != true || parsed["mode"] != "service" {
		t.Fatalf("unexpected open installed JSON: %#v", parsed)
	}
}

func TestOpenSkillPagesSkillsCloseReload(t *testing.T) {
	var env *testDaemonEnv
	var lastOpenReq contracts.ApiOpenPageRequest
	var lastPagesQuery string

	env = setupMockDaemon(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": DefaultVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.HostRunModeEphemeral, false))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/open":
			_ = json.NewDecoder(r.Body).Decode(&lastOpenReq)
			writeJSONResp(w, http.StatusOK, contracts.ApiOpenPageResponse{
				PageID:    "p-custom",
				Skill:     lastOpenReq.Skill,
				Runtime:   contracts.PageRuntimeHeadless,
				Gen:       0,
				URL:       "http://board.p-custom.localhost:7777/",
				StudioURL: "http://localhost:7777/p/p-custom",
			})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/pages":
			lastPagesQuery = r.URL.RawQuery
			writeJSONResp(w, http.StatusOK, contracts.ApiPagesResponse{
				Notices: []contracts.PageNotice{
					{Kind: contracts.PageNoticeOpenedByPerson, PageID: "p-1", Skill: "imagine", At: "2026-01-01T00:00:00Z"},
				},
				Pages: []contracts.ApiPageSummary{
					{
						PageID:    "p-1",
						Skill:     "imagine",
						Runtime:   contracts.PageRuntimeBrowser,
						Gen:       3,
						Route:     "/",
						StudioURL: "http://localhost:7777/p/p-1",
					},
				},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/skills":
			writeJSONResp(w, http.StatusOK, contracts.ApiSkillsResponse{
				Skills: []contracts.ApiSkillSummary{
					{
						Name:        "imagine",
						HasUI:       true,
						Mode:        contracts.SkillBundleDev,
						GrantStatus: contracts.GrantStatusGranted,
						Capabilities: contracts.CapabilityDeclarations{
							FsRead: &contracts.FsCapabilityScope{Paths: []string{"**"}},
						},
					},
				},
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/pages/review/snapshots":
			var body contracts.ApiSaveSnapshotRequest
			_ = json.NewDecoder(r.Body).Decode(&body)
			writeJSONResp(w, http.StatusOK, contracts.ApiSaveSnapshotResponse{
				OK: true, PageID: "review-abc", Skill: "review",
				Snapshot: contracts.PageSnapshotMeta{ID: "snap-1", PageID: "review-abc", Skill: "review", Label: body.Label, Gen: 2, CreatedAt: "2026-12-19T12:00:00Z"},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/pages/review/snapshots":
			writeJSONResp(w, http.StatusOK, contracts.ApiListSnapshotsResponse{
				PageID: "review-abc", Skill: "review",
				Snapshots: []contracts.PageSnapshotMeta{{ID: "snap-1", PageID: "review-abc", Skill: "review", Label: "Base", Gen: 2, CreatedAt: "2026-12-19T12:00:00Z"}},
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/pages/review/snapshots/snap-1/restore":
			writeJSONResp(w, http.StatusOK, contracts.ApiRestoreSnapshotResponse{
				OK: true, PageID: "review-abc", Skill: "review", Gen: 3,
				Restored: contracts.PageSnapshotMeta{ID: "snap-1", PageID: "review-abc", Skill: "review", Gen: 2},
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/pages/review/reset":
			writeJSONResp(w, http.StatusOK, contracts.ApiResetPageResponse{
				OK: true, PageID: "review-abc", Skill: "review", Gen: 4,
				AutoSnapshot: &contracts.PageSnapshotMeta{ID: "snap-auto", PageID: "review-abc", Skill: "review", Auto: true, Gen: 3},
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/close":
			writeJSONResp(w, http.StatusOK, contracts.ApiClosePageResponse{OK: true, PageID: "p-1", Gen: 3, Saved: true})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/reload":
			writeJSONResp(w, http.StatusOK, contracts.ApiReloadPageResponse{OK: true, PageID: "p-1", Skill: "imagine", Gen: 3, BundleSha256: "abc123"})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})

	// open <skill>
	code, out, errOut := env.runCLI("open", "board", "--headless")
	if code != 0 || errOut != "" {
		t.Fatalf("open skill failed: code=%d stderr=%q", code, errOut)
	}
	if lastOpenReq.Skill != "board" || !lastOpenReq.Headless || lastOpenReq.ProjectDir != env.projectDir {
		t.Fatalf("unexpected open request body: %#v", lastOpenReq)
	}
	if strings.TrimSpace(out) != "p-custom  board  [headless]  gen=0  http://localhost:7777/p/p-custom" {
		t.Fatalf("unexpected open skill output: %q", out)
	}

	// snapshot / snapshots / restore / reset
	if c, o, _ := env.runCLI("snapshot", "review", "Base"); c != 0 || !strings.Contains(o, "snapshot snap-1 (review, gen 2) — Base") {
		t.Fatalf("snapshot failed: code=%d out=%q", c, o)
	}
	if c, o, _ := env.runCLI("snapshots", "review"); c != 0 || !strings.Contains(o, "snap-1  [manual]  gen=2") {
		t.Fatalf("snapshots failed: code=%d out=%q", c, o)
	}
	if c, o, _ := env.runCLI("restore", "review", "snap-1"); c != 0 || !strings.Contains(o, "restored snap-1 -> review-abc (review, gen 3)") {
		t.Fatalf("restore failed: code=%d out=%q", c, o)
	}
	if c, o, _ := env.runCLI("reset", "review"); c != 0 || !strings.Contains(o, "reset review-abc (review, gen 4, auto-snapshot=snap-auto)") {
		t.Fatalf("reset failed: code=%d out=%q", c, o)
	}

	// pages --all
	code, out, _ = env.runCLI("pages", "--all")
	if code != 0 || lastPagesQuery != "all=1" {
		t.Fatalf("pages --all failed: code=%d query=%q", code, lastPagesQuery)
	}
	if !strings.Contains(out, "notice: opened by person: imagine (p-1)") ||
		!strings.Contains(out, "  p-1  imagine  [browser]  gen=3  /  http://localhost:7777/p/p-1") {
		t.Fatalf("unexpected pages output:\n%s", out)
	}

	// skills
	code, out, _ = env.runCLI("skills")
	if code != 0 {
		t.Fatalf("skills failed: code=%d", code)
	}
	if !strings.Contains(out, "  imagine  visual  dev  grant=granted  caps=[host.fs.read]") {
		t.Fatalf("unexpected skills output:\n%s", out)
	}

	// close & reload
	code, out, _ = env.runCLI("close", "p-1")
	if code != 0 || strings.TrimSpace(out) != "closed p-1 (gen 3, saved=true)" {
		t.Fatalf("unexpected close output: code=%d out=%q", code, out)
	}
	code, out, _ = env.runCLI("reload", "p-1")
	if code != 0 || strings.TrimSpace(out) != "reloaded p-1 (imagine, gen 3, sha=abc123)" {
		t.Fatalf("unexpected reload output: code=%d out=%q", code, out)
	}
}

func TestViewAndActExitCodes(t *testing.T) {
	var env *testDaemonEnv
	actMode := "ok"

	env = setupMockDaemon(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": DefaultVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.HostRunModeEphemeral, false))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/view":
			writeJSONResp(w, http.StatusOK, contracts.ApiViewResponse{
				PageID: "p-a1",
				Skill:  "notes",
				Result: contracts.ViewReadResult{
					Kind: contracts.ViewReadKindFull,
					Gen:  2,
					View: &contracts.ViewSnapshot{
						Route: "/",
						Title: "Notes",
						Facts: map[string]any{"count": 2},
						Handles: []contracts.HandleDescriptor{
							{Name: "add", Description: "Add a note"},
						},
					},
				},
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/act":
			switch actMode {
			case "ok":
				writeJSONResp(w, http.StatusOK, contracts.ApiActResponse{
					OK:      true,
					Status:  200,
					PageID:  "p-a1",
					Skill:   "notes",
					Gen:     3,
					Summary: "added note",
					View: &contracts.ViewReadResult{
						Kind:    contracts.ViewReadKindDiff,
						FromGen: intPtr(2),
						Gen:     3,
						Diff: &contracts.ViewDiff{
							Route: "/",
							Facts: []contracts.FactChange{
								{Key: "count", Kind: contracts.FactChanged, Before: 2, After: 3},
							},
						},
					},
				})
			case "422":
				writeJSONResp(w, http.StatusUnprocessableEntity, contracts.ApiActResponse{
					OK:     false,
					Status: 422,
					PageID: "p-a1",
					Skill:  "notes",
					Gen:    2,
					Reason: "title is required",
				})
			case "409-diff":
				writeJSONResp(w, http.StatusConflict, contracts.ApiActResponse{
					OK:          false,
					Status:      409,
					PageID:      "p-a1",
					Skill:       "notes",
					ExpectedGen: 1,
					CurrentGen:  2,
					Diff: &contracts.ViewDiff{
						Route: "/",
						Facts: []contracts.FactChange{
							{Key: "count", Kind: contracts.FactChanged, Before: 1, After: 2},
						},
						Empty: false,
					},
				})
			case "409-snap":
				writeJSONResp(w, http.StatusConflict, contracts.ApiActResponse{
					OK:          false,
					Status:      409,
					PageID:      "p-a1",
					Skill:       "notes",
					ExpectedGen: 1,
					CurrentGen:  2,
					ViewSnap: &contracts.ViewSnapshot{
						Route: "/",
						Title: "Notes",
						Facts: map[string]any{"count": 2},
					},
				})
			}
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})

	// view
	code, out, errOut := env.runCLI("p-a1", "--full")
	if code != 0 || errOut != "" {
		t.Fatalf("view failed: code=%d stderr=%q", code, errOut)
	}
	if !strings.Contains(out, "notes (p-a1) / (gen 2) — Notes") || !strings.Contains(out, "count: 2") {
		t.Fatalf("unexpected view output:\n%s", out)
	}

	// act missing --gen -> exit 1
	code, _, errOut = env.runCLI("p-a1", "add", "title=hi")
	if code != 1 || !strings.Contains(errOut, "Missing --gen <N>") {
		t.Fatalf("expected missing --gen exit 1, got code=%d stderr=%q", code, errOut)
	}

	// act 200 OK -> exit 0
	actMode = "ok"
	code, out, errOut = env.runCLI("p-a1", "add", "title=hi", "--gen", "2")
	if code != 0 || errOut != "" {
		t.Fatalf("act 200 failed: code=%d stderr=%q", code, errOut)
	}
	if !strings.Contains(out, "200 OK notes (p-a1) (gen 3) — added note") || !strings.Contains(out, "~ count: 2 -> 3") {
		t.Fatalf("unexpected act 200 output:\n%s", out)
	}

	// act 422 Refused -> exit 2
	actMode = "422"
	code, out, _ = env.runCLI("p-a1", "add", "--gen", "2")
	if code != 2 || !strings.Contains(out, "422 Refused notes (p-a1) (gen 2): title is required") {
		t.Fatalf("unexpected act 422: code=%d out=%q", code, out)
	}

	// act 409 Conflict with diff -> exit 3
	actMode = "409-diff"
	code, out, _ = env.runCLI("p-a1", "add", "title=hi", "--gen", "1")
	if code != 3 ||
		!strings.Contains(out, "409 Conflict notes (p-a1): expected gen 1, current gen 2") ||
		!strings.Contains(out, "notes (p-a1) / (diff gen 1 -> 2)") {
		t.Fatalf("unexpected act 409-diff: code=%d out=%q", code, out)
	}

	// act 409 Conflict with ViewSnapshot fallback -> exit 3
	actMode = "409-snap"
	code, out, _ = env.runCLI("p-a1", "add", "title=hi", "--gen", "1")
	if code != 3 ||
		!strings.Contains(out, "409 Conflict notes (p-a1): expected gen 1, current gen 2") ||
		!strings.Contains(out, "notes (p-a1) / (gen 2) — Notes") {
		t.Fatalf("unexpected act 409-snap: code=%d out=%q", code, out)
	}

	// act 409 Conflict --json -> exit 3
	code, out, _ = env.runCLI("p-a1", "add", "title=hi", "--gen", "1", "--json")
	if code != 3 || !strings.Contains(out, `"status": 409`) {
		t.Fatalf("unexpected act 409 --json: code=%d out=%q", code, out)
	}
}

func TestBatchPermitRevokeDiagnose(t *testing.T) {
	var env *testDaemonEnv
	batchMode := "ok"

	env = setupMockDaemon(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": DefaultVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.HostRunModeEphemeral, false))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/batch":
			switch batchMode {
			case "ok":
				writeJSONResp(w, http.StatusOK, contracts.ApiBatchResponse{
					OK: true,
					Results: []contracts.ApiBatchStepResult{
						{
							Index:  0,
							Step:   contracts.ApiBatchStep{Kind: "act", PageID: "p-a1", Handle: "add"},
							OK:     true,
							Status: 200,
							Act: &contracts.ApiActResponse{
								OK:      true,
								Status:  200,
								PageID:  "p-a1",
								Skill:   "notes",
								Gen:     1,
								Summary: "added",
							},
						},
						{
							Index:  1,
							Step:   contracts.ApiBatchStep{Kind: "view", PageID: "p-a1", Route: "/"},
							OK:     true,
							Status: 200,
							View: &contracts.ViewReadResult{
								Kind:  contracts.ViewReadKindUnchanged,
								Gen:   1,
								Route: "/",
							},
						},
					},
				})
			case "422":
				writeJSONResp(w, http.StatusUnprocessableEntity, contracts.ApiBatchResponse{
					OK: false,
					Results: []contracts.ApiBatchStepResult{
						{
							Index:  0,
							Step:   contracts.ApiBatchStep{Kind: "act", PageID: "p-a1", Handle: "add"},
							OK:     false,
							Status: 422,
							Act: &contracts.ApiActResponse{
								OK:     false,
								Status: 422,
								PageID: "p-a1",
								Skill:  "notes",
								Gen:    0,
								Reason: "bad input",
							},
						},
					},
				})
			case "409":
				writeJSONResp(w, http.StatusConflict, contracts.ApiBatchResponse{
					OK: false,
					Results: []contracts.ApiBatchStepResult{
						{
							Index:  0,
							Step:   contracts.ApiBatchStep{Kind: "act", PageID: "p-a1", Handle: "add"},
							OK:     false,
							Status: 409,
							Act: &contracts.ApiActResponse{
								OK:          false,
								Status:      409,
								PageID:      "p-a1",
								Skill:       "notes",
								ExpectedGen: 0,
								CurrentGen:  2,
								ViewSnap: &contracts.ViewSnapshot{
									Route: "/",
									Title: "Notes",
									Facts: map[string]any{"count": 2},
								},
							},
						},
					},
				})
			}
		case r.Method == http.MethodPost && r.URL.Path == "/__api/permit":
			writeJSONResp(w, http.StatusOK, contracts.ApiPermitResponse{
				Skill:        "notes",
				BundleSha256: "sha256-deadbeef",
				Mode:         contracts.SkillBundlePacked,
				Capabilities: contracts.CapabilityDeclarations{
					FsRead:  &contracts.FsCapabilityScope{Paths: []string{"**"}},
					FsWrite: &contracts.FsCapabilityScope{Paths: []string{"notes/**"}},
				},
				GrantedAt: "2026-01-01T00:00:00Z",
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/revoke":
			writeJSONResp(w, http.StatusOK, contracts.ApiRevokeResponse{OK: true, Skill: "notes"})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/diagnose":
			writeJSONResp(w, http.StatusOK, contracts.ApiDiagnoseResponse{
				PageID: r.URL.Query().Get("pageId"),
				Report: contracts.DiagnosticReport{
					TotalEvents: 4,
					ByKind: map[contracts.AuditEventKind]int{
						contracts.AuditKindView: 2,
						contracts.AuditKindAct:  2,
					},
					Findings: []contracts.DiagnosticFinding{},
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})

	// batch 200 -> exit 0
	code, out, errOut := env.runCLI("--gen", "0", "-e", `p-a1 add title="one"`, "-e", `p-a1 /`)
	if code != 0 || errOut != "" {
		t.Fatalf("batch 200 failed: code=%d stderr=%q", code, errOut)
	}
	if !strings.Contains(out, "[step 1] 200 OK notes (p-a1) (gen 1) — added") ||
		!strings.Contains(out, "[step 2] p-a1 / unchanged (gen 1)") {
		t.Fatalf("unexpected batch 200 output:\n%s", out)
	}

	// batch 422 -> exit 2
	batchMode = "422"
	code, out, _ = env.runCLI("--gen", "0", "-e", `p-a1 add`)
	if code != 2 || !strings.Contains(out, "[step 1] 422 Refused notes (p-a1) (gen 0): bad input") {
		t.Fatalf("unexpected batch 422: code=%d out=%q", code, out)
	}

	// batch 409 -> exit 3
	batchMode = "409"
	code, out, _ = env.runCLI("--gen", "0", "-e", `p-a1 add`)
	if code != 3 ||
		!strings.Contains(out, "[step 1] 409 Conflict notes (p-a1): expected gen 0, current gen 2") ||
		!strings.Contains(out, "notes (p-a1) / (gen 2) — Notes") {
		t.Fatalf("unexpected batch 409: code=%d out=%q", code, out)
	}

	// permit
	code, out, errOut = env.runCLI("permit", "notes")
	if code != 0 || errOut != "" {
		t.Fatalf("permit failed: code=%d stderr=%q", code, errOut)
	}
	if !strings.Contains(out, "permitted notes (packed, bundleSha256=sha256-deadbeef)") ||
		!strings.Contains(out, "capabilities: host.fs.read, host.fs.write") {
		t.Fatalf("unexpected permit output:\n%s", out)
	}

	// revoke
	code, out, _ = env.runCLI("revoke", "notes")
	if code != 0 || strings.TrimSpace(out) != "revoked notes" {
		t.Fatalf("unexpected revoke output: code=%d out=%q", code, out)
	}

	// diagnose specific page & all pages
	code, out, _ = env.runCLI("diagnose", "p-a1")
	if code != 0 || !strings.Contains(out, "scope: p-a1") || !strings.Contains(out, "health: clean") {
		t.Fatalf("unexpected diagnose p-a1: code=%d out=%q", code, out)
	}
	code, out, _ = env.runCLI("diagnose")
	if code != 0 || !strings.Contains(out, "scope: all pages") {
		t.Fatalf("unexpected diagnose all: code=%d out=%q", code, out)
	}
}

func TestDaemonStatusAndForegroundWiring(t *testing.T) {
	// Stopped daemon status -> exit 1
	emptyHome := t.TempDir()
	var stdout, stderr bytes.Buffer
	code := Run(context.Background(), []string{"daemon", "status", "--home", emptyHome}, Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	})
	if code != 1 || !strings.Contains(stdout.String(), "babastudio: stopped") {
		t.Fatalf("expected stopped daemon exit 1, got code=%d out=%q", code, stdout.String())
	}

	stdout.Reset()
	code = Run(context.Background(), []string{"daemon", "status", "--home", emptyHome, "--json"}, Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	})
	if code != 1 || !strings.Contains(stdout.String(), `"running": false`) {
		t.Fatalf("expected stopped daemon JSON exit 1, got code=%d out=%q", code, stdout.String())
	}

	// Running daemon status -> exit 0
	var env *testDaemonEnv
	env = setupMockDaemon(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/__api/ping" {
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": DefaultVersion})
			return
		}
		if r.Method == http.MethodGet && r.URL.Path == "/__api/status" {
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.HostRunModeService, true))
			return
		}
		w.WriteHeader(http.StatusNotFound)
	})
	code, out, errOut := env.runCLI("daemon", "status")
	if code != 0 || errOut != "" {
		t.Fatalf("daemon status running failed: code=%d stderr=%q", code, errOut)
	}
	if !strings.Contains(out, "babastudio: running http://localhost:") ||
		!strings.Contains(out, "mode=service pid=4242 rss=52.0MB cpu=1.5% backend=qjs") {
		t.Fatalf("unexpected daemon status output:\n%s", out)
	}

	code, out, _ = env.runCLI("daemon", "status", "--json")
	if code != 0 || !strings.Contains(out, `"running": true`) || !strings.Contains(out, `"headlessBackend": "qjs"`) {
		t.Fatalf("unexpected daemon status --json output:\n%s", out)
	}

	// Foreground daemon wiring via Deps.RunForegroundDaemon
	var gotHome, gotProject string
	var gotPort *int
	stdout.Reset()
	stderr.Reset()
	code = Run(context.Background(), []string{
		"daemon", "start", "--foreground",
		"--home", emptyHome,
		"--project", "/tmp/work-proj",
		"--port", "8899",
	}, Deps{
		Stdout: &stdout,
		Stderr: &stderr,
		RunForegroundDaemon: func(_ context.Context, homeDir, projectDir string, port *int) error {
			gotHome = homeDir
			gotProject = projectDir
			gotPort = port
			return nil
		},
	})
	if code != 0 || stderr.String() != "" {
		t.Fatalf("daemon start --foreground failed: code=%d stderr=%q", code, stderr.String())
	}
	if gotHome != emptyHome || gotProject != "/tmp/work-proj" || gotPort == nil || *gotPort != 8899 {
		t.Fatalf("unexpected RunForegroundDaemon args: home=%q project=%q port=%v", gotHome, gotProject, gotPort)
	}

	// Foreground daemon error propagation -> exit 1
	stderr.Reset()
	code = Run(context.Background(), []string{"daemon", "start", "--foreground", "--home", emptyHome}, Deps{
		Stdout: &stdout,
		Stderr: &stderr,
		RunForegroundDaemon: func(_ context.Context, _, _ string, _ *int) error {
			return errors.New("bind failed")
		},
	})
	if code != 1 || !strings.Contains(stderr.String(), "bind failed") {
		t.Fatalf("expected foreground error exit 1, got code=%d stderr=%q", code, stderr.String())
	}
}

func TestDaemonStopAndRestart(t *testing.T) {
	// Already stopped
	emptyHome := t.TempDir()
	var stdout, stderr bytes.Buffer
	code := Run(context.Background(), []string{"daemon", "stop", "--home", emptyHome}, Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	})
	if code != 0 || strings.TrimSpace(stdout.String()) != "babastudio: already stopped" {
		t.Fatalf("unexpected daemon stop (already stopped): code=%d out=%q", code, stdout.String())
	}

	// Running daemon: stop + restart
	var env *testDaemonEnv
	shutdownCalled := false
	env = setupMockDaemon(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": DefaultVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.HostRunModeEphemeral, false))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/shutdown":
			shutdownCalled = true
			writeJSONResp(w, http.StatusOK, map[string]bool{"ok": true})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/restart":
			paths := stores.ResolveSurfaceHome(env.homeDir)
			_ = stores.WriteDaemonInfo(paths, contracts.DaemonInfo{
				PID:       99999998,
				Port:      env.port,
				Version:   DefaultVersion,
				Token:     env.token,
				StartedAt: "2026-01-01T00:00:01.000Z",
				Home:      env.homeDir,
			})
			writeJSONResp(w, http.StatusOK, contracts.ApiRestartResponse{OK: true, Mode: contracts.HostRunModeEphemeral})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})

	code, out, errOut := env.runCLI("daemon", "stop")
	if code != 0 || errOut != "" || !shutdownCalled || strings.TrimSpace(out) != "babastudio: stopped (pid=99999999)" {
		t.Fatalf("unexpected daemon stop: code=%d shutdown=%v out=%q stderr=%q", code, shutdownCalled, out, errOut)
	}

	code, out, errOut = env.runCLI("daemon", "restart")
	if code != 0 || errOut != "" || !strings.Contains(out, "babastudio: restarted http://localhost:") || !strings.Contains(out, "(pid=99999998)") {
		t.Fatalf("unexpected daemon restart: code=%d out=%q stderr=%q", code, out, errOut)
	}
}

func TestDaemonStopFallbackKillsWedgedProcess(t *testing.T) {
	cmd := exec.Command("sleep", "30")
	if err := cmd.Start(); err != nil {
		t.Fatalf("start dummy sleep process: %v", err)
	}
	waitCh := make(chan error, 1)
	go func() {
		waitCh <- cmd.Wait()
	}()
	t.Cleanup(func() {
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
	})

	// Pick an unused closed loopback port so /__api/ping fails immediately.
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen ephemeral: %v", err)
	}
	deadPort := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()

	homeDir := t.TempDir()
	paths := stores.ResolveSurfaceHome(homeDir)
	if err := stores.WriteDaemonInfo(paths, contracts.DaemonInfo{
		PID:       cmd.Process.Pid,
		Port:      deadPort,
		Version:   DefaultVersion,
		Token:     "tok-dead",
		StartedAt: "2026-01-01T00:00:00.000Z",
		Home:      homeDir,
	}); err != nil {
		t.Fatalf("write daemon.json: %v", err)
	}

	var stdout, stderr bytes.Buffer
	code := Run(context.Background(), []string{"daemon", "stop", "--home", homeDir}, Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	})
	wantOut := fmt.Sprintf("babastudio: stopped (pid=%d)", cmd.Process.Pid)
	if code != 0 || strings.TrimSpace(stdout.String()) != wantOut || stderr.String() != "" {
		t.Fatalf("unexpected fallback daemon stop: code=%d out=%q stderr=%q", code, stdout.String(), stderr.String())
	}

	select {
	case <-waitCh:
	case <-time.After(3 * time.Second):
		t.Fatal("sleep subprocess did not exit after fallback daemon stop")
	}

	if remaining, err := stores.ReadDaemonInfo(paths); err != nil || remaining != nil {
		t.Fatalf("expected daemon.json removed after fallback stop, got (%+v, %v)", remaining, err)
	}
}

func TestVersionAndHelpOutput(t *testing.T) {
	var stdout, stderr bytes.Buffer
	code := Run(context.Background(), []string{"--version"}, Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	})
	if code != 0 || strings.TrimSpace(stdout.String()) != "baba 0.92.0" {
		t.Fatalf("unexpected --version output: code=%d out=%q", code, stdout.String())
	}

	stdout.Reset()
	code = Run(context.Background(), []string{"-v", "--json"}, Deps{
		Stdout:  &stdout,
		Stderr:  &stderr,
		Version: "1.2.3",
	})
	if code != 0 || !strings.Contains(stdout.String(), `"version": "1.2.3"`) {
		t.Fatalf("unexpected -v --json output: code=%d out=%q", code, stdout.String())
	}

	stdout.Reset()
	code = Run(context.Background(), []string{"--help"}, Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	})
	if code != 0 || !strings.Contains(stdout.String(), "baba open [skill]") || strings.Contains(stdout.String(), "baba pack") {
		t.Fatalf("unexpected --help output: code=%d out=%q", code, stdout.String())
	}
}

func TestJournalCommandAndInviteLine(t *testing.T) {
	var env *testDaemonEnv
	var posted contracts.ApiJournalWriteRequest
	var readQuery string

	env = setupMockDaemon(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": DefaultVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.HostRunModeEphemeral, false))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/journal":
			_ = json.NewDecoder(r.Body).Decode(&posted)
			if posted.Target == "ghost" {
				writeJSONResp(w, http.StatusBadRequest, map[string]any{"error": map[string]any{"code": "E_INVALID_REQUEST", "message": "\"ghost\" is not an open or saved pageId, nor a skill"}})
				return
			}
			writeJSONResp(w, http.StatusOK, contracts.ApiJournalWriteResponse{
				OK:   true,
				File: "/work/.baba/journal.local.json",
				Entry: contracts.JournalEntry{
					TS: "2026-12-19T12:00:00.000Z", Skill: "notes", PageID: "p-a1", Text: posted.Text,
					After: &contracts.JournalAnchor{Kind: contracts.AuditKindAct, Target: "add", Outcome: "422"},
				},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/journal":
			readQuery = r.URL.RawQuery
			writeJSONResp(w, http.StatusOK, contracts.ApiJournalResponse{
				File: "/work/.baba/journal.local.json",
				Entries: []contracts.JournalEntry{
					{TS: "x", Skill: "notes", PageID: "p-a1", Gen: 2, Text: "add refused me twice", Stale: true},
				},
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/act":
			writeJSONResp(w, http.StatusUnprocessableEntity, map[string]any{
				"ok": false, "status": 422, "pageId": "p-a1", "skill": "notes", "gen": 0,
				"reason": "bad input", "notices": []any{}, "journalInvite": true,
			})
		default:
			http.NotFound(w, r)
		}
	})

	// Write: the text travels verbatim, and the reply names the anchor and the file.
	code, out, errOut := env.runCLI("p-a1", "journal", "add refused me twice")
	if code != 0 || errOut != "" {
		t.Fatalf("journal write failed: code=%d stderr=%q", code, errOut)
	}
	if posted.Target != "p-a1" || posted.Text != "add refused me twice" || posted.ProjectDir == "" {
		t.Fatalf("unexpected journal request: %+v", posted)
	}
	if strings.TrimSpace(out) != "journaled for notes (after act add 422) -> /work/.baba/journal.local.json" {
		t.Fatalf("unexpected journal write output: %q", out)
	}

	code, _, errOut = env.runCLI("ghost", "journal", "anything")
	if code != 1 || !strings.Contains(errOut, "nor a skill") {
		t.Fatalf("unknown target must fail loudly: code=%d stderr=%q", code, errOut)
	}

	// Read: narrowed to the target, stale entries labelled.
	code, out, _ = env.runCLI("p-a1", "journal")
	if code != 0 || !strings.Contains(readQuery, "target=p-a1") ||
		!strings.Contains(out, "journal: /work/.baba/journal.local.json") ||
		!strings.Contains(out, "x  notes (p-a1, gen 2)  [before the last rebuild]\n  add refused me twice") {
		t.Fatalf("unexpected journal read: code=%d query=%q out=%q", code, readQuery, out)
	}
	code, _, _ = env.runCLI("journal")
	if code != 0 || strings.Contains(readQuery, "target=") {
		t.Fatalf("bare journal must read the whole workspace: code=%d query=%q", code, readQuery)
	}

	// The invite appears under the refusal that completed the streak, addressed to the same page.
	code, out, _ = env.runCLI("p-a1", "add", "--gen", "0")
	if code != 2 ||
		!strings.Contains(out, "422 Refused notes (p-a1) (gen 0): bad input\n") ||
		!strings.Contains(out, `baba p-a1 journal "<what you expected, what happened>"`) {
		t.Fatalf("expected the journal invite under the refusal, got code=%d out=%q", code, out)
	}
}
