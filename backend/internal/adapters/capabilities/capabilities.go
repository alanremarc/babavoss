// Audit-first host.* capability executors with symlink-safe canonicalization, 3-layer permissions/revocations, optional guardrails, and audit logging.
package capabilities

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
	"github.com/fsnotify/fsnotify"
)

const (
	defaultExecTimeout = 15 * time.Second
	defaultNetTimeout  = 30 * time.Second
	maxSymlinkHops     = 40
	isoMillisFormat    = "2006-01-02T15:04:05.000Z"
)

// FsWatchResult is returned by host.fs.watch with the allocated watch identifier.
type FsWatchResult struct {
	WatchID string `json:"watchId"`
}

type fsWriteWireParams struct {
	Path     string  `json:"path"`
	Content  *string `json:"content,omitempty"`
	Encoding string  `json:"encoding,omitempty"`
	Remove   bool    `json:"remove,omitempty"`
	Delete   bool    `json:"delete,omitempty"`
}

type netWireParams struct {
	URL       string            `json:"url"`
	Method    string            `json:"method,omitempty"`
	Headers   map[string]string `json:"headers,omitempty"`
	Body      *string           `json:"body,omitempty"`
	TimeoutMs int               `json:"timeoutMs,omitempty"`
}

type activeWatch struct {
	watchID string
	watcher *fsnotify.Watcher
	done    chan struct{}
}

// DaemonHostCapabilities executes policy-gated host.* syscalls with audit logging and watch lifecycle management.
type DaemonHostCapabilities struct {
	permissions        contracts.PermissionStore
	audit              contracts.AuditLog
	onDenied           func(contracts.PendingPermissionAlert)
	guardrailsProvider func(ctx context.Context, projectDir string) contracts.GuardrailsMode
	httpClient         *http.Client

	mu       sync.Mutex
	watches  map[string][]*activeWatch
	watchSeq atomic.Uint64
}

var _ contracts.HostCapabilities = (*DaemonHostCapabilities)(nil)

