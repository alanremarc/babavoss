// Tests of the baba command: how it reads arguments, and what it asks and prints with a voss that is a mock.
package cli

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/machine"
	"github.com/alanremarc/babavoss/backend/internal/adapters/service"
	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const testVersion = "0.96.0"

// testDeps wires the real adapters into deps, as the baba program does.
func testDeps(deps Deps) Deps {
	deps.Version = cmp.Or(deps.Version, testVersion)
	deps.ResolveDataDir = func(flag string) string { return stores.ResolveDataDir(flag).Root }
	deps.ResolvePort = stores.ResolveVossPort
	deps.ReadVossInfo = func(dataDir string) (*contracts.VossInfo, error) {
		return stores.NewFileVossStore(stores.ResolveDataDir(dataDir)).Running()
	}
	deps.RemoveVossInfo = func(dataDir string) error {
		return stores.NewFileVossStore(stores.ResolveDataDir(dataDir)).ClearRunning()
	}
	deps.NewServiceManager = func(spec contracts.ServiceSpec) contracts.ServiceManager {
		return service.NewManager(service.Options{ServiceSpec: spec})
	}
	deps.ProcessAlive = machine.Machine{}.ProcessAlive
	if deps.OpenBrowser == nil { // never the browser of whoever runs the tests
		deps.OpenBrowser = func(string) error { return errors.New("a test") }
	}
	return deps
}

func intPtr(v int) *int {
	return &v
}

// --- Parser unit tests and Go CLI integration tests ---

func TestTokenizeExpressionAndPayloadTokens(t *testing.T) {
	gotTokens := tokenizeExpression(`p-a1 add title="Hello World" pinned=true count=3`)
	wantTokens := []string{"p-a1", "add", "title=Hello World", "pinned=true", "count=3"}
	if !reflect.DeepEqual(gotTokens, wantTokens) {
		t.Fatalf("tokenizeExpression mismatch:\ngot:  %#v\nwant: %#v", gotTokens, wantTokens)
	}

	gotEscaped := tokenizeExpression(`p-a1 add text="say \"hi\"" note='a\b c'`)
	wantEscaped := []string{"p-a1", "add", `text=say "hi"`, `note=a\b c`}
	if !reflect.DeepEqual(gotEscaped, wantEscaped) {
		t.Fatalf("tokenizeExpression escape/quote mismatch:\ngot:  %#v\nwant: %#v", gotEscaped, wantEscaped)
	}

	kvPayload, err := parsePayloadTokens([]string{"title=Hello", "count=2", "done=false", "meta=null"})
	if err != nil {
		t.Fatalf("parsePayloadTokens k=v error: %v", err)
	}
	wantKV := map[string]any{
		"title": "Hello",
		"count": float64(2),
		"done":  false,
		"meta":  nil,
	}
	if !reflect.DeepEqual(kvPayload, wantKV) {
		t.Fatalf("parsePayloadTokens k=v mismatch:\ngot:  %#v\nwant: %#v", kvPayload, wantKV)
	}

	jsonPayload, err := parsePayloadTokens([]string{`{"title":"JSON Note","tags":["a","b"]}`})
	if err != nil {
		t.Fatalf("parsePayloadTokens JSON error: %v", err)
	}
	wantJSON := map[string]any{
		"title": "JSON Note",
		"tags":  []any{"a", "b"},
	}
	if !reflect.DeepEqual(jsonPayload, wantJSON) {
		t.Fatalf("parsePayloadTokens JSON mismatch:\ngot:  %#v\nwant: %#v", jsonPayload, wantJSON)
	}

	if _, err := parsePayloadTokens([]string{`{"broken":`}); err == nil {
		t.Fatalf("expected invalid JSON payload error")
	}

	if _, err := parsePayloadTokens([]string{"a=1", "bare"}); err == nil {
		t.Fatalf("expected error for mixed bare token in k=v payload")
	}
}

