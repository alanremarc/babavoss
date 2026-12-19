package capabilities

import (
	"context"
	"encoding/base64"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type memPermissionStore struct {
	mu      sync.Mutex
	user    contracts.PermissionStoreData
	project map[string]contracts.PermissionStoreData
	local   map[string]contracts.PermissionStoreData
}

func newMemPermissionStore() *memPermissionStore {
	return &memPermissionStore{
		user:    contracts.PermissionStoreData{SchemaVersion: 1, Grants: map[string]contracts.PermissionGrant{}},
		project: make(map[string]contracts.PermissionStoreData),
		local:   make(map[string]contracts.PermissionStoreData),
	}
}

func cloneStoreData(in contracts.PermissionStoreData) contracts.PermissionStoreData {
	out := contracts.PermissionStoreData{
		SchemaVersion: in.SchemaVersion,
		Grants:        make(map[string]contracts.PermissionGrant, len(in.Grants)),
	}
	for k, v := range in.Grants {
		out.Grants[k] = v
	}
	return out
}

func (m *memPermissionStore) Load(ctx context.Context) (contracts.PermissionStoreData, error) {
	return m.LoadLayer(ctx, contracts.LayerUser, "")
}

func (m *memPermissionStore) Save(_ context.Context, data contracts.PermissionStoreData) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.user = cloneStoreData(data)
	return nil
}

func (m *memPermissionStore) GetGrant(_ context.Context, skill string) (*contracts.PermissionGrant, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if g, ok := m.user.Grants[skill]; ok {
		cp := g
		return &cp, nil
	}
	return nil, nil
}

func (m *memPermissionStore) SetGrant(ctx context.Context, skill string, grant contracts.PermissionGrant) error {
	return m.SetLayerGrant(ctx, contracts.LayerUser, skill, grant, "")
}

func (m *memPermissionStore) RevokeGrant(ctx context.Context, skill string) error {
	return m.DeleteLayerGrant(ctx, contracts.LayerUser, skill, "")
}

func (m *memPermissionStore) LoadLayer(_ context.Context, layer contracts.ConfigLayer, projectDir string) (contracts.PermissionStoreData, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	switch layer {
	case contracts.LayerUser:
		return cloneStoreData(m.user), nil
	case contracts.LayerProject:
		if d, ok := m.project[projectDir]; ok {
			return cloneStoreData(d), nil
		}
	case contracts.LayerLocal:
		if d, ok := m.local[projectDir]; ok {
			return cloneStoreData(d), nil
		}
	}
	return contracts.PermissionStoreData{SchemaVersion: 1, Grants: map[string]contracts.PermissionGrant{}}, nil
}

func (m *memPermissionStore) SetLayerGrant(_ context.Context, layer contracts.ConfigLayer, skill string, grant contracts.PermissionGrant, projectDir string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	switch layer {
	case contracts.LayerUser:
		m.user.Grants[skill] = grant
	case contracts.LayerProject:
		d, ok := m.project[projectDir]
		if !ok {
			d = contracts.PermissionStoreData{SchemaVersion: 1, Grants: map[string]contracts.PermissionGrant{}}
		}
		d.Grants[skill] = grant
		m.project[projectDir] = d
	case contracts.LayerLocal:
		d, ok := m.local[projectDir]
		if !ok {
			d = contracts.PermissionStoreData{SchemaVersion: 1, Grants: map[string]contracts.PermissionGrant{}}
		}
		d.Grants[skill] = grant
		m.local[projectDir] = d
	}
	return nil
}

func (m *memPermissionStore) DeleteLayerGrant(_ context.Context, layer contracts.ConfigLayer, skill string, projectDir string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	switch layer {
	case contracts.LayerUser:
		delete(m.user.Grants, skill)
	case contracts.LayerProject:
		if d, ok := m.project[projectDir]; ok {
			delete(d.Grants, skill)
		}
	case contracts.LayerLocal:
		if d, ok := m.local[projectDir]; ok {
			delete(d.Grants, skill)
		}
	}
	return nil
}

func (m *memPermissionStore) LayerFiles(projectDir string) contracts.LayerFiles {
	return contracts.LayerFiles{User: "mem:user", Project: projectDir, Local: projectDir}
}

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
	m.events[event.PageID] = append(m.events[event.PageID], event)
	return nil
}