// NewDaemonHostCapabilities creates an audit-first HostCapabilities executor backed by permission and audit stores.
func NewDaemonHostCapabilities(
	permissions contracts.PermissionStore,
	audit contracts.AuditLog,
	onDenied func(contracts.PendingPermissionAlert),
) *DaemonHostCapabilities {
	return &DaemonHostCapabilities{
		permissions: permissions,
		audit:       audit,
		onDenied:    onDenied,
		httpClient: &http.Client{
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		watches: make(map[string][]*activeWatch),
	}
}

// SetGuardrailsProvider configures a dynamic resolver for the effective GuardrailsMode per project.
func (d *DaemonHostCapabilities) SetGuardrailsProvider(fn func(ctx context.Context, projectDir string) contracts.GuardrailsMode) {
	d.guardrailsProvider = fn
}

// CloseWatches closes all active host.fs.watch handles owned by pageID and waits for their goroutines to exit.
func (d *DaemonHostCapabilities) CloseWatches(_ context.Context, pageID string) error {
	d.mu.Lock()
	handles := d.watches[pageID]
	delete(d.watches, pageID)
	d.mu.Unlock()

	var errs []error
	for _, h := range handles {
		if err := h.watcher.Close(); err != nil {
			errs = append(errs, err)
		}
		<-h.done
	}
	return errors.Join(errs...)
}

// Close closes all active filesystem watches across all pages.
func (d *DaemonHostCapabilities) Close() error {
	d.mu.Lock()
	all := make([]*activeWatch, 0)
	for pageID, handles := range d.watches {
		all = append(all, handles...)
		delete(d.watches, pageID)
	}
	d.mu.Unlock()

	var errs []error
	for _, h := range all {
		if err := h.watcher.Close(); err != nil {
			errs = append(errs, err)
		}
		<-h.done
	}
	return errors.Join(errs...)
}

// Execute validates capability policy across 3 permission layers, executes the host.* syscall, and writes an audit record.
func (d *DaemonHostCapabilities) Execute(
	ctx context.Context,
	method contracts.CapabilityName,
	params any,
	syscallCtx contracts.HostSyscallContext,
) (any, error) {
	start := time.Now()
	canonicalWorkspace := canonicalizeWorkspace(syscallCtx.WorkspaceRoot)

	store, revokedLocally, err := d.loadEffectiveStore(ctx, syscallCtx.Skill, canonicalWorkspace)
	if err != nil {
		return nil, NewCapabilityDeniedError(contracts.SurfaceErrorShape{
			Code:    contracts.E_INTERNAL,
			Message: fmt.Sprintf("failed to load permissions: %v", err),
		})
	}
	guardrailsMode := contracts.GuardrailsAudit
	if d.guardrailsProvider != nil {
		if resolved := d.guardrailsProvider(ctx, canonicalWorkspace); resolved != "" {
			guardrailsMode = resolved
		}
	}

	var (
		fsReadParams  contracts.FsReadParams
		fsWriteParams fsWriteWireParams
		fsWatchParams contracts.FsWatchParams
		execParams    contracts.ExecParams
		netParams     netWireParams

		targetPath          string
		canonicalTargetPath string
		command             string
		cwd                 string
		canonicalCwd        string
		netURL              string
		target              string
	)

	switch method {
	case contracts.CapFsRead:
		fsReadParams, err = decodeFsReadParams(params)
		if err != nil {
			return nil, NewCapabilityDeniedError(contracts.SurfaceErrorShape{
				Code:    contracts.E_INVALID_REQUEST,
				Message: fmt.Sprintf("invalid host.fs.read params: %v", err),
			})
		}
		target = fsReadParams.Path
		if fsReadParams.Path != "" {
			targetPath, canonicalTargetPath, err = resolveCanonicalPath(fsReadParams.Path, canonicalWorkspace)
			if err != nil {
				return nil, d.recordAndDeny(ctx, start, method, target, canonicalWorkspace, syscallCtx, contracts.CapabilityDecision{
					Allowed: false,
					Code:    contracts.E_CAPABILITY_DENIED,
					Reason:  fmt.Sprintf("failed to canonicalize path %q: %v", fsReadParams.Path, err),
				})
			}
		}

	case contracts.CapFsWrite:
		fsWriteParams, err = decodeFsWriteParams(params)
		if err != nil {
			return nil, NewCapabilityDeniedError(contracts.SurfaceErrorShape{
				Code:    contracts.E_INVALID_REQUEST,
				Message: fmt.Sprintf("invalid host.fs.write params: %v", err),
			})
		}
		target = fsWriteParams.Path
		if fsWriteParams.Path != "" {
			targetPath, canonicalTargetPath, err = resolveCanonicalPath(fsWriteParams.Path, canonicalWorkspace)
			if err != nil {
				return nil, d.recordAndDeny(ctx, start, method, target, canonicalWorkspace, syscallCtx, contracts.CapabilityDecision{
					Allowed: false,
					Code:    contracts.E_CAPABILITY_DENIED,
					Reason:  fmt.Sprintf("failed to canonicalize path %q: %v", fsWriteParams.Path, err),
				})
			}
		}

	case contracts.CapFsWatch:
		fsWatchParams, err = decodeFsWatchParams(params)
		if err != nil {
			return nil, NewCapabilityDeniedError(contracts.SurfaceErrorShape{
				Code:    contracts.E_INVALID_REQUEST,
				Message: fmt.Sprintf("invalid host.fs.watch params: %v", err),
			})
		}
		target = fsWatchParams.Path
		if fsWatchParams.Path != "" {
			targetPath, canonicalTargetPath, err = resolveCanonicalPath(fsWatchParams.Path, canonicalWorkspace)
			if err != nil {
				return nil, d.recordAndDeny(ctx, start, method, target, canonicalWorkspace, syscallCtx, contracts.CapabilityDecision{
					Allowed: false,
					Code:    contracts.E_CAPABILITY_DENIED,
					Reason:  fmt.Sprintf("failed to canonicalize path %q: %v", fsWatchParams.Path, err),
				})
			}
		}

	case contracts.CapExec:
		execParams, err = decodeExecParams(params)
		if err != nil {
			return nil, NewCapabilityDeniedError(contracts.SurfaceErrorShape{
				Code:    contracts.E_INVALID_REQUEST,
				Message: fmt.Sprintf("invalid host.exec params: %v", err),
			})
		}
		command = execParams.Command
		target = execParams.Command
		if execParams.Cwd != "" {
			cwd, canonicalCwd, err = resolveCanonicalPath(execParams.Cwd, canonicalWorkspace)
			if err != nil {
				return nil, d.recordAndDeny(ctx, start, method, target, canonicalWorkspace, syscallCtx, contracts.CapabilityDecision{
					Allowed: false,
					Code:    contracts.E_CAPABILITY_DENIED,
					Reason:  fmt.Sprintf("failed to canonicalize cwd %q: %v", execParams.Cwd, err),
				})
			}
		} else {
			cwd = canonicalWorkspace
			canonicalCwd = canonicalWorkspace
		}

	case contracts.CapNet:
		netParams, err = decodeNetParams(params)
		if err != nil {
			return nil, NewCapabilityDeniedError(contracts.SurfaceErrorShape{
				Code:    contracts.E_INVALID_REQUEST,
				Message: fmt.Sprintf("invalid host.net params: %v", err),
			})
		}
		netURL = netParams.URL
		target = sanitizeNetTarget(netParams.URL)
	}

	decision := core.EvaluateCapability(contracts.CapabilityEvalRequest{
		Skill:               syscallCtx.Skill.Name,
		Capability:          method,
		BundleSha256:        syscallCtx.Skill.BundleSha256,
		BundleMode:          syscallCtx.Skill.Mode,
		WorkspaceRoot:       filepath.ToSlash(canonicalWorkspace),
		Declared:            syscallCtx.Skill.Manifest.Capabilities,
		TargetPath:          filepath.ToSlash(targetPath),
		CanonicalTargetPath: filepath.ToSlash(canonicalTargetPath),
		Command:             command,
		Cwd:                 filepath.ToSlash(cwd),
		CanonicalCwd:        filepath.ToSlash(canonicalCwd),
		NetURL:              netURL,
		Guardrails:          guardrailsMode,
		RevokedLocally:      revokedLocally,
	}, store)

	if !decision.Allowed {
		return nil, d.recordAndDeny(ctx, start, method, target, canonicalWorkspace, syscallCtx, decision)
	}

	var result any
	switch method {
	case contracts.CapFsRead:
		result, err = d.execFsRead(fsReadParams, canonicalTargetPath)
	case contracts.CapFsWrite:
		result, err = d.execFsWrite(fsWriteParams, canonicalTargetPath)
	case contracts.CapFsWatch:
		result, err = d.execFsWatch(fsWatchParams, canonicalTargetPath, syscallCtx)
	case contracts.CapExec:
		execCwd := canonicalCwd
		if execCwd == "" {
			execCwd = canonicalWorkspace
		}
		result, err = d.execCommand(ctx, execParams, execCwd)
	case contracts.CapNet:
		result, err = d.execNet(ctx, netParams)
	default:
		return nil, NewCapabilityDeniedError(contracts.SurfaceErrorShape{
			Code:    contracts.E_CAPABILITY_DENIED,
			Message: fmt.Sprintf("unsupported capability %q", method),
		})
	}

	if err != nil {
		var denied *CapabilityDeniedError
		if errors.As(err, &denied) {
			return nil, denied
		}
		return nil, NewCapabilityDeniedError(contracts.SurfaceErrorShape{
			Code:    contracts.E_INTERNAL,
			Message: err.Error(),
		})
	}

	if d.audit != nil {
		if auditErr := d.audit.Append(ctx, contracts.AuditEvent{
			TS:         time.Now().UTC().Format(isoMillisFormat),
			PageID:     syscallCtx.PageID,
			Skill:      syscallCtx.Skill.Name,
			Actor:      contracts.AuditActorSystem,
			ProjectDir: canonicalWorkspace,
			Scope:      auditScope(syscallCtx.Skill.Source),
			Kind:       contracts.AuditKindSyscall,
			Capability: method,
			Target:     target,
			Decision:   "allow",
			LatencyMs:  latencyMs(start),
		}); auditErr != nil {
			return nil, NewCapabilityDeniedError(contracts.SurfaceErrorShape{
				Code:    contracts.E_INTERNAL,
				Message: fmt.Sprintf("failed to append audit event: %v", auditErr),
			})
		}
	}

	return result, nil
}

func (d *DaemonHostCapabilities) recordAndDeny(
	ctx context.Context,
	start time.Time,
	method contracts.CapabilityName,
	target string,
	canonicalWorkspace string,
	syscallCtx contracts.HostSyscallContext,
	decision contracts.CapabilityDecision,
) error {
	nowISO := time.Now().UTC().Format(isoMillisFormat)
	if d.audit != nil {
		_ = d.audit.Append(ctx, contracts.AuditEvent{
			TS:         nowISO,
			PageID:     syscallCtx.PageID,
			Skill:      syscallCtx.Skill.Name,
			Actor:      contracts.AuditActorSystem,
			ProjectDir: canonicalWorkspace,
			Scope:      auditScope(syscallCtx.Skill.Source),
			Kind:       contracts.AuditKindSyscall,
			Capability: method,
			Target:     target,
			Decision:   "deny",
			Reason:     decision.Reason,
			LatencyMs:  latencyMs(start),
		})
	}

	if d.onDenied != nil {
		d.onDenied(contracts.PendingPermissionAlert{
			Skill:      syscallCtx.Skill.Name,
			PageID:     syscallCtx.PageID,
			Capability: method,
			Target:     target,
			Reason:     decision.Reason,
			At:         nowISO,
			ProjectDir: canonicalWorkspace,
			Source:     syscallCtx.Skill.Source,
		})
	}

	code := decision.Code
	if code == "" {
		code = contracts.E_CAPABILITY_DENIED
	}
	return NewCapabilityDeniedError(contracts.SurfaceErrorShape{
		Code:    code,
		Message: decision.Reason,
	})
}

func (d *DaemonHostCapabilities) loadEffectiveStore(
	ctx context.Context,
	skill contracts.DiscoveredSkill,
	canonicalWorkspace string,
) (contracts.PermissionStoreData, bool, error) {
	empty := contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants:        map[string]contracts.PermissionGrant{},
	}
	if d.permissions == nil {
		return empty, false, nil
	}

	var layers core.PermissionLayerInputs

	userData, err := d.permissions.LoadLayer(ctx, contracts.LayerUser, "")
	if err != nil {
		return contracts.PermissionStoreData{}, false, err
	}
	layers.User = &userData

	if skill.Source != contracts.SkillSourceGlobal {
		projectData, err := d.permissions.LoadLayer(ctx, contracts.LayerProject, canonicalWorkspace)
		if err != nil {
			return contracts.PermissionStoreData{}, false, err
		}
		layers.Project = &projectData

		localData, err := d.permissions.LoadLayer(ctx, contracts.LayerLocal, canonicalWorkspace)
		if err != nil {
			return contracts.PermissionStoreData{}, false, err
		}
		layers.Local = &localData
	}

	resolved := core.ResolveSkillPermission(skill.Name, skill.Source, layers)
	grants := make(map[string]contracts.PermissionGrant, 1)
	if resolved.Grant != nil {
		grants[skill.Name] = *resolved.Grant
	}
	return contracts.PermissionStoreData{
		SchemaVersion: 1,
		Grants:        grants,
	}, resolved.RevokedLocally, nil
}

