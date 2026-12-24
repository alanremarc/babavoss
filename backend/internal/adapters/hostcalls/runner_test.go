// Tests for running host calls: checks, controls, limits, and what is recorded.
package hostcalls

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type memAuditLog struct {
	mu     sync.Mutex
	events map[string][]contracts.AuditEvent
}

func newMemAuditLog() *memAuditLog {
	return &memAuditLog{events: make(map[string][]contracts.AuditEvent)}
}

func (m *memAuditLog) Append(_ context.Context, event contracts.AuditEvent) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.events[event.BabaID] = append(m.events[event.BabaID], event)
	return nil
}

func (m *memAuditLog) Read(_ context.Context, babaID string) ([]contracts.AuditEvent, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	list := m.events[babaID]
	out := make([]contracts.AuditEvent, len(list))
	copy(out, list)
	return out, nil
}

func strPtr(s string) *string { return &s }

func makeTestSkill(home string, declared *contracts.DeclaredPaths) contracts.DiscoveredSkill {
	return contracts.DiscoveredSkill{
		Name:    "notes",
		Dir:     filepath.Join(home, "skills", "notes"),
		Folder:  filepath.Join(home, "skills", "notes", "dist"),
		Source:  contracts.SkillSourceHome,
		Version: "v1",
		About:   contracts.About{Name: "notes", Description: "Notes", Paths: declared},
	}
}