func TestParseCliArgsAllCommands(t *testing.T) {
	t.Run("service subcommands", func(t *testing.T) {
		cmd, err := parseArgs([]string{"service"})
		if err != nil || cmd.Kind != commandService || cmd.Subcommand != "status" {
			t.Fatalf("unexpected service default: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"service", "install"})
		if err != nil || cmd.Kind != commandService || cmd.Subcommand != "install" {
			t.Fatalf("unexpected service install: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"service", "remove"})
		if err != nil || cmd.Kind != commandService || cmd.Subcommand != "remove" {
			t.Fatalf("unexpected service remove: %#v, err=%v", cmd, err)
		}
		if _, err := parseArgs([]string{"service", "bogus"}); err == nil {
			t.Fatalf("expected error for unknown service subcommand")
		}
	})

	t.Run("voss subcommands", func(t *testing.T) {
		cmd, err := parseArgs([]string{"voss", "start", "--port", "0", "--foreground"})
		if err != nil {
			t.Fatalf("voss start parse error: %v", err)
		}
		if cmd.Kind != commandVoss || cmd.Subcommand != "start" || !cmd.Foreground || cmd.Flags.Port == nil || *cmd.Flags.Port != 0 {
			t.Fatalf("unexpected voss start: %#v", cmd)
		}

		cmd, err = parseArgs([]string{"voss", "restart"})
		if err != nil || cmd.Kind != commandVoss || cmd.Subcommand != "restart" {
			t.Fatalf("unexpected voss restart: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"voss", "stop"})
		if err != nil || cmd.Kind != commandVoss || cmd.Subcommand != "stop" {
			t.Fatalf("unexpected voss stop: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"voss", "status"})
		if err != nil || cmd.Kind != commandVoss || cmd.Subcommand != "status" {
			t.Fatalf("unexpected voss status: %#v, err=%v", cmd, err)
		}
		if _, err := parseArgs([]string{"voss"}); err == nil {
			t.Fatalf("expected error for missing voss subcommand")
		}
	})

	t.Run("tools, babas, open, close, reload, diagnose", func(t *testing.T) {
		cmd, err := parseArgs([]string{"tools"})
		if err != nil || cmd.Kind != commandTools {
			t.Fatalf("unexpected tools: %#v, err=%v", cmd, err)
		}

		cmd, err = parseArgs([]string{"list", "--all"})
		if err != nil || cmd.Kind != commandList || !cmd.Flags.All {
			t.Fatalf("unexpected babas --all: %#v, err=%v", cmd, err)
		}

		openStudio, err := parseArgs([]string{"open"})
		if err != nil || openStudio.Kind != commandOpen || openStudio.BabaID != "" {
			t.Fatalf("unexpected open studio: %#v, err=%v", openStudio, err)
		}

		openBaba, err := parseArgs([]string{"open", "p-a1"})
		if err != nil || openBaba.Kind != commandOpen || openBaba.BabaID != "p-a1" {
			t.Fatalf("unexpected open baba: %#v, err=%v", openBaba, err)
		}
		newCmd, err := parseArgs([]string{"new", "board", "--folder", "/x"})
		if err != nil || newCmd.Kind != commandNew || newCmd.Text != "board" || newCmd.Flags.Folder != "/x" {
			t.Fatalf("unexpected new: %#v, err=%v", newCmd, err)
		}
		forkCmd, err := parseArgs([]string{"fork", "review", "0"})
		if err != nil || forkCmd.Kind != commandFork || forkCmd.BabaID != "review" || forkCmd.SnapshotGen == nil || *forkCmd.SnapshotGen != 0 {
			t.Fatalf("unexpected fork: %#v, err=%v", forkCmd, err)
		}
		giveCmd, err := parseArgs([]string{"give", "review", "a.js"})
		if err != nil || giveCmd.Kind != commandGive || giveCmd.BabaID != "review" || giveCmd.Text != "a.js" {
			t.Fatalf("unexpected give: %#v, err=%v", giveCmd, err)
		}
		for _, wrong := range [][]string{
			{"open", "board", "--id", "p-custom"}, {"new"}, {"new", "board", "two"}, {"fork"}, {"fork", "review", "two"}, {"fork", "review", "1", "2"},
			{"give", "a.js"}, {"give", "a.js", "--to", "review"},
		} {
			if cmd, err := parseArgs(wrong); err == nil {
				t.Errorf("%v = %#v, want an error", wrong, cmd)
			}
		}
		undoCmd, err := parseArgs([]string{"undo", "review"})
		if err != nil || undoCmd.Kind != commandUndo || undoCmd.BabaID != "review" {
			t.Fatalf("unexpected undo cmd: %#v, err=%v", undoCmd, err)
		}
		resetCmd, err := parseArgs([]string{"reset", "review"})
		if err != nil || resetCmd.Kind != commandReset || resetCmd.BabaID != "review" {
			t.Fatalf("unexpected reset cmd: %#v, err=%v", resetCmd, err)
		}

		cmd, err = parseArgs([]string{"close", "p-a1"})
		if err != nil || cmd.Kind != commandClose || cmd.BabaID != "p-a1" {
			t.Fatalf("unexpected close: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"reload", "p-a1"})
		if err != nil || cmd.Kind != commandReload || cmd.BabaID != "p-a1" {
			t.Fatalf("unexpected reload: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"diagnose", "p-a1"})
		if err != nil || cmd.Kind != commandDiagnose || cmd.BabaID != "p-a1" {
			t.Fatalf("unexpected diagnose p-a1: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"diagnose"})
		if err != nil || cmd.Kind != commandDiagnose || cmd.BabaID != "" {
			t.Fatalf("unexpected diagnose all: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"journal"})
		if err != nil || cmd.Kind != commandJournal || cmd.BabaID != "" || cmd.Text != "" {
			t.Fatalf("unexpected journal read-all: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"notes", "journal"})
		if err != nil || cmd.Kind != commandJournal || cmd.BabaID != "notes" || cmd.Text != "" {
			t.Fatalf("unexpected journal read: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"p-a1", "journal", "add refused me", "twice", "--json"})
		if err != nil || cmd.Kind != commandJournal || cmd.BabaID != "p-a1" || cmd.Text != "add refused me twice" || !cmd.Flags.JSON {
			t.Fatalf("unexpected journal write: %#v, err=%v", cmd, err)
		}
	})

	t.Run("view and act forms", func(t *testing.T) {
		viewCmd, err := parseArgs([]string{"p-a1", "/archive", "--full"})
		if err != nil {
			t.Fatalf("view parse error: %v", err)
		}
		if viewCmd.Kind != commandView || viewCmd.BabaID != "p-a1" || viewCmd.Route != "/archive" || !viewCmd.Flags.Full {
			t.Fatalf("unexpected view: %#v", viewCmd)
		}

		actJSON, err := parseArgs([]string{"p-a1", "add", "--gen", "2", `{"text":"hi"}`})
		if err != nil {
			t.Fatalf("act JSON parse error: %v", err)
		}
		if actJSON.Kind != commandAct || actJSON.BabaID != "p-a1" || actJSON.Action != "add" ||
			actJSON.Flags.Gen == nil || *actJSON.Flags.Gen != 2 ||
			!reflect.DeepEqual(actJSON.Payload, map[string]any{"text": "hi"}) {
			t.Fatalf("unexpected act JSON: %#v", actJSON)
		}

		actRouteKV, err := parseArgs([]string{"p-b2", "/", "add_card", "title=Ship it", "col=todo", "--gen", "4"})
		if err != nil {
			t.Fatalf("act route k=v parse error: %v", err)
		}
		if actRouteKV.Kind != commandAct || actRouteKV.BabaID != "p-b2" || actRouteKV.Route != "/" ||
			actRouteKV.Action != "add_card" || actRouteKV.Flags.Gen == nil || *actRouteKV.Flags.Gen != 4 ||
			!reflect.DeepEqual(actRouteKV.Payload, map[string]any{"title": "Ship it", "col": "todo"}) {
			t.Fatalf("unexpected act route k=v: %#v", actRouteKV)
		}
	})

	t.Run("help, version, and invalid flags", func(t *testing.T) {
		cmd, err := parseArgs(nil)
		if err != nil || cmd.Kind != commandOverview {
			t.Fatalf("empty argv should return the overview: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"-h"})
		if err != nil || cmd.Kind != commandHelp {
			t.Fatalf("-h should return help: %#v, err=%v", cmd, err)
		}
		cmd, err = parseArgs([]string{"--version", "--json"})
		if err != nil || cmd.Kind != commandVersion || !cmd.Flags.JSON {
			t.Fatalf("--version --json mismatch: %#v, err=%v", cmd, err)
		}
		if _, err := parseArgs([]string{"p-a1", "add", "--gen", "-1"}); err == nil {
			t.Fatalf("expected error for negative --gen")
		}
		if _, err := parseArgs([]string{"voss", "start", "--port", "70000"}); err == nil {
			t.Fatalf("expected error for out-of-range --port")
		}
	})
}

func TestParseCliArgsBatchExpressions(t *testing.T) {
	parsed, err := parseArgs([]string{
		"--gen", "0",
		"-e", `p-a1 add text="first note"`,
		"-e", `p-a1 add text="second note"`,
		"-e", `p-a1 /`,
	})
	if err != nil {
		t.Fatalf("batch parse error: %v", err)
	}
	if parsed.Kind != commandBatch {
		t.Fatalf("expected batch kind, got %s", parsed.Kind)
	}
	if parsed.Flags.Gen == nil || *parsed.Flags.Gen != 0 {
		t.Fatalf("expected gen=0, got %v", parsed.Flags.Gen)
	}
	wantSteps := []contracts.ApiBatchStep{
		{Kind: "act", BabaID: "p-a1", Action: "add", Payload: map[string]any{"text": "first note"}},
		{Kind: "act", BabaID: "p-a1", Action: "add", Payload: map[string]any{"text": "second note"}},
		{Kind: "view", BabaID: "p-a1", Route: "/"},
	}
	if !reflect.DeepEqual(parsed.Steps, wantSteps) {
		t.Fatalf("batch steps mismatch:\ngot:  %#v\nwant: %#v", parsed.Steps, wantSteps)
	}

	// Verify --gen and --full inside -e steps
	inStep, err := parseArgs([]string{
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

// --- Mock voss test harness ---

type testVossEnv struct {
	dataDir string
	folder  string
	port    int
	token   string
	server  *httptest.Server
}

func setupMockVoss(t *testing.T, handler http.HandlerFunc) *testVossEnv {
	t.Helper()
	dataDir := t.TempDir()
	folder := filepath.Join(t.TempDir(), "my-folder")
	token := "test-secret-token"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer "+token {
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"error": map[string]any{"code": "E_UNAUTHORIZED", "message": "unauthorized"},
			})
			return
		}
		if r.URL.Path == "/__api/address" { // no word a test uses is a name
			writeJSONResp(w, http.StatusOK, contracts.ApiAddressResponse{})
			return
		}
		handler(w, r)
	}))
	t.Cleanup(srv.Close)

	tcpAddr, ok := srv.Listener.Addr().(*net.TCPAddr)
	if !ok {
		t.Fatalf("expected TCP listener, got %T", srv.Listener.Addr())
	}

	paths := stores.ResolveDataDir(dataDir)
	err := stores.NewFileVossStore(paths).SetRunning(contracts.VossInfo{
		PID:       99999999,
		Port:      tcpAddr.Port,
		Version:   testVersion,
		Token:     token,
		StartedAt: "2026-01-01T00:00:00.000Z",
		DataDir:   dataDir,
	})
	if err != nil {
		t.Fatalf("WriteVossInfo failed: %v", err)
	}

	return &testVossEnv{
		dataDir: dataDir,
		folder:  folder,
		port:    tcpAddr.Port,
		token:   token,
		server:  srv,
	}
}

func (e *testVossEnv) runCLI(args ...string) (int, string, string) {
	return e.runCLIWith(Deps{}, args...)
}

func (e *testVossEnv) runCLIWith(deps Deps, args ...string) (int, string, string) {
	var stdout, stderr bytes.Buffer
	fullArgs := append([]string{"--data", e.dataDir, "--folder", e.folder}, args...)
	deps.Stdout, deps.Stderr = &stdout, &stderr
	code := Run(context.Background(), fullArgs, testDeps(deps))
	return code, stdout.String(), stderr.String()
}

func writeJSONResp(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func sampleStatus(port int, mode contracts.VossRunMode, installed bool) contracts.ApiStatusResponse {
	return contracts.ApiStatusResponse{
		PID:      4242,
		Port:     port,
		Address:  "rocinante",
		Version:  "0.96.0",
		DataDir:  "/tmp/data",
		UptimeMs: 1234,
		VM:       "qjs",
		Mode:     mode,
		Service: contracts.ServiceStatus{
			Supported:      true,
			Platform:       "linux",
			Manager:        contracts.ServiceManagerSystemd,
			Installed:      installed,
			Active:         installed,
			InstallCommand: "baba service install",
			RemoveCommand:  "baba service remove",
		},
		Health: contracts.VossHealth{
			Status:     "ok",
			RSSBytes:   52 * 1024 * 1024,
			CPUPercent: 1.5,
		},
	}
}

// --- CLI execution tests ---

func TestOpenStudioTemporaryAndInstalled(t *testing.T) {
	var env *testVossEnv
	mode := contracts.VossRunModeTemporary
	installed := false

	env = setupMockVoss(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": testVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, mode, installed))
		case r.Method == http.MethodGet && r.URL.Path == "/__api/place":
			path := r.URL.Query().Get("path")
			writeJSONResp(w, http.StatusOK, contracts.ApiPlaceResponse{Kind: contracts.PlaceFolder, Path: path, Name: filepath.Base(path)})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})

	// Temporary voss (text)
	code, out, errOut := env.runCLI("open")
	if code != 0 || errOut != "" {
		t.Fatalf("open temporary failed: code=%d stderr=%q", code, errOut)
	}
	for _, want := range []string{
		"studio:  http://localhost:",
		"/?folder=" + env.folder + "\n",
		"folder:  my-folder (" + env.folder + ")",
		"voss:    temporary (it does not start at login)",
		"tip:     let the voss start at login from Settings",
	} {
		if !strings.Contains(out, want) {
			t.Fatalf("open temporary text missing %q:\n%s", want, out)
		}
	}

	// Temporary voss (--json)
	code, out, errOut = env.runCLI("open", "--json")
	if code != 0 || errOut != "" {
		t.Fatalf("open temporary --json failed: code=%d stderr=%q", code, errOut)
	}
	var parsed map[string]any
	if err := json.Unmarshal([]byte(out), &parsed); err != nil {
		t.Fatalf("invalid JSON from open --json: %v\n%s", err, out)
	}
	if parsed["serviceInstalled"] != false || parsed["serviceSupported"] != true || parsed["mode"] != "temporary" {
		t.Fatalf("unexpected open temporary JSON: %#v", parsed)
	}
	folder, _ := parsed["folder"].(map[string]any)
	if folder["name"] != "my-folder" || folder["path"] != env.folder {
		t.Fatalf("unexpected folder in JSON: %#v", folder)
	}

	// Installed voss (text + json)
	mode = contracts.VossRunModeService
	installed = true
	code, out, errOut = env.runCLI("open")
	if code != 0 || errOut != "" {
		t.Fatalf("open installed failed: code=%d stderr=%q", code, errOut)
	}
	if !strings.Contains(out, "voss:    installed (systemd)") {
		t.Fatalf("expected installed voss line:\n%s", out)
	}
	if strings.Contains(out, "tip:") {
		t.Fatalf("installed voss output should omit the tip:\n%s", out)
	}

	code, out, _ = env.runCLI("open", "--json")
	if code != 0 {
		t.Fatalf("open installed --json failed: code=%d", code)
	}
	parsed = nil
	if err := json.Unmarshal([]byte(out), &parsed); err != nil {
		t.Fatalf("invalid JSON: %v", err)
	}
	if parsed["serviceInstalled"] != true || parsed["mode"] != "service" {
		t.Fatalf("unexpected open installed JSON: %#v", parsed)
	}
}

func TestNewGiveForkListToolsCloseReload(t *testing.T) {
	var env *testVossEnv
	var lastNewReq contracts.ApiNewBabaRequest
	var lastForkBody string
	var lastGiveReq contracts.ApiGiveRequest
	var lastBabasQuery string

	env = setupMockVoss(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": testVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.VossRunModeTemporary, false))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/babas":
			lastNewReq = contracts.ApiNewBabaRequest{}
			_ = json.NewDecoder(r.Body).Decode(&lastNewReq)
			writeJSONResp(w, http.StatusOK, contracts.ApiOpenBabaResponse{
				BabaID:    "p-custom",
				Tool:      "board",
				Status:    contracts.BabaAwake,
				Gen:       0,
				URL:       "http://board.p-custom.localhost:7777/",
				StudioURL: "http://localhost:7777/p/p-custom",
			})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/babas":
			lastBabasQuery = r.URL.RawQuery
			writeJSONResp(w, http.StatusOK, contracts.ApiBabasResponse{
				Notices: []contracts.BabaNotice{
					{Kind: contracts.BabaNoticeOpenedByPerson, BabaID: "p-1", Tool: "imagine", At: "2026-01-01T00:00:00Z"},
				},
				Babas: []contracts.ApiBabaSummary{
					{
						BabaID:    "p-1",
						Tool:      "imagine",
						Status:    contracts.BabaShown,
						Gen:       3,
						Route:     "/",
						StudioURL: "http://localhost:7777/p/p-1",
					},
				},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/tools":
			writeJSONResp(w, http.StatusOK, contracts.ApiToolsResponse{
				Tools: []contracts.ApiToolSummary{
					{
						Name:        "imagine",
						Description: "Make one to lay out what prose hides",
						HasUI:       true,
						Paths:       contracts.DeclaredPaths{Read: []string{"**"}},
					},
					{Name: "torn", Path: "/x/torn.js", Broken: "it names\nno form"},
				},
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/babas/review/give":
			_ = json.NewDecoder(r.Body).Decode(&lastGiveReq)
			writeJSONResp(w, http.StatusOK, contracts.ApiOpenBabaResponse{
				BabaID: "notes-1", Tool: "notes", Status: contracts.BabaAwake, StudioURL: "http://localhost:7777/p/notes-1", Version: "abc123",
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/babas/review/fork":
			body, _ := io.ReadAll(r.Body)
			lastForkBody = string(body)
			writeJSONResp(w, http.StatusOK, contracts.ApiOpenBabaResponse{
				BabaID: "review-2", Tool: "review", Name: "Kiri", Status: contracts.BabaAwake, Gen: 5, StudioURL: "http://localhost:7777/kiri",
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/babas/review/rename":
			var body contracts.ApiRenameBabaRequest
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body.Name == "" {
				body.Name = "Bolu"
			}
			writeJSONResp(w, http.StatusOK, contracts.ApiRenameBabaResponse{OK: true, BabaID: "review-abc", Name: body.Name})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/babas/review/avatar":
			var body contracts.ApiAvatarBabaRequest
			_ = json.NewDecoder(r.Body).Decode(&body)
			if body.SVG == "" {
				body.SVG = "drawn"
			}
			writeJSONResp(w, http.StatusOK, contracts.ApiAvatarBabaResponse{OK: true, BabaID: "review-abc", Name: "Bolu", Problem: body.SVG})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/babas/review/undo":
			writeJSONResp(w, http.StatusOK, undone(r))
		case r.Method == http.MethodGet && r.URL.Path == "/__api/babas/review/snapshots":
			writeJSONResp(w, http.StatusOK, contracts.ApiSnapshotsResponse{BabaID: "review-abc", Snapshots: []contracts.ApiSnapshot{
				{Gen: 5, TakenAt: time.Now().Format(time.RFC3339), Reason: contracts.SnapshotBeforeVersion, Version: "0123456789"},
				{Gen: 3, TakenAt: time.Now().Add(-3 * time.Hour).Format(time.RFC3339), Reason: contracts.SnapshotBeforeReset},
			}})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/babas/review/reset":
			writeJSONResp(w, http.StatusOK, contracts.ApiResetBabaResponse{
				OK: true, BabaID: "review-abc", Tool: "review", Gen: 4,
				CanUndo: true,
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/babas/p-1/close":
			writeJSONResp(w, http.StatusOK, contracts.ApiCloseBabaResponse{OK: true, BabaID: "p-1", Gen: 3, Saved: true})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/babas/p-1/reload":
			writeJSONResp(w, http.StatusOK, contracts.ApiReloadBabaResponse{OK: true, BabaID: "p-1", Tool: "imagine", Gen: 3, Version: "abc123"})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})

	// new <tool or file>
	here := t.TempDir()
	t.Chdir(here)
	for _, name := range []string{"firmware", "folder/x"} {
		if err := os.MkdirAll(filepath.Dir(name), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(name, nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for word, want := range map[string]contracts.ApiNewBabaRequest{
		"board":    {Tool: "board"},
		"folder":   {Tool: "folder"}, // a folder is no file
		"notes.js": {File: filepath.Join(here, "notes.js")},
		"./notes":  {File: filepath.Join(here, "notes")},
		"firmware": {File: filepath.Join(here, "firmware")},
		"/x/a.js":  {File: "/x/a.js"},
	} {
		want.Folder = env.folder
		c, o, e := env.runCLI("new", word)
		if c != 0 || o != "p-custom  board  [awake]  gen=0  http://localhost:7777/p/p-custom\n" || lastNewReq != want {
			t.Fatalf("new %s: code=%d out=%q err=%q asked %+v", word, c, o, e, lastNewReq)
		}
	}

	// fork <baba> [gen]
	for _, one := range []struct {
		args []string
		body string
	}{{[]string{"fork", "review"}, `{}`}, {[]string{"fork", "review", "5"}, `{"gen":5}`}} {
		c, o, e := env.runCLI(one.args...)
		if c != 0 || o != "review-2  review  [awake]  gen=5  http://localhost:7777/kiri\nname: Kiri\n" || lastForkBody != one.body {
			t.Fatalf("%v: code=%d out=%q err=%q asked %s", one.args, c, o, e, lastForkBody)
		}
	}
	if c, _, e := env.runCLI("fork", "review", "three"); c == 0 || !strings.Contains(e, "Not a gen: three. `baba snapshots review` lists them") {
		t.Fatalf("fork at no gen: code=%d err=%q", c, e)
	}

	// give <baba> <file>
	if c, o, e := env.runCLI("give", "review", "notes.js"); c != 0 || o != "notes-1  notes  [awake]  gen=0  http://localhost:7777/p/notes-1\nversion: abc123\n" ||
		lastGiveReq != (contracts.ApiGiveRequest{File: filepath.Join(here, "notes.js")}) {
		t.Fatalf("give: code=%d out=%q err=%q asked %+v", c, o, e, lastGiveReq)
	}
	if c, _, e := env.runCLI("give", "notes.js"); c == 0 || !strings.Contains(e, "Usage: baba give <babaId> <file>") {
		t.Fatalf("give without a file: code=%d err=%q", c, e)
	}

	// reset / undo
	if c, o, _ := env.runCLI("undo", "review"); c != 0 || o != "put back the snapshot of gen 5 in review-abc (review, gen 6)\nWaits. Left.\nthe state before is kept: baba undo review-abc returns to it\n" {
		t.Fatalf("undo failed: code=%d out=%q", c, o)
	}
	if c, o, _ := env.runCLI("undo", "review", "3"); c != 0 || o != "put back the snapshot of gen 3 in review-abc (review, gen 6)\n" {
		t.Fatalf("undo to a gen failed: code=%d out=%q", c, o)
	}
	if c, _, e := env.runCLI("undo", "review", "three"); c == 0 || !strings.Contains(e, "Not a gen: three") {
		t.Fatalf("undo to no gen: code=%d err=%q", c, e)
	}
	if c, o, _ := env.runCLI("snapshots", "review"); c != 0 || o != "  gen=5  just now  before the first write of a new version  version=0123456\n  gen=3  3h ago  before a reset  version=unknown\nput one back: baba undo review-abc <gen>\n" {
		t.Fatalf("snapshots failed: code=%d out=%q", c, o)
	}
	if c, o, _ := env.runCLI("reset", "review"); c != 0 || !strings.Contains(o, "reset review-abc (review, gen 4)\nundo: baba undo review-abc\n") {
		t.Fatalf("reset failed: code=%d out=%q", c, o)
	}

	// rename
	if c, o, _ := env.runCLI("rename", "review", "Audit gate"); c != 0 || o != "renamed review-abc to \"Audit gate\"\n" {
		t.Fatalf("rename failed: code=%d out=%q", c, o)
	}
	if c, o, _ := env.runCLI("rename", "review", ""); c != 0 || o != "renamed review-abc to \"Bolu\"\n" {
		t.Fatalf("rename to nothing failed: code=%d out=%q", c, o)
	}
	if c, _, e := env.runCLI("rename", "review"); c == 0 || !strings.Contains(e, "Usage: baba rename") {
		t.Fatalf("rename without a name: code=%d err=%q", c, e)
	}

	// avatar
	if c, o, _ := env.runCLI("avatar", "review"); c != 0 || o != "Bolu (review-abc) has a new avatar\nnote: drawn\n" {
		t.Fatalf("avatar failed: code=%d out=%q", c, o)
	}
	file := filepath.Join(t.TempDir(), "a.svg")
	if err := os.WriteFile(file, []byte("<svg/>"), 0o644); err != nil {
		t.Fatal(err)
	}
	if c, o, _ := env.runCLI("avatar", "review", file); c != 0 || o != "Bolu (review-abc) has a new avatar\nnote: <svg/>\n" {
		t.Fatalf("avatar from a file failed: code=%d out=%q", c, o)
	}
	if c, _, e := env.runCLI("avatar", "review", file+".gone"); c == 0 || !strings.Contains(e, "no such file") {
		t.Fatalf("avatar from no file: code=%d err=%q", c, e)
	}

	// babas --all
	code, out, _ := env.runCLI("list", "--all")
	if code != 0 || !strings.HasSuffix(lastBabasQuery, "&all=1") {
		t.Fatalf("babas --all failed: code=%d query=%q", code, lastBabasQuery)
	}
	if !strings.Contains(out, "notice: opened by person: imagine (p-1)") ||
		!strings.Contains(out, "  p-1  imagine  [shown]  gen=3  /  http://localhost:7777/p/p-1") {
		t.Fatalf("unexpected babas output:\n%s", out)
	}

	// tools
	code, out, _ = env.runCLI("tools")
	if code != 0 {
		t.Fatalf("tools failed: code=%d", code)
	}
	if !strings.Contains(out, "  imagine — Make one to lay out what prose hides\n  torn  (broken) it names no form  /x/torn.js\n") {
		t.Fatalf("unexpected tools output:\n%s", out)
	}

	// close & reload
	code, out, _ = env.runCLI("close", "p-1")
	if code != 0 || strings.TrimSpace(out) != "closed p-1 (gen 3, saved=true)" {
		t.Fatalf("unexpected close output: code=%d out=%q", code, out)
	}
	code, out, _ = env.runCLI("reload", "p-1")
	if code != 0 || strings.TrimSpace(out) != "reloaded p-1 (imagine, gen 3, version=abc123)" {
		t.Fatalf("unexpected reload output: code=%d out=%q", code, out)
	}
}

func TestViewAndActExitCodes(t *testing.T) {
	var env *testVossEnv
	actMode := "ok"

	env = setupMockVoss(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": testVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.VossRunModeTemporary, false))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/view":
			writeJSONResp(w, http.StatusOK, contracts.ApiViewResponse{
				BabaID: "p-a1",
				Tool:   "notes",
				Result: contracts.ViewReadResult{
					Kind: contracts.ViewReadKindFull,
					Gen:  2,
					View: &contracts.BabaView{
						Route: "/",
						Title: "Notes",
						Facts: map[string]any{"count": 2},
						Actions: []contracts.ActionDescriptor{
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
					BabaID:  "p-a1",
					Tool:    "notes",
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
			case "202":
				writeJSONResp(w, http.StatusAccepted, contracts.ApiActResponse{
					Status: 202, BabaID: "p-a1", Tool: "notes", Gen: 1,
					Waiting: &contracts.HeldCall{
						ID:        "call-1",
						HostCall:  contracts.HostCall{Call: contracts.CallExec, Label: "Post comment", Target: "glab mr note 7"},
						StudioURL: "http://localhost:7777/audit",
					},
				})
			case "422":
				writeJSONResp(w, http.StatusUnprocessableEntity, contracts.ApiActResponse{
					OK:     false,
					Status: 422,
					BabaID: "p-a1",
					Tool:   "notes",
					Gen:    2,
					Reason: "title is required",
				})
			case "409-diff":
				writeJSONResp(w, http.StatusConflict, contracts.ApiActResponse{
					OK:          false,
					Status:      409,
					BabaID:      "p-a1",
					Tool:        "notes",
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
			case "409-view":
				writeJSONResp(w, http.StatusConflict, contracts.ApiActResponse{
					OK:          false,
					Status:      409,
					BabaID:      "p-a1",
					Tool:        "notes",
					ExpectedGen: 1,
					CurrentGen:  2,
					ConflictView: &contracts.BabaView{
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

	// act 202 Waiting -> exit 4, naming the call and the place to approve it
	actMode = "202"
	code, out, _ = env.runCLI("p-a1", "add", "--gen", "1")
	if code != 4 || !strings.Contains(out, "202 Waiting notes (p-a1) (gen 1)") || !strings.Contains(out, `"Post comment" → glab mr note 7`) ||
		!strings.Contains(out, "http://localhost:7777/audit") || !strings.Contains(out, "do not repeat the act") {
		t.Fatalf("unexpected act 202: code=%d out=%q", code, out)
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

	// act 409 Conflict with BabaView fallback -> exit 3
	actMode = "409-view"
	code, out, _ = env.runCLI("p-a1", "add", "title=hi", "--gen", "1")
	if code != 3 ||
		!strings.Contains(out, "409 Conflict notes (p-a1): expected gen 1, current gen 2") ||
		!strings.Contains(out, "notes (p-a1) / (gen 2) — Notes") {
		t.Fatalf("unexpected act 409-view: code=%d out=%q", code, out)
	}

	// act 409 Conflict --json -> exit 3
	code, out, _ = env.runCLI("p-a1", "add", "title=hi", "--gen", "1", "--json")
	if code != 3 || !strings.Contains(out, `"status": 409`) {
		t.Fatalf("unexpected act 409 --json: code=%d out=%q", code, out)
	}
}

func TestAddressesAreAskedOfTheVoss(t *testing.T) {
	var viewed contracts.ApiViewRequest
	env := setupMockVoss(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true})
		case "/__api/view":
			_ = json.NewDecoder(r.Body).Decode(&viewed)
			writeJSONResp(w, http.StatusOK, contracts.ApiViewResponse{BabaID: viewed.BabaID, Tool: "notes"})
		}
	})
	inner := env.server.Config.Handler
	env.server.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/__api/address" {
			inner.ServeHTTP(w, r)
			return
		}
		switch r.URL.Query().Get("target") {
		case "cl/foru":
			writeJSONResp(w, http.StatusOK, contracts.ApiAddressResponse{BabaID: "p-foru"})
		case "twins":
			writeJSONResp(w, http.StatusNotFound, map[string]any{"error": map[string]any{"code": "E_NOT_FOUND", "message": "\"twins\" names 2 babas"}})
		default:
			writeJSONResp(w, http.StatusOK, contracts.ApiAddressResponse{})
		}
	})
	for target, want := range map[string]string{"cl/foru": "p-foru", "notes": "notes"} {
		if code, _, errOut := env.runCLI(target); code != 0 || viewed.BabaID != want {
			t.Errorf("%s: viewed %q, code=%d stderr=%q", target, viewed.BabaID, code, errOut)
		}
	}
	if code, _, errOut := env.runCLI("twins"); code != 1 || !strings.Contains(errOut, "names 2 babas") {
		t.Errorf("twins: code=%d stderr=%q", code, errOut)
	}
}

func TestBatchDiagnose(t *testing.T) {
	var env *testVossEnv
	batchMode := "ok"

	env = setupMockVoss(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": testVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.VossRunModeTemporary, false))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/batch":
			switch batchMode {
			case "ok":
				writeJSONResp(w, http.StatusOK, contracts.ApiBatchResponse{
					OK: true,
					Results: []contracts.ApiBatchStepResult{
						{
							Index:  0,
							Step:   contracts.ApiBatchStep{Kind: "act", BabaID: "p-a1", Action: "add"},
							OK:     true,
							Status: 200,
							Act: &contracts.ApiActResponse{
								OK:      true,
								Status:  200,
								BabaID:  "p-a1",
								Tool:    "notes",
								Gen:     1,
								Summary: "added",
							},
						},
						{
							Index:  1,
							Step:   contracts.ApiBatchStep{Kind: "view", BabaID: "p-a1", Route: "/"},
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
							Step:   contracts.ApiBatchStep{Kind: "act", BabaID: "p-a1", Action: "add"},
							OK:     false,
							Status: 422,
							Act: &contracts.ApiActResponse{
								OK:     false,
								Status: 422,
								BabaID: "p-a1",
								Tool:   "notes",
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
							Step:   contracts.ApiBatchStep{Kind: "act", BabaID: "p-a1", Action: "add"},
							OK:     false,
							Status: 409,
							Act: &contracts.ApiActResponse{
								OK:          false,
								Status:      409,
								BabaID:      "p-a1",
								Tool:        "notes",
								ExpectedGen: 0,
								CurrentGen:  2,
								ConflictView: &contracts.BabaView{
									Route: "/",
									Title: "Notes",
									Facts: map[string]any{"count": 2},
								},
							},
						},
					},
				})
			}
		case r.Method == http.MethodGet && r.URL.Path == "/__api/diagnose":
			writeJSONResp(w, http.StatusOK, contracts.ApiDiagnoseResponse{
				BabaID: r.URL.Query().Get("babaId"),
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

	// diagnose specific baba & all babas
	code, out, _ = env.runCLI("diagnose", "p-a1")
	if code != 0 || !strings.Contains(out, "scope: p-a1") || !strings.Contains(out, "health: clean") {
		t.Fatalf("unexpected diagnose p-a1: code=%d out=%q", code, out)
	}
	code, out, _ = env.runCLI("diagnose")
	if code != 0 || !strings.Contains(out, "scope: all babas") {
		t.Fatalf("unexpected diagnose all: code=%d out=%q", code, out)
	}
}

func TestVossStatusAndForegroundWiring(t *testing.T) {
	// Stopped voss status -> exit 1
	emptyData := t.TempDir()
	var stdout, stderr bytes.Buffer
	code := Run(context.Background(), []string{"voss", "status", "--data", emptyData}, testDeps(Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	}))
	if code != 1 || !strings.Contains(stdout.String(), "voss: stopped") {
		t.Fatalf("expected stopped voss exit 1, got code=%d out=%q", code, stdout.String())
	}

	stdout.Reset()
	code = Run(context.Background(), []string{"voss", "status", "--data", emptyData, "--json"}, testDeps(Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	}))
	if code != 1 || !strings.Contains(stdout.String(), `"running": false`) || !strings.Contains(stdout.String(), `"dataDir": `) {
		t.Fatalf("expected stopped voss JSON exit 1, got code=%d out=%q", code, stdout.String())
	}

	// Running voss status -> exit 0
	var env *testVossEnv
	env = setupMockVoss(t, func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet && r.URL.Path == "/__api/ping" {
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": testVersion})
			return
		}
		if r.Method == http.MethodGet && r.URL.Path == "/__api/status" {
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.VossRunModeService, true))
			return
		}
		w.WriteHeader(http.StatusNotFound)
	})
	code, out, errOut := env.runCLI("voss", "status")
	if code != 0 || errOut != "" {
		t.Fatalf("voss status running failed: code=%d stderr=%q", code, errOut)
	}
	if !strings.Contains(out, "voss: running http://localhost:") ||
		!strings.Contains(out, "mode=service pid=4242 rss=52.0MB cpu=1.5%\n") {
		t.Fatalf("unexpected voss status output:\n%s", out)
	}

	code, out, _ = env.runCLI("voss", "status", "--json")
	if code != 0 || !strings.Contains(out, `"running": true`) || !strings.Contains(out, `"vm": "qjs"`) {
		t.Fatalf("unexpected voss status --json output:\n%s", out)
	}

	// Foreground voss wiring via Deps.RunForegroundVoss
	var gotData, gotFolder string
	var gotPort *int
	stdout.Reset()
	stderr.Reset()
	code = Run(context.Background(), []string{
		"voss", "start", "--foreground",
		"--data", emptyData,
		"--folder", "/tmp/work",
		"--port", "8899",
	}, testDeps(Deps{
		Stdout: &stdout,
		Stderr: &stderr,
		RunForegroundVoss: func(_ context.Context, dataDir, folder string, port *int) error {
			gotData = dataDir
			gotFolder = folder
			gotPort = port
			return nil
		},
	}))
	if code != 0 || stderr.String() != "" {
		t.Fatalf("voss start --foreground failed: code=%d stderr=%q", code, stderr.String())
	}
	if gotData != emptyData || gotFolder != "/tmp/work" || gotPort == nil || *gotPort != 8899 {
		t.Fatalf("unexpected RunForegroundVoss args: dataDir=%q folder=%q port=%v", gotData, gotFolder, gotPort)
	}

	// Foreground voss error propagation -> exit 1
	stderr.Reset()
	code = Run(context.Background(), []string{"voss", "start", "--foreground", "--data", emptyData}, testDeps(Deps{
		Stdout: &stdout,
		Stderr: &stderr,
		RunForegroundVoss: func(_ context.Context, _, _ string, _ *int) error {
			return errors.New("bind failed")
		},
	}))
	if code != 1 || !strings.Contains(stderr.String(), "bind failed") {
		t.Fatalf("expected foreground error exit 1, got code=%d stderr=%q", code, stderr.String())
	}
}

func TestVossStopAndRestart(t *testing.T) {
	// Already stopped
	emptyData := t.TempDir()
	var stdout, stderr bytes.Buffer
	code := Run(context.Background(), []string{"voss", "stop", "--data", emptyData}, testDeps(Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	}))
	if code != 0 || strings.TrimSpace(stdout.String()) != "voss: already stopped" {
		t.Fatalf("unexpected voss stop (already stopped): code=%d out=%q", code, stdout.String())
	}

	// Running voss: stop + restart
	var env *testVossEnv
	shutdownCalled := false
	env = setupMockVoss(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": testVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.VossRunModeTemporary, false))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/shutdown":
			shutdownCalled = true
			writeJSONResp(w, http.StatusOK, map[string]bool{"ok": true})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/restart":
			paths := stores.ResolveDataDir(env.dataDir)
			_ = stores.NewFileVossStore(paths).SetRunning(contracts.VossInfo{
				PID:       99999998,
				Port:      env.port,
				Version:   testVersion,
				Token:     env.token,
				StartedAt: "2026-01-01T00:00:01.000Z",
				DataDir:   env.dataDir,
			})
			writeJSONResp(w, http.StatusOK, contracts.ApiRestartResponse{OK: true, Mode: contracts.VossRunModeTemporary})
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	})

	code, out, errOut := env.runCLI("voss", "stop")
	if code != 0 || errOut != "" || !shutdownCalled || strings.TrimSpace(out) != "voss: stopped (pid=99999999)" {
		t.Fatalf("unexpected voss stop: code=%d shutdown=%v out=%q stderr=%q", code, shutdownCalled, out, errOut)
	}

	code, out, errOut = env.runCLI("voss", "restart")
	if code != 0 || errOut != "" || !strings.Contains(out, "voss: restarted http://localhost:") || !strings.Contains(out, "(pid=99999998)") {
		t.Fatalf("unexpected voss restart: code=%d out=%q stderr=%q", code, out, errOut)
	}
}

func TestVossStopFallbackKillsWedgedProcess(t *testing.T) {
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
		t.Fatalf("listen on a free port: %v", err)
	}
	deadPort := ln.Addr().(*net.TCPAddr).Port
	_ = ln.Close()

	dataDir := t.TempDir()
	paths := stores.ResolveDataDir(dataDir)
	if err := stores.NewFileVossStore(paths).SetRunning(contracts.VossInfo{
		PID:       cmd.Process.Pid,
		Port:      deadPort,
		Version:   testVersion,
		Token:     "tok-dead",
		StartedAt: "2026-01-01T00:00:00.000Z",
		DataDir:   dataDir,
	}); err != nil {
		t.Fatalf("write voss.json: %v", err)
	}

	var stdout, stderr bytes.Buffer
	code := Run(context.Background(), []string{"voss", "stop", "--data", dataDir}, testDeps(Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	}))
	wantOut := fmt.Sprintf("voss: stopped (pid=%d)", cmd.Process.Pid)
	if code != 0 || strings.TrimSpace(stdout.String()) != wantOut || stderr.String() != "" {
		t.Fatalf("unexpected fallback voss stop: code=%d out=%q stderr=%q", code, stdout.String(), stderr.String())
	}

	select {
	case <-waitCh:
	case <-time.After(3 * time.Second):
		t.Fatal("sleep subprocess did not exit after fallback voss stop")
	}

	if remaining, err := stores.NewFileVossStore(paths).Running(); err != nil || remaining != nil {
		t.Fatalf("expected voss.json removed after fallback stop, got (%+v, %v)", remaining, err)
	}
}

func TestVersionAndHelpOutput(t *testing.T) {
	var stdout, stderr bytes.Buffer
	code := Run(context.Background(), []string{"--version"}, testDeps(Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	}))
	if code != 0 || strings.TrimSpace(stdout.String()) != "baba 0.96.0" {
		t.Fatalf("unexpected --version output: code=%d out=%q", code, stdout.String())
	}

	stdout.Reset()
	code = Run(context.Background(), []string{"-v", "--json"}, testDeps(Deps{
		Stdout:  &stdout,
		Stderr:  &stderr,
		Version: "1.2.3",
	}))
	if code != 0 || !strings.Contains(stdout.String(), `"version": "1.2.3"`) {
		t.Fatalf("unexpected -v --json output: code=%d out=%q", code, stdout.String())
	}

	stdout.Reset()
	code = Run(context.Background(), []string{"--help"}, testDeps(Deps{
		Stdout: &stdout,
		Stderr: &stderr,
	}))
	if code != 0 || !strings.Contains(stdout.String(), "baba new <tool or file>") {
		t.Fatalf("unexpected --help output: code=%d out=%q", code, stdout.String())
	}
}

func TestAgentSessionPrefersTheHarnessTranscript(t *testing.T) {
	env := map[string]string{"T3CODE_THREAD_ID": "thread", "CODEX_THREAD_ID": "rollout"}
	if got := agentSession(func(k string) string { return env[k] }); got != "codex:rollout" {
		t.Fatalf("session = %q", got)
	}
	if got := agentSession(func(string) string { return "" }); got != "" {
		t.Fatalf("a person's shell has no session, got %q", got)
	}
}

func TestJournalCommandAndInviteLine(t *testing.T) {
	t.Setenv("CLAUDE_CODE_SESSION_ID", "s-1")
	var env *testVossEnv
	var posted contracts.ApiJournalWriteRequest
	var readQuery string

	env = setupMockVoss(t, func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/__api/ping":
			writeJSONResp(w, http.StatusOK, map[string]any{"ok": true, "bootId": "test", "version": testVersion})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/status":
			writeJSONResp(w, http.StatusOK, sampleStatus(env.port, contracts.VossRunModeTemporary, false))
		case r.Method == http.MethodPost && r.URL.Path == "/__api/journal":
			_ = json.NewDecoder(r.Body).Decode(&posted)
			if posted.Target == "ghost" {
				writeJSONResp(w, http.StatusBadRequest, map[string]any{"error": map[string]any{"code": "E_INVALID_REQUEST", "message": "\"ghost\" is not an open or saved babaId, nor a tool"}})
				return
			}
			writeJSONResp(w, http.StatusOK, contracts.ApiJournalWriteResponse{
				OK:   true,
				File: "/data/state/journals/work.json",
				Entry: contracts.JournalEntry{
					TS: "2026-12-19T12:00:00.000Z", Tool: "notes", BabaID: "p-a1", Text: posted.Text,
					After: &contracts.JournalAnchor{Kind: contracts.AuditKindAct, Target: "add", Outcome: "422"},
				},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/__api/journal":
			readQuery = r.URL.RawQuery
			writeJSONResp(w, http.StatusOK, contracts.ApiJournalResponse{
				File: "/data/state/journals/work.json",
				Entries: []contracts.JournalEntry{
					{TS: "x", Tool: "notes", BabaID: "p-a1", Gen: 2, Text: "add refused me twice", Stale: true},
				},
			})
		case r.Method == http.MethodPost && r.URL.Path == "/__api/act":
			writeJSONResp(w, http.StatusUnprocessableEntity, map[string]any{
				"ok": false, "status": 422, "babaId": "p-a1", "tool": "notes", "gen": 0,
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
	if posted.Target != "p-a1" || posted.Text != "add refused me twice" || posted.Folder == "" || posted.Session != "claude:s-1" {
		t.Fatalf("unexpected journal request: %+v", posted)
	}
	if strings.TrimSpace(out) != "journaled for notes (after act add 422) -> /data/state/journals/work.json" {
		t.Fatalf("unexpected journal write output: %q", out)
	}

	code, _, errOut = env.runCLI("ghost", "journal", "anything")
	if code != 1 || !strings.Contains(errOut, "nor a tool") {
		t.Fatalf("unknown target must fail loudly: code=%d stderr=%q", code, errOut)
	}

	// Read: narrowed to the target, stale entries labelled.
	code, out, _ = env.runCLI("p-a1", "journal")
	if code != 0 || !strings.Contains(readQuery, "target=p-a1") ||
		!strings.Contains(out, "journal: /data/state/journals/work.json") ||
		!strings.Contains(out, "x  notes (p-a1, gen 2)  [before the last rebuild]\n  add refused me twice") {
		t.Fatalf("unexpected journal read: code=%d query=%q out=%q", code, readQuery, out)
	}
	code, _, _ = env.runCLI("journal")
	if code != 0 || strings.Contains(readQuery, "target=") {
		t.Fatalf("bare journal must read the journal of the whole folder: code=%d query=%q", code, readQuery)
	}

	// The invite appears under the refusal that completed the streak, addressed to the same baba.
	code, out, _ = env.runCLI("p-a1", "add", "--gen", "0")
	if code != 2 ||
		!strings.Contains(out, "422 Refused notes (p-a1) (gen 0): bad input\n") ||
		!strings.Contains(out, `baba p-a1 journal "<what you expected, what happened>"`) {
		t.Fatalf("expected the journal invite under the refusal, got code=%d out=%q", code, out)
	}
}

func TestDescribeBaba(t *testing.T) {
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	change := &contracts.BabaChange{By: contracts.AuditActorPerson, Action: "save", Summary: "saved\n2 boards", At: "2026-12-22T09:30:00.000Z"}
	for want, baba := range map[string]contracts.ApiBabaSummary{
		"at desk/x|in /elsewhere": {Folder: "/elsewhere"},
		`at desk/x  "Boards"`:     {Title: "Boards"},
		`Q3 numbers  at desk/x  "Boards"  last change: save by person, 2h ago (saved 2 boards)`:          {Name: "Q3 numbers", Title: "Boards", Change: change},
		"at desk/x  \"Boards\"|runs in another voss on this computer|Waits. There is no firmware at /x.": {Title: "Boards", RunsElsewhere: true, Waits: "There is no firmware at /x."},
	} {
		baba.Address, baba.Folder = "desk/x", cmp.Or(baba.Folder, "/here")
		if got := strings.Join(describeBaba(baba, "/here", now), "|"); got != want {
			t.Errorf("described as %q, want %q", got, want)
		}
	}
	for age, want := range map[time.Duration]string{30 * time.Second: "just now", 5 * time.Minute: "5m ago", 47 * time.Hour: "47h ago", 72 * time.Hour: "3d ago"} {
		if got := formatAge(age); got != want {
			t.Errorf("%s = %q, want %q", age, got, want)
		}
	}
}

// undone answers an undo: of the newest snapshot, after which the baba waits, or of an older one.
func undone(r *http.Request) contracts.ApiUndoResponse {
	var body contracts.ApiUndoRequest
	_ = json.NewDecoder(r.Body).Decode(&body)
	res := contracts.ApiUndoResponse{OK: true, BabaID: "review-abc", Tool: "review", Gen: 6, Version: "0123456789"}
	if body.Gen != nil {
		res.Snapshot.Gen = *body.Gen
		return res
	}
	res.Snapshot, res.CanUndo, res.Waits = contracts.ApiSnapshot{Gen: 5, Version: "0123456789"}, true, "Left."
	return res
}