func (m *memAuditLog) Read(_ context.Context, pageID string) ([]contracts.AuditEvent, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	list := m.events[pageID]
	out := make([]contracts.AuditEvent, len(list))
	copy(out, list)
	return out, nil
}

func strPtr(s string) *string { return &s }

func makeTestSkill(workspace string, caps *contracts.CapabilityDeclarations) contracts.DiscoveredSkill {
	return contracts.DiscoveredSkill{
		Name:         "notes",
		Dir:          filepath.Join(workspace, "skills", "notes"),
		DistDir:      filepath.Join(workspace, "skills", "notes", "dist"),
		EntryPath:    filepath.Join(workspace, "skills", "notes", "surface.ts"),
		Source:       contracts.SkillSourceProject,
		Mode:         contracts.SkillBundlePacked,
		BundleSha256: "sha-v1",
		Manifest: contracts.SurfaceManifest{
			SchemaVersion: 1,
			Name:          "notes",
			Version:       "0.1.0",
			Description:   "Notes",
			Entry:         "./surface.ts",
			Dist:          "./dist",
			Capabilities:  caps,
		},
	}
}

func TestCapabilityDeniedErrorShapeAndUnwrap(t *testing.T) {
	err := NewCapabilityDeniedError(contracts.SurfaceErrorShape{
		Message: "access denied",
	})
	if err.Shape.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("expected default code E_CAPABILITY_DENIED, got %q", err.Shape.Code)
	}
	if !strings.Contains(err.Error(), "access denied") {
		t.Fatalf("unexpected Error(): %q", err.Error())
	}

	var denied *CapabilityDeniedError
	if !errors.As(err, &denied) {
		t.Fatalf("errors.As(*CapabilityDeniedError) failed")
	}
	var unwrapped contracts.SurfaceErrorShape
	if !errors.As(err, &unwrapped) {
		t.Fatalf("errors.As(contracts.SurfaceErrorShape) failed")
	}
	if unwrapped.Code != contracts.E_CAPABILITY_DENIED || unwrapped.Message != "access denied" {
		t.Fatalf("unexpected unwrapped shape: %+v", unwrapped)
	}

	shape, ok := ExtractErrorShape(err)
	if !ok || shape.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("ExtractErrorShape failed: %+v, %v", shape, ok)
	}
	if err.ErrorShape().Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("ErrorShape() mismatch")
	}
}