func (d *DaemonHostCapabilities) execFsRead(params contracts.FsReadParams, canonicalPath string) (contracts.FsReadResult, error) {
	if params.ListDir {
		dirEntries, err := os.ReadDir(canonicalPath)
		if err != nil {
			return contracts.FsReadResult{}, err
		}
		names := make([]string, 0, len(dirEntries))
		for _, entry := range dirEntries {
			names = append(names, entry.Name())
		}
		sort.Strings(names)
		return contracts.FsReadResult{
			Path:    params.Path,
			Entries: &names,
		}, nil
	}

	data, err := os.ReadFile(canonicalPath)
	if err != nil {
		return contracts.FsReadResult{}, err
	}

	if params.Encoding == "base64" {
		encoded := base64.StdEncoding.EncodeToString(data)
		return contracts.FsReadResult{
			Path:    params.Path,
			Content: &encoded,
		}, nil
	}

	content := string(data)
	return contracts.FsReadResult{
		Path:    params.Path,
		Content: &content,
	}, nil
}

func (d *DaemonHostCapabilities) execFsWrite(params fsWriteWireParams, canonicalPath string) (contracts.FsWriteResult, error) {
	if params.Remove || params.Delete {
		if err := os.Remove(canonicalPath); err != nil {
			return contracts.FsWriteResult{}, err
		}
		return contracts.FsWriteResult{
			Path:    params.Path,
			Removed: true,
		}, nil
	}

	raw := ""
	if params.Content != nil {
		raw = *params.Content
	}

	var data []byte
	if params.Encoding == "base64" {
		decoded, err := base64.StdEncoding.DecodeString(raw)
		if err != nil {
			return contracts.FsWriteResult{}, fmt.Errorf("invalid base64 content: %w", err)
		}
		data = decoded
	} else {
		data = []byte(raw)
	}

	if err := writeFileAtomic(canonicalPath, data); err != nil {
		return contracts.FsWriteResult{}, err
	}

	written := len(data)
	return contracts.FsWriteResult{
		Path:         params.Path,
		BytesWritten: &written,
	}, nil
}