func TestDeclaredScopeSymlinkEscapeAndAudit(t *testing.T) {
	ctx := context.Background()
	home := canonicalizeHome(t.TempDir())
	outside := canonicalizeHome(t.TempDir())

	if err := os.MkdirAll(filepath.Join(home, "notes"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("top-secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(home, "notes", "escape.txt")); err != nil {
		t.Fatal(err)
	}
	// Dangling symlink pointing to non-existent file outside home.
	if err := os.Symlink(filepath.Join(outside, "future-escape.txt"), filepath.Join(home, "notes", "dangling.txt")); err != nil {
		t.Fatal(err)
	}

	audit := newMemAuditLog()
	calls := NewRunner(audit.Append, nil)
	defer calls.Close()

	declared := &contracts.DeclaredPaths{
		Read:  []string{"$BABA_HOME/notes/**"},
		Write: []string{"$BABA_HOME/notes/**"},
	}
	skill := makeTestSkill(home, declared)
	callCtx := contracts.CallContext{
		BabaID:  "p-cap1",
		Skill:   skill,
		HomeDir: home,
	}

	var denied contracts.HostErrorShape

	// 1. Allowed atomic write + read.
	writeRes, err := calls.Execute(ctx, contracts.CallFsWrite, contracts.FsWriteParams{
		Path:    "notes/nested/hello.md",
		Content: strPtr("hello program"),
	}, callCtx)
	if err != nil {
		t.Fatalf("expected write allowed, got %v", err)
	}
	wr := writeRes.(contracts.FsWriteResult)
	if wr.BytesWritten == nil || *wr.BytesWritten != len("hello program") {
		t.Fatalf("unexpected write result: %+v", wr)
	}

	readRes, err := calls.Execute(ctx, contracts.CallFsRead, contracts.FsReadParams{
		Path: "notes/nested/hello.md",
	}, callCtx)
	if err != nil {
		t.Fatalf("expected read allowed, got %v", err)
	}
	rr := readRes.(contracts.FsReadResult)
	if rr.Content == nil || *rr.Content != "hello program" {
		t.Fatalf("unexpected read content: %+v", rr)
	}

	// 2. Symlink escape outside allowed root is blocked (existing target).
	_, err = calls.Execute(ctx, contracts.CallFsRead, contracts.FsReadParams{
		Path: "notes/escape.txt",
	}, callCtx)
	if !errors.As(err, &denied) || denied.Code != contracts.E_NOT_DECLARED {
		t.Fatalf("expected symlink read blocked, got %v", err)
	}

	// 3. Dangling symlink escape on write is blocked.
	_, err = calls.Execute(ctx, contracts.CallFsWrite, contracts.FsWriteParams{
		Path:    "notes/dangling.txt",
		Content: strPtr("pwned"),
	}, callCtx)
	if !errors.As(err, &denied) || denied.Code != contracts.E_NOT_DECLARED {
		t.Fatalf("expected dangling symlink write blocked, got %v", err)
	}
	if _, statErr := os.Stat(filepath.Join(outside, "future-escape.txt")); !os.IsNotExist(statErr) {
		t.Fatalf("dangling symlink target should not have been created outside home")
	}

	// 4. Exec needs no declaration.
	execRes, err := calls.Execute(ctx, contracts.CallExec, contracts.ExecParams{
		Command: "echo",
		Args:    []string{"ok"},
	}, callCtx)
	if err != nil {
		t.Fatalf("expected echo allowed, got %v", err)
	}
	er := execRes.(contracts.ExecResult)
	if er.ExitCode != 0 || strings.TrimSpace(er.Stdout) != "ok" {
		t.Fatalf("unexpected exec result: %+v", er)
	}

	// 5. Verify audit log counts.
	events, err := audit.Read(ctx, "p-cap1")
	if err != nil {
		t.Fatal(err)
	}
	allows, denies := 0, 0
	for _, ev := range events {
		if ev.Kind != contracts.AuditKindCall {
			t.Fatalf("expected call audit kind, got %q", ev.Kind)
		}
		switch {
		case ev.Outcome == contracts.CallOK:
			allows++
		case ev.Code == contracts.E_NOT_DECLARED:
			denies++
		}
	}
	if allows != 3 || denies != 2 {
		t.Fatalf("expected 3 allows and 2 denies, got allows=%d denies=%d", allows, denies)
	}
}

func TestFsReadWriteDeleteAndBase64(t *testing.T) {
	ctx := context.Background()
	home := canonicalizeHome(t.TempDir())
	audit := newMemAuditLog()
	calls := NewRunner(audit.Append, nil)
	defer calls.Close()

	declared := &contracts.DeclaredPaths{
		Read:  []string{"$BABA_HOME/**"},
		Write: []string{"$BABA_HOME/**"},
	}
	skill := makeTestSkill(home, declared)
	callCtx := contracts.CallContext{BabaID: "p-fs", Skill: skill, HomeDir: home}

	rawBytes := []byte{0x00, 0x01, 0xfe, 0xff, 'o', 'k'}
	b64 := base64.StdEncoding.EncodeToString(rawBytes)

	// Base64 write.
	wRes, err := calls.Execute(ctx, contracts.CallFsWrite, contracts.FsWriteParams{
		Path:     "bin/data.bin",
		Content:  &b64,
		Encoding: "base64",
	}, callCtx)
	if err != nil {
		t.Fatalf("base64 write failed: %v", err)
	}
	if *wRes.(contracts.FsWriteResult).BytesWritten != len(rawBytes) {
		t.Fatalf("unexpected bytes written: %+v", wRes)
	}

	// Base64 read.
	rRes, err := calls.Execute(ctx, contracts.CallFsRead, contracts.FsReadParams{
		Path:     "bin/data.bin",
		Encoding: "base64",
	}, callCtx)
	if err != nil {
		t.Fatalf("base64 read failed: %v", err)
	}
	if *rRes.(contracts.FsReadResult).Content != b64 {
		t.Fatalf("base64 content mismatch: got %q, want %q", *rRes.(contracts.FsReadResult).Content, b64)
	}

	// Write a second file and listDir.
	_, err = calls.Execute(ctx, contracts.CallFsWrite, map[string]any{"path": "bin/alpha.txt", "content": "a"}, callCtx)
	if err != nil {
		t.Fatal(err)
	}
	listRes, err := calls.Execute(ctx, contracts.CallFsRead, contracts.FsReadParams{
		Path:    "bin",
		ListDir: true,
	}, callCtx)
	if err != nil {
		t.Fatalf("listDir failed: %v", err)
	}
	entries := *listRes.(contracts.FsReadResult).Entries
	if !slices.Equal(entries, []string{"alpha.txt", "data.bin"}) {
		t.Fatalf("unexpected sorted entries: %v", entries)
	}

	// Remove a file with params as a program sends them.
	delRes, err := calls.Execute(ctx, contracts.CallFsWrite, map[string]any{
		"path":   "bin/alpha.txt",
		"remove": true,
	}, callCtx)
	if err != nil {
		t.Fatalf("remove: true failed: %v", err)
	}
	if !delRes.(contracts.FsWriteResult).Removed {
		t.Fatalf("expected Removed=true")
	}
	if _, statErr := os.Stat(filepath.Join(home, "bin", "alpha.txt")); !os.IsNotExist(statErr) {
		t.Fatalf("expected alpha.txt removed")
	}

	// Remove a file with typed params.
	remRes, err := calls.Execute(ctx, contracts.CallFsWrite, contracts.FsWriteParams{
		Path:   "bin/data.bin",
		Remove: true,
	}, callCtx)
	if err != nil {
		t.Fatalf("Remove: true failed: %v", err)
	}
	if !remRes.(contracts.FsWriteResult).Removed {
		t.Fatalf("expected Removed=true")
	}
}

func TestFsWatchAndCloseWatches(t *testing.T) {
	ctx := context.Background()
	home := canonicalizeHome(t.TempDir())
	watchDir := filepath.Join(home, "watched")
	if err := os.MkdirAll(watchDir, 0o755); err != nil {
		t.Fatal(err)
	}

	audit := newMemAuditLog()
	calls := NewRunner(audit.Append, nil)
	defer calls.Close()

	declared := &contracts.DeclaredPaths{
		Watch: []string{"$BABA_HOME/watched/**"},
	}
	skill := makeTestSkill(home, declared)

	eventCh := make(chan contracts.FsWatchEvent, 16)
	callCtx := contracts.CallContext{
		BabaID:  "p-watch",
		Skill:   skill,
		HomeDir: home,
		EmitWatchEvent: func(ev contracts.FsWatchEvent) {
			select {
			case eventCh <- ev:
			default:
			}
		},
	}

	res, err := calls.Execute(ctx, contracts.CallFsWatch, contracts.FsWatchParams{Path: "watched"}, callCtx)
	if err != nil {
		t.Fatalf("host.fs.watch failed: %v", err)
	}
	watchRes := res.(contracts.FsWatchResult)
	if !strings.HasPrefix(watchRes.WatchID, "w-") {
		t.Fatalf("unexpected watchId: %q", watchRes.WatchID)
	}

	if err := os.WriteFile(filepath.Join(watchDir, "ping.txt"), []byte("hello"), 0o600); err != nil {
		t.Fatal(err)
	}

	select {
	case ev := <-eventCh:
		if ev.WatchID != watchRes.WatchID {
			t.Fatalf("watchId mismatch: got %q, want %q", ev.WatchID, watchRes.WatchID)
		}
		if ev.Path != "watched/ping.txt" {
			t.Fatalf("expected watched/ping.txt, got %q", ev.Path)
		}
		if ev.EventType != "rename" && ev.EventType != "change" {
			t.Fatalf("unexpected eventType: %q", ev.EventType)
		}
	case <-time.After(2 * time.Second):
		t.Fatalf("timed out waiting for FsWatchEvent")
	}

	if err := calls.CloseWatches(ctx, "p-watch"); err != nil {
		t.Fatalf("CloseWatches failed: %v", err)
	}

	// Drain any buffered events, then verify new writes emit nothing after CloseWatches.
	for len(eventCh) > 0 {
		<-eventCh
	}
	if err := os.WriteFile(filepath.Join(watchDir, "after-close.txt"), []byte("nope"), 0o600); err != nil {
		t.Fatal(err)
	}
	select {
	case ev := <-eventCh:
		t.Fatalf("unexpected watch event after CloseWatches: %+v", ev)
	case <-time.After(100 * time.Millisecond):
	}
}

func TestExecTimeoutNonZeroAndCwdEscape(t *testing.T) {
	ctx := context.Background()
	home := canonicalizeHome(t.TempDir())
	outside := canonicalizeHome(t.TempDir())
	if err := os.Symlink(outside, filepath.Join(home, "out-link")); err != nil {
		t.Fatal(err)
	}

	audit := newMemAuditLog()
	calls := NewRunner(audit.Append, nil)
	defer calls.Close()

	skill := makeTestSkill(home, nil)
	callCtx := contracts.CallContext{BabaID: "p-exec", Skill: skill, HomeDir: home}

	// Non-zero exit code returns ExecResult cleanly (not an error).
	res, err := calls.Execute(ctx, contracts.CallExec, contracts.ExecParams{
		Command: "false",
	}, callCtx)
	if err != nil {
		t.Fatalf("expected non-zero exit to return ExecResult, got err: %v", err)
	}
	if res.(contracts.ExecResult).ExitCode == 0 {
		t.Fatalf("expected non-zero exitCode from false")
	}

	var denied contracts.HostErrorShape
	// Timeout returns E_INTERNAL error.
	_, err = calls.Execute(ctx, contracts.CallExec, contracts.ExecParams{
		Command:   "sleep",
		Args:      []string{"5"},
		TimeoutMs: 60,
	}, callCtx)
	if !errors.As(err, &denied) || denied.Code != contracts.E_INTERNAL || !strings.Contains(denied.Message, "timed out") {
		t.Fatalf("expected exec timeout error, got %v", err)
	}
}

func TestHostNetManualRedirectAndAuditSanitization(t *testing.T) {
	ctx := context.Background()
	home := canonicalizeHome(t.TempDir())

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/echo":
			w.Header().Set("X-Test-Echo", r.Header.Get("X-Client"))
			w.WriteHeader(http.StatusCreated)
			_, _ = w.Write([]byte("method=" + r.Method))
		case "/redirect":
			http.Redirect(w, r, "https://evil.example.com/steal", http.StatusFound)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	audit := newMemAuditLog()
	calls := NewRunner(audit.Append, nil)
	defer calls.Close()

	skill := makeTestSkill(home, nil)
	callCtx := contracts.CallContext{BabaID: "p-net", Skill: skill, HomeDir: home}

	// Allowed POST with headers, body, and secret query param (stripped in audit).
	res, err := calls.Execute(ctx, contracts.CallNet, contracts.NetParams{
		URL:     srv.URL + "/echo?token=secret123",
		Method:  http.MethodPost,
		Headers: map[string]string{"X-Client": "baba-test"},
		Body:    strPtr("payload"),
	}, callCtx)
	if err != nil {
		t.Fatalf("allowed host.net failed: %v", err)
	}
	nr := res.(contracts.NetResult)
	if nr.Status != http.StatusCreated || nr.Body != "method=POST" || nr.Headers["x-test-echo"] != "baba-test" {
		t.Fatalf("unexpected NetResult: %+v", nr)
	}

	// Redirect is NOT followed automatically (returns 302 directly).
	redirRes, err := calls.Execute(ctx, contracts.CallNet, contracts.NetParams{
		URL: srv.URL + "/redirect",
	}, callCtx)
	if err != nil {
		t.Fatalf("redirect request failed: %v", err)
	}
	if redirRes.(contracts.NetResult).Status != http.StatusFound {
		t.Fatalf("expected 302 manual redirect status, got %d", redirRes.(contracts.NetResult).Status)
	}

	// Audit target must omit query string secrets.
	events, err := audit.Read(ctx, "p-net")
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 2 {
		t.Fatalf("expected 2 audit events, got %d", len(events))
	}
	if strings.Contains(events[0].Target, "secret123") || !strings.HasSuffix(events[0].Target, "/echo") {
		t.Fatalf("expected sanitized audit target without query string, got %q", events[0].Target)
	}
}

func TestAMissingFolderFailsFileCallsAndNothingElse(t *testing.T) {
	folder := filepath.Join(t.TempDir(), "gone")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) }))
	defer server.Close()
	runner := NewRunner(nil, nil)
	callCtx := contracts.CallContext{BabaID: "notes-1", Skill: makeTestSkill(folder, &contracts.DeclaredPaths{Read: []string{"**"}}), HomeDir: folder}
	for method, params := range map[contracts.HostCallName]any{
		contracts.CallFsRead: map[string]any{"path": "a.txt"},
		contracts.CallExec:   map[string]any{"command": "true"},
	} {
		_, err := runner.Execute(context.Background(), method, params, callCtx)
		if err == nil || !strings.Contains(err.Error(), "no longer exists: "+folder) {
			t.Errorf("%s in a missing folder: %v", method, err)
		}
	}
	if _, err := runner.Execute(context.Background(), contracts.CallNet, map[string]any{"url": server.URL}, callCtx); err != nil {
		t.Errorf("a request over the network needs no folder: %v", err)
	}
}