func TestDefaultDenyPinnedGrantSymlinkEscapeAndAudit(t *testing.T) {
	ctx := context.Background()
	workspace := canonicalizeWorkspace(t.TempDir())
	outside := canonicalizeWorkspace(t.TempDir())

	if err := os.MkdirAll(filepath.Join(workspace, "notes"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("top-secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(workspace, "notes", "escape.txt")); err != nil {
		t.Fatal(err)
	}
	// Dangling symlink pointing to non-existent file outside workspace.
	if err := os.Symlink(filepath.Join(outside, "future-escape.txt"), filepath.Join(workspace, "notes", "dangling.txt")); err != nil {
		t.Fatal(err)
	}

	perms := newMemPermissionStore()
	audit := newMemAuditLog()
	var alerts []contracts.PendingPermissionAlert
	caps := NewDaemonHostCapabilities(perms, audit, func(alert contracts.PendingPermissionAlert) {
		alerts = append(alerts, alert)
	})
	caps.SetGuardrailsProvider(func(context.Context, string) contracts.GuardrailsMode {
		return contracts.GuardrailsStrict
	})
	defer caps.Close()

	declared := &contracts.CapabilityDeclarations{
		FsRead:  &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/notes/**"}},
		FsWrite: &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/notes/**"}},
		Exec:    &contracts.ExecCapabilityScope{Commands: []string{"echo"}},
	}
	skill := makeTestSkill(workspace, declared)
	sctx := contracts.HostSyscallContext{
		PageID:        "p-cap1",
		Skill:         skill,
		WorkspaceRoot: workspace,
	}

	// 1. Default deny before grant.
	_, err := caps.Execute(ctx, contracts.CapFsWrite, contracts.FsWriteParams{
		Path:    "notes/hello.md",
		Content: strPtr("hi"),
	}, sctx)
	var denied *CapabilityDeniedError
	if !errors.As(err, &denied) || denied.Shape.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("expected CapabilityDeniedError on default-deny, got %v", err)
	}
	if len(alerts) != 1 || alerts[0].Capability != contracts.CapFsWrite || alerts[0].Target != "notes/hello.md" {
		t.Fatalf("unexpected onDenied alert: %+v", alerts)
	}

	// 2. Approve pinned grant in project layer.
	if err := perms.SetLayerGrant(ctx, contracts.LayerProject, "notes", contracts.PermissionGrant{
		BundleSha256: "sha-v1",
		GrantedAt:    "2026-12-17T20:00:00Z",
		Mode:         contracts.SkillBundlePacked,
		Capabilities: *declared,
	}, workspace); err != nil {
		t.Fatal(err)
	}

	// 3. Allowed atomic write + read.
	writeRes, err := caps.Execute(ctx, contracts.CapFsWrite, contracts.FsWriteParams{
		Path:    "notes/nested/hello.md",
		Content: strPtr("hello surface"),
	}, sctx)
	if err != nil {
		t.Fatalf("expected write allowed, got %v", err)
	}
	wr := writeRes.(contracts.FsWriteResult)
	if wr.BytesWritten == nil || *wr.BytesWritten != len("hello surface") {
		t.Fatalf("unexpected write result: %+v", wr)
	}

	readRes, err := caps.Execute(ctx, contracts.CapFsRead, contracts.FsReadParams{
		Path: "notes/nested/hello.md",
	}, sctx)
	if err != nil {
		t.Fatalf("expected read allowed, got %v", err)
	}
	rr := readRes.(contracts.FsReadResult)
	if rr.Content == nil || *rr.Content != "hello surface" {
		t.Fatalf("unexpected read content: %+v", rr)
	}

	// 4. Symlink escape outside allowed root is blocked (existing target).
	_, err = caps.Execute(ctx, contracts.CapFsRead, contracts.FsReadParams{
		Path: "notes/escape.txt",
	}, sctx)
	if !errors.As(err, &denied) || denied.Shape.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("expected symlink read blocked, got %v", err)
	}

	// 5. Dangling symlink escape on write is blocked.
	_, err = caps.Execute(ctx, contracts.CapFsWrite, contracts.FsWriteParams{
		Path:    "notes/dangling.txt",
		Content: strPtr("pwned"),
	}, sctx)
	if !errors.As(err, &denied) || denied.Shape.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("expected dangling symlink write blocked, got %v", err)
	}
	if _, statErr := os.Stat(filepath.Join(outside, "future-escape.txt")); !os.IsNotExist(statErr) {
		t.Fatalf("dangling symlink target should not have been created outside workspace")
	}

	// 6. Allowed exec works; unallowlisted exec is blocked.
	execRes, err := caps.Execute(ctx, contracts.CapExec, contracts.ExecParams{
		Command: "echo",
		Args:    []string{"ok"},
	}, sctx)
	if err != nil {
		t.Fatalf("expected echo allowed, got %v", err)
	}
	er := execRes.(contracts.ExecResult)
	if er.ExitCode != 0 || strings.TrimSpace(er.Stdout) != "ok" {
		t.Fatalf("unexpected exec result: %+v", er)
	}

	_, err = caps.Execute(ctx, contracts.CapExec, contracts.ExecParams{
		Command: "ls",
	}, sctx)
	if !errors.As(err, &denied) || denied.Shape.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("expected unallowlisted ls blocked, got %v", err)
	}

	// 7. SHA-256 hash mismatch is denied.
	tamperedCtx := sctx
	tamperedCtx.Skill.BundleSha256 = "sha-tampered"
	_, err = caps.Execute(ctx, contracts.CapFsRead, contracts.FsReadParams{
		Path: "notes/nested/hello.md",
	}, tamperedCtx)
	if !errors.As(err, &denied) || !strings.Contains(denied.Shape.Message, "bundleSha256 mismatch") {
		t.Fatalf("expected bundleSha256 mismatch denial, got %v", err)
	}

	// 8. Verify audit log counts.
	events, err := audit.Read(ctx, "p-cap1")
	if err != nil {
		t.Fatal(err)
	}
	allows, denies := 0, 0
	for _, ev := range events {
		if ev.Kind != contracts.AuditKindSyscall {
			t.Fatalf("expected syscall audit kind, got %q", ev.Kind)
		}
		switch ev.Decision {
		case "allow":
			allows++
		case "deny":
			denies++
		}
	}
	if allows != 3 || denies != 5 {
		t.Fatalf("expected 3 allows and 5 denies, got allows=%d denies=%d", allows, denies)
	}
	if len(alerts) != 5 {
		t.Fatalf("expected 5 onDenied alerts, got %d", len(alerts))
	}
}

func TestAuditFirstDefaultAndLocalRevocation(t *testing.T) {
	ctx := context.Background()
	workspace := canonicalizeWorkspace(t.TempDir())
	if err := os.WriteFile(filepath.Join(workspace, "note.txt"), []byte("hello audit"), 0o644); err != nil {
		t.Fatal(err)
	}

	perms := newMemPermissionStore()
	audit := newMemAuditLog()
	caps := NewDaemonHostCapabilities(perms, audit, nil)
	defer caps.Close()

	declared := &contracts.CapabilityDeclarations{
		FsRead: &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/**"}},
	}
	sctx := contracts.HostSyscallContext{PageID: "p-audit", Skill: makeTestSkill(workspace, declared), WorkspaceRoot: workspace}

	// Default audit mode allows declared read without a manual grant and logs allow.
	res, err := caps.Execute(ctx, contracts.CapFsRead, contracts.FsReadParams{Path: "note.txt"}, sctx)
	if err != nil {
		t.Fatalf("expected declared read allowed in default audit mode, got %v", err)
	}
	rr := res.(contracts.FsReadResult)
	if rr.Content == nil || *rr.Content != "hello audit" {
		t.Fatalf("unexpected read content: %+v", rr)
	}
	events, err := audit.Read(ctx, "p-audit")
	if err != nil || len(events) != 1 || events[0].Decision != "allow" {
		t.Fatalf("expected 1 allow audit event, got %+v (err=%v)", events, err)
	}

	// Local revocation tombstone blocks even in audit mode.
	_ = perms.SetLayerGrant(ctx, contracts.LayerLocal, "notes", contracts.PermissionGrant{
		BundleSha256: "sha-v1",
		GrantedAt:    "2026-12-18T14:00:00Z",
		Revoked:      true,
	}, workspace)
	var denied *CapabilityDeniedError
	if _, err := caps.Execute(ctx, contracts.CapFsRead, contracts.FsReadParams{Path: "note.txt"}, sctx); !errors.As(err, &denied) {
		t.Fatalf("expected local revocation to deny in audit mode, got %v", err)
	}
}

func TestThreeLayerPermissionResolution(t *testing.T) {
	ctx := context.Background()
	workspace := canonicalizeWorkspace(t.TempDir())
	if err := os.WriteFile(filepath.Join(workspace, "a.txt"), []byte("alpha"), 0o600); err != nil {
		t.Fatal(err)
	}

	perms := newMemPermissionStore()
	audit := newMemAuditLog()
	caps := NewDaemonHostCapabilities(perms, audit, nil)
	caps.SetGuardrailsProvider(func(context.Context, string) contracts.GuardrailsMode {
		return contracts.GuardrailsStrict
	})
	defer caps.Close()

	declared := &contracts.CapabilityDeclarations{
		FsRead: &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/**"}},
	}
	skill := makeTestSkill(workspace, declared)
	sctx := contracts.HostSyscallContext{PageID: "p-layers", Skill: skill, WorkspaceRoot: workspace}

	// Grant in project layer -> allowed.
	_ = perms.SetLayerGrant(ctx, contracts.LayerProject, "notes", contracts.PermissionGrant{
		BundleSha256: "sha-v1",
		GrantedAt:    "2026-12-17T20:00:00Z",
		Mode:         contracts.SkillBundlePacked,
		Capabilities: *declared,
	}, workspace)

	if _, err := caps.Execute(ctx, contracts.CapFsRead, map[string]any{"path": "a.txt"}, sctx); err != nil {
		t.Fatalf("expected project grant to allow read, got %v", err)
	}

	// Local revocation tombstone overrides project grant -> denied.
	_ = perms.SetLayerGrant(ctx, contracts.LayerLocal, "notes", contracts.PermissionGrant{
		BundleSha256: "sha-v1",
		GrantedAt:    "2026-12-17T21:00:00Z",
		Revoked:      true,
	}, workspace)

	var denied *CapabilityDeniedError
	if _, err := caps.Execute(ctx, contracts.CapFsRead, map[string]any{"path": "a.txt"}, sctx); !errors.As(err, &denied) {
		t.Fatalf("expected local revocation tombstone to deny read, got %v", err)
	}

	// Global skill uses user layer (not project/local).
	globalSkill := skill
	globalSkill.Source = contracts.SkillSourceGlobal
	globalCtx := contracts.HostSyscallContext{PageID: "p-global", Skill: globalSkill, WorkspaceRoot: workspace}
	if _, err := caps.Execute(ctx, contracts.CapFsRead, map[string]any{"path": "a.txt"}, globalCtx); !errors.As(err, &denied) {
		t.Fatalf("expected global skill without user grant to be denied, got %v", err)
	}
	_ = perms.SetLayerGrant(ctx, contracts.LayerUser, "notes", contracts.PermissionGrant{
		BundleSha256: "sha-v1",
		GrantedAt:    "2026-12-17T21:05:00Z",
		Mode:         contracts.SkillBundlePacked,
		Capabilities: *declared,
	}, "")
	if _, err := caps.Execute(ctx, contracts.CapFsRead, map[string]any{"path": "a.txt"}, globalCtx); err != nil {
		t.Fatalf("expected user grant to allow global skill read, got %v", err)
	}
}

func TestFsReadWriteDeleteAndBase64(t *testing.T) {
	ctx := context.Background()
	workspace := canonicalizeWorkspace(t.TempDir())
	perms := newMemPermissionStore()
	audit := newMemAuditLog()
	caps := NewDaemonHostCapabilities(perms, audit, nil)
	caps.SetGuardrailsProvider(func(context.Context, string) contracts.GuardrailsMode {
		return contracts.GuardrailsStrict
	})
	defer caps.Close()

	declared := &contracts.CapabilityDeclarations{
		FsRead:  &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/**"}},
		FsWrite: &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/**"}},
	}
	skill := makeTestSkill(workspace, declared)
	_ = perms.SetLayerGrant(ctx, contracts.LayerProject, "notes", contracts.PermissionGrant{
		BundleSha256: "sha-v1",
		GrantedAt:    "2026-12-17T20:00:00Z",
		Mode:         contracts.SkillBundlePacked,
		Capabilities: *declared,
	}, workspace)
	sctx := contracts.HostSyscallContext{PageID: "p-fs", Skill: skill, WorkspaceRoot: workspace}

	rawBytes := []byte{0x00, 0x01, 0xfe, 0xff, 'o', 'k'}
	b64 := base64.StdEncoding.EncodeToString(rawBytes)

	// Base64 write.
	wRes, err := caps.Execute(ctx, contracts.CapFsWrite, contracts.FsWriteParams{
		Path:     "bin/data.bin",
		Content:  &b64,
		Encoding: "base64",
	}, sctx)
	if err != nil {
		t.Fatalf("base64 write failed: %v", err)
	}
	if *wRes.(contracts.FsWriteResult).BytesWritten != len(rawBytes) {
		t.Fatalf("unexpected bytes written: %+v", wRes)
	}

	// Base64 read.
	rRes, err := caps.Execute(ctx, contracts.CapFsRead, contracts.FsReadParams{
		Path:     "bin/data.bin",
		Encoding: "base64",
	}, sctx)
	if err != nil {
		t.Fatalf("base64 read failed: %v", err)
	}
	if *rRes.(contracts.FsReadResult).Content != b64 {
		t.Fatalf("base64 content mismatch: got %q, want %q", *rRes.(contracts.FsReadResult).Content, b64)
	}

	// Write a second file and listDir.
	_, err = caps.Execute(ctx, contracts.CapFsWrite, map[string]any{"path": "bin/alpha.txt", "content": "a"}, sctx)
	if err != nil {
		t.Fatal(err)
	}
	listRes, err := caps.Execute(ctx, contracts.CapFsRead, contracts.FsReadParams{
		Path:    "bin",
		ListDir: true,
	}, sctx)
	if err != nil {
		t.Fatalf("listDir failed: %v", err)
	}
	entries := *listRes.(contracts.FsReadResult).Entries
	if !slices.Equal(entries, []string{"alpha.txt", "data.bin"}) {
		t.Fatalf("unexpected sorted entries: %v", entries)
	}

	// Delete using `delete: true` wire param.
	delRes, err := caps.Execute(ctx, contracts.CapFsWrite, map[string]any{
		"path":   "bin/alpha.txt",
		"delete": true,
	}, sctx)
	if err != nil {
		t.Fatalf("delete: true failed: %v", err)
	}
	if !delRes.(contracts.FsWriteResult).Removed {
		t.Fatalf("expected Removed=true")
	}
	if _, statErr := os.Stat(filepath.Join(workspace, "bin", "alpha.txt")); !os.IsNotExist(statErr) {
		t.Fatalf("expected alpha.txt removed")
	}

	// Delete using `Remove: true` typed struct.
	remRes, err := caps.Execute(ctx, contracts.CapFsWrite, contracts.FsWriteParams{
		Path:   "bin/data.bin",
		Remove: true,
	}, sctx)
	if err != nil {
		t.Fatalf("Remove: true failed: %v", err)
	}
	if !remRes.(contracts.FsWriteResult).Removed {
		t.Fatalf("expected Removed=true")
	}
}

func TestFsWatchAndCloseWatches(t *testing.T) {
	ctx := context.Background()
	workspace := canonicalizeWorkspace(t.TempDir())
	watchDir := filepath.Join(workspace, "watched")
	if err := os.MkdirAll(watchDir, 0o755); err != nil {
		t.Fatal(err)
	}

	perms := newMemPermissionStore()
	audit := newMemAuditLog()
	caps := NewDaemonHostCapabilities(perms, audit, nil)
	caps.SetGuardrailsProvider(func(context.Context, string) contracts.GuardrailsMode {
		return contracts.GuardrailsStrict
	})
	defer caps.Close()

	declared := &contracts.CapabilityDeclarations{
		FsWatch: &contracts.FsCapabilityScope{Paths: []string{"$WORKSPACE/watched/**"}},
	}
	skill := makeTestSkill(workspace, declared)
	_ = perms.SetLayerGrant(ctx, contracts.LayerProject, "notes", contracts.PermissionGrant{
		BundleSha256: "sha-v1",
		GrantedAt:    "2026-12-17T20:00:00Z",
		Mode:         contracts.SkillBundlePacked,
		Capabilities: *declared,
	}, workspace)

	eventCh := make(chan contracts.FsWatchEvent, 16)
	sctx := contracts.HostSyscallContext{
		PageID:        "p-watch",
		Skill:         skill,
		WorkspaceRoot: workspace,
		EmitWatchEvent: func(ev contracts.FsWatchEvent) {
			select {
			case eventCh <- ev:
			default:
			}
		},
	}

	res, err := caps.Execute(ctx, contracts.CapFsWatch, contracts.FsWatchParams{Path: "watched"}, sctx)
	if err != nil {
		t.Fatalf("host.fs.watch failed: %v", err)
	}
	watchRes := res.(FsWatchResult)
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

	if err := caps.CloseWatches(ctx, "p-watch"); err != nil {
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
	workspace := canonicalizeWorkspace(t.TempDir())
	outside := canonicalizeWorkspace(t.TempDir())
	if err := os.Symlink(outside, filepath.Join(workspace, "out-link")); err != nil {
		t.Fatal(err)
	}

	perms := newMemPermissionStore()
	audit := newMemAuditLog()
	caps := NewDaemonHostCapabilities(perms, audit, nil)
	caps.SetGuardrailsProvider(func(context.Context, string) contracts.GuardrailsMode {
		return contracts.GuardrailsStrict
	})
	defer caps.Close()

	declared := &contracts.CapabilityDeclarations{
		Exec: &contracts.ExecCapabilityScope{
			Commands: []string{"sh", "false", "sleep"},
			Cwd:      []string{"$WORKSPACE/**"},
		},
	}
	skill := makeTestSkill(workspace, declared)
	_ = perms.SetLayerGrant(ctx, contracts.LayerProject, "notes", contracts.PermissionGrant{
		BundleSha256: "sha-v1",
		GrantedAt:    "2026-12-17T20:00:00Z",
		Mode:         contracts.SkillBundlePacked,
		Capabilities: *declared,
	}, workspace)
	sctx := contracts.HostSyscallContext{PageID: "p-exec", Skill: skill, WorkspaceRoot: workspace}

	// Non-zero exit code returns ExecResult cleanly (not an error).
	res, err := caps.Execute(ctx, contracts.CapExec, contracts.ExecParams{
		Command: "false",
	}, sctx)
	if err != nil {
		t.Fatalf("expected non-zero exit to return ExecResult, got err: %v", err)
	}
	if res.(contracts.ExecResult).ExitCode == 0 {
		t.Fatalf("expected non-zero exitCode from false")
	}

	// Symlink cwd escape outside workspace is denied.
	var denied *CapabilityDeniedError
	_, err = caps.Execute(ctx, contracts.CapExec, contracts.ExecParams{
		Command: "false",
		Cwd:     "out-link",
	}, sctx)
	if !errors.As(err, &denied) || denied.Shape.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("expected cwd symlink escape denied, got %v", err)
	}

	// Timeout returns E_INTERNAL error.
	_, err = caps.Execute(ctx, contracts.CapExec, contracts.ExecParams{
		Command:   "sleep",
		Args:      []string{"5"},
		TimeoutMs: 60,
	}, sctx)
	if !errors.As(err, &denied) || denied.Shape.Code != contracts.E_INTERNAL || !strings.Contains(denied.Shape.Message, "timed out") {
		t.Fatalf("expected exec timeout error, got %v", err)
	}
}

func TestHostNetAllowlistManualRedirectAndAuditSanitization(t *testing.T) {
	ctx := context.Background()
	workspace := canonicalizeWorkspace(t.TempDir())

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

	parsedSrv, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}

	perms := newMemPermissionStore()
	audit := newMemAuditLog()
	caps := NewDaemonHostCapabilities(perms, audit, nil)
	caps.SetGuardrailsProvider(func(context.Context, string) contracts.GuardrailsMode {
		return contracts.GuardrailsStrict
	})
	defer caps.Close()

	declared := &contracts.CapabilityDeclarations{
		Net: &contracts.NetCapabilityScope{
			Hosts: []string{parsedSrv.Host},
		},
	}
	skill := makeTestSkill(workspace, declared)
	_ = perms.SetLayerGrant(ctx, contracts.LayerProject, "notes", contracts.PermissionGrant{
		BundleSha256: "sha-v1",
		GrantedAt:    "2026-12-17T20:00:00Z",
		Mode:         contracts.SkillBundlePacked,
		Capabilities: *declared,
	}, workspace)
	sctx := contracts.HostSyscallContext{PageID: "p-net", Skill: skill, WorkspaceRoot: workspace}

	// Allowed POST with headers, body, and secret query param (stripped in audit).
	res, err := caps.Execute(ctx, contracts.CapNet, contracts.NetParams{
		URL:     srv.URL + "/echo?token=secret123",
		Method:  http.MethodPost,
		Headers: map[string]string{"X-Client": "baba-test"},
		Body:    strPtr("payload"),
	}, sctx)
	if err != nil {
		t.Fatalf("allowed host.net failed: %v", err)
	}
	nr := res.(contracts.NetResult)
	if nr.Status != http.StatusCreated || nr.Body != "method=POST" || nr.Headers["x-test-echo"] != "baba-test" {
		t.Fatalf("unexpected NetResult: %+v", nr)
	}

	// Redirect is NOT followed automatically (returns 302 directly).
	redirRes, err := caps.Execute(ctx, contracts.CapNet, contracts.NetParams{
		URL: srv.URL + "/redirect",
	}, sctx)
	if err != nil {
		t.Fatalf("redirect request failed: %v", err)
	}
	if redirRes.(contracts.NetResult).Status != http.StatusFound {
		t.Fatalf("expected 302 manual redirect status, got %d", redirRes.(contracts.NetResult).Status)
	}

	// Unallowlisted host is denied.
	var denied *CapabilityDeniedError
	_, err = caps.Execute(ctx, contracts.CapNet, contracts.NetParams{
		URL: "https://evil.example.com/data",
	}, sctx)
	if !errors.As(err, &denied) || denied.Shape.Code != contracts.E_CAPABILITY_DENIED {
		t.Fatalf("expected unallowlisted host denied, got %v", err)
	}

	// Audit target must omit query string secrets.
	events, err := audit.Read(ctx, "p-net")
	if err != nil {
		t.Fatal(err)
	}
	if len(events) != 3 {
		t.Fatalf("expected 3 audit events, got %d", len(events))
	}
	if strings.Contains(events[0].Target, "secret123") || !strings.HasSuffix(events[0].Target, "/echo") {
		t.Fatalf("expected sanitized audit target without query string, got %q", events[0].Target)
	}
}