func (d *DaemonHostCapabilities) execFsWatch(
	params contracts.FsWatchParams,
	canonicalPath string,
	syscallCtx contracts.HostSyscallContext,
) (FsWatchResult, error) {
	watcher, err := fsnotify.NewWatcher()
	if err != nil {
		return FsWatchResult{}, err
	}

	if err := watcher.Add(canonicalPath); err != nil {
		_ = watcher.Close()
		return FsWatchResult{}, err
	}

	watchID := fmt.Sprintf("w-%d", d.watchSeq.Add(1))
	handle := &activeWatch{
		watchID: watchID,
		watcher: watcher,
		done:    make(chan struct{}),
	}

	d.mu.Lock()
	d.watches[syscallCtx.PageID] = append(d.watches[syscallCtx.PageID], handle)
	d.mu.Unlock()

	emit := syscallCtx.EmitWatchEvent
	baseParamPath := params.Path

	go func() {
		defer close(handle.done)
		for {
			select {
			case ev, ok := <-watcher.Events:
				if !ok {
					return
				}
				if emit == nil {
					continue
				}
				eventType := "change"
				if ev.Has(fsnotify.Rename) || ev.Has(fsnotify.Create) || ev.Has(fsnotify.Remove) {
					eventType = "rename"
				}
				emittedPath := baseParamPath
				if rel, relErr := filepath.Rel(canonicalPath, ev.Name); relErr == nil && rel != "" && rel != "." && !strings.HasPrefix(rel, "..") {
					emittedPath = filepath.ToSlash(filepath.Join(baseParamPath, rel))
				}
				emit(contracts.FsWatchEvent{
					WatchID:   watchID,
					Path:      emittedPath,
					EventType: eventType,
				})
			case _, ok := <-watcher.Errors:
				if !ok {
					return
				}
			}
		}
	}()

	return FsWatchResult{WatchID: watchID}, nil
}

func (d *DaemonHostCapabilities) execCommand(
	ctx context.Context,
	params contracts.ExecParams,
	cwd string,
) (contracts.ExecResult, error) {
	timeout := defaultExecTimeout
	if params.TimeoutMs > 0 {
		timeout = time.Duration(params.TimeoutMs) * time.Millisecond
	}

	execCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	cmd := exec.CommandContext(execCtx, params.Command, params.Args...)
	cmd.Dir = cwd

	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	if err != nil {
		if errors.Is(execCtx.Err(), context.DeadlineExceeded) && ctx.Err() == nil {
			return contracts.ExecResult{}, fmt.Errorf("command %q timed out after %dms", params.Command, timeout.Milliseconds())
		}
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			return contracts.ExecResult{
				ExitCode: exitErr.ExitCode(),
				Stdout:   stdout.String(),
				Stderr:   stderr.String(),
			}, nil
		}
		return contracts.ExecResult{}, err
	}

	return contracts.ExecResult{
		ExitCode: 0,
		Stdout:   stdout.String(),
		Stderr:   stderr.String(),
	}, nil
}

func (d *DaemonHostCapabilities) execNet(ctx context.Context, params netWireParams) (contracts.NetResult, error) {
	timeout := defaultNetTimeout
	if params.TimeoutMs > 0 {
		timeout = time.Duration(params.TimeoutMs) * time.Millisecond
	}

	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	method := strings.TrimSpace(params.Method)
	if method == "" {
		method = http.MethodGet
	}

	var bodyReader io.Reader
	if params.Body != nil {
		bodyReader = strings.NewReader(*params.Body)
	}

	req, err := http.NewRequestWithContext(reqCtx, method, params.URL, bodyReader)
	if err != nil {
		return contracts.NetResult{}, err
	}
	for k, v := range params.Headers {
		req.Header.Set(k, v)
	}

	resp, err := d.httpClient.Do(req)
	if err != nil {
		return contracts.NetResult{}, err
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return contracts.NetResult{}, err
	}

	headers := make(map[string]string, len(resp.Header))
	for k, vals := range resp.Header {
		headers[strings.ToLower(k)] = strings.Join(vals, ", ")
	}

	return contracts.NetResult{
		Status:  resp.StatusCode,
		Headers: headers,
		Body:    string(bodyBytes),
	}, nil
}

func canonicalizeWorkspace(workspaceRoot string) string {
	abs, err := filepath.Abs(workspaceRoot)
	if err != nil {
		abs = filepath.Clean(workspaceRoot)
	}
	if canonical, err := filepath.EvalSymlinks(abs); err == nil {
		return canonical
	}
	return abs
}

// resolveCanonicalPath resolves targetPath relative to workspaceRoot and canonicalizes all symlinks,
// including dangling symlinks and nearest existing ancestor directories for not-yet-created targets.
func resolveCanonicalPath(targetPath, workspaceRoot string) (string, string, error) {
	var resolved string
	if filepath.IsAbs(targetPath) {
		resolved = filepath.Clean(targetPath)
	} else {
		resolved = filepath.Clean(filepath.Join(workspaceRoot, targetPath))
	}

	canonical, err := evalSymlinksWithDangling(resolved, 0)
	if err != nil {
		return resolved, "", err
	}
	return resolved, canonical, nil
}

func evalSymlinksWithDangling(path string, hops int) (string, error) {
	if hops > maxSymlinkHops {
		return "", fmt.Errorf("too many symlink levels resolving %q", path)
	}

	cleaned := filepath.Clean(path)
	if canonical, err := filepath.EvalSymlinks(cleaned); err == nil {
		return canonical, nil
	}

	cursor := cleaned
	var missing []string

	for {
		if info, lstatErr := os.Lstat(cursor); lstatErr == nil && info.Mode()&os.ModeSymlink != 0 {
			linkTarget, readErr := os.Readlink(cursor)
			if readErr != nil {
				return "", readErr
			}
			var next string
			if filepath.IsAbs(linkTarget) {
				next = linkTarget
			} else {
				linkDir := filepath.Dir(cursor)
				if canonicalDir, dirErr := evalSymlinksWithDangling(linkDir, hops+1); dirErr == nil {
					linkDir = canonicalDir
				}
				next = filepath.Join(linkDir, linkTarget)
			}
			for i := len(missing) - 1; i >= 0; i-- {
				next = filepath.Join(next, missing[i])
			}
			return evalSymlinksWithDangling(next, hops+1)
		}

		parent := filepath.Dir(cursor)
		if parent == cursor {
			return cleaned, nil
		}

		missing = append(missing, filepath.Base(cursor))
		cursor = parent

		if canonicalParent, err := filepath.EvalSymlinks(cursor); err == nil {
			out := canonicalParent
			for i := len(missing) - 1; i >= 0; i-- {
				out = filepath.Join(out, missing[i])
			}
			return filepath.Clean(out), nil
		}
	}
}

func writeFileAtomic(filePath string, data []byte) error {
	dir := filepath.Dir(filePath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}

	tmp, err := os.CreateTemp(dir, ".baba-tmp-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	closed := false
	cleanup := func() {
		if !closed {
			_ = tmp.Close()
		}
		_ = os.Remove(tmpName)
	}

	if _, err := tmp.Write(data); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Sync(); err != nil {
		cleanup()
		return err
	}
	if err := tmp.Close(); err != nil {
		closed = true
		_ = os.Remove(tmpName)
		return err
	}
	closed = true

	if err := os.Rename(tmpName, filePath); err != nil {
		_ = os.Remove(tmpName)
		return err
	}
	return nil
}

func sanitizeNetTarget(rawURL string) string {
	if rawURL == "" {
		return ""
	}
	u, err := url.Parse(rawURL)
	if err != nil || u.Scheme == "" || u.Host == "" {
		return rawURL
	}
	p := u.Path
	if p == "" {
		p = "/"
	}
	return u.Scheme + "://" + u.Host + p
}

func auditScope(source contracts.SkillSourceKind) string {
	if source == contracts.SkillSourceGlobal {
		return "user"
	}
	return "project"
}

func latencyMs(start time.Time) float64 {
	return math.Round(float64(time.Since(start).Microseconds()) / 1000.0)
}

func decodeStruct[T any](params any) (T, error) {
	var zero T
	if params == nil {
		return zero, nil
	}
	switch v := params.(type) {
	case T:
		return v, nil
	case *T:
		if v == nil {
			return zero, nil
		}
		return *v, nil
	case json.RawMessage:
		if len(bytes.TrimSpace(v)) == 0 {
			return zero, nil
		}
		var out T
		if err := json.Unmarshal(v, &out); err != nil {
			return zero, err
		}
		return out, nil
	case []byte:
		if len(bytes.TrimSpace(v)) == 0 {
			return zero, nil
		}
		var out T
		if err := json.Unmarshal(v, &out); err != nil {
			return zero, err
		}
		return out, nil
	}

	raw, err := json.Marshal(params)
	if err != nil {
		return zero, err
	}
	var out T
	if err := json.Unmarshal(raw, &out); err != nil {
		return zero, err
	}
	return out, nil
}

func decodeFsReadParams(params any) (contracts.FsReadParams, error) {
	return decodeStruct[contracts.FsReadParams](params)
}

func decodeFsWriteParams(params any) (fsWriteWireParams, error) {
	switch v := params.(type) {
	case contracts.FsWriteParams:
		return fsWriteWireParams{
			Path:     v.Path,
			Content:  v.Content,
			Encoding: v.Encoding,
			Remove:   v.Remove,
		}, nil
	case *contracts.FsWriteParams:
		if v == nil {
			return fsWriteWireParams{}, nil
		}
		return fsWriteWireParams{
			Path:     v.Path,
			Content:  v.Content,
			Encoding: v.Encoding,
			Remove:   v.Remove,
		}, nil
	default:
		return decodeStruct[fsWriteWireParams](params)
	}
}

func decodeFsWatchParams(params any) (contracts.FsWatchParams, error) {
	return decodeStruct[contracts.FsWatchParams](params)
}

func decodeExecParams(params any) (contracts.ExecParams, error) {
	return decodeStruct[contracts.ExecParams](params)
}

func decodeNetParams(params any) (netWireParams, error) {
	switch v := params.(type) {
	case contracts.NetParams:
		return netWireParams{
			URL:     v.URL,
			Method:  v.Method,
			Headers: v.Headers,
			Body:    v.Body,
		}, nil
	case *contracts.NetParams:
		if v == nil {
			return netWireParams{}, nil
		}
		return netWireParams{
			URL:     v.URL,
			Method:  v.Method,
			Headers: v.Headers,
			Body:    v.Body,
		}, nil
	default:
		return decodeStruct[netWireParams](params)
	}
}
