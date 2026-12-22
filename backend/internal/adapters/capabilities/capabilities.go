// Host call executor: checks declarations, asks the person's control, runs file, process, and network calls, and records each one.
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

// DaemonHostCapabilities checks, runs, and records host.* calls, and owns file watch lifecycles.
type DaemonHostCapabilities struct {
	audit      contracts.AuditLog
	gate       contracts.CallGate
	httpClient *http.Client

	mu       sync.Mutex
	watches  map[string][]*activeWatch
	watchSeq atomic.Uint64

	blueprintMu sync.Mutex // one write of blueprint state at a time, so none is lost
}

var _ contracts.HostCapabilities = (*DaemonHostCapabilities)(nil)

// NewDaemonHostCapabilities creates an executor that asks gate before running a call and records every call in audit.
// Either may be nil.
func NewDaemonHostCapabilities(audit contracts.AuditLog, gate contracts.CallGate) *DaemonHostCapabilities {
	return &DaemonHostCapabilities{
		audit: audit,
		gate:  gate,
		httpClient: &http.Client{
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		watches: make(map[string][]*activeWatch),
	}
}

// CloseWatches closes all active host.fs.watch actions owned by babaID and waits for their goroutines to exit.
func (d *DaemonHostCapabilities) CloseWatches(_ context.Context, babaID string) error {
	d.mu.Lock()
	actions := d.watches[babaID]
	delete(d.watches, babaID)
	d.mu.Unlock()

	var errs []error
	for _, h := range actions {
		if err := h.watcher.Close(); err != nil {
			errs = append(errs, err)
		}
		<-h.done
	}
	return errors.Join(errs...)
}

// Close closes all active filesystem watches across all babas.
func (d *DaemonHostCapabilities) Close() error {
	d.mu.Lock()
	all := make([]*activeWatch, 0)
	for babaID, actions := range d.watches {
		all = append(all, actions...)
		delete(d.watches, babaID)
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

// preparedCall is a decoded host call: what to check, what to show, and how to run it.
type preparedCall struct {
	target string
	eval   contracts.CapabilityEvalRequest
	run    func(ctx context.Context) (any, error)
}

func invalidParams(method contracts.CapabilityName, err error) error {
	return NewCapabilityDeniedError(contracts.HostErrorShape{
		Code:    contracts.E_INVALID_REQUEST,
		Message: fmt.Sprintf("invalid %s params: %v", method, err),
	})
}

func outsideScope(message string) error {
	return NewCapabilityDeniedError(contracts.HostErrorShape{
		Code:    contracts.E_CAPABILITY_DENIED,
		Message: message,
	})
}

// prepare decodes params and resolves paths. It fills target even when it fails, so the failure can be recorded.
func (d *DaemonHostCapabilities) prepare(
	method contracts.CapabilityName,
	params any,
	label contracts.CallLabel,
	home string,
	syscallCtx contracts.HostSyscallContext,
) (preparedCall, error) {
	call := preparedCall{eval: contracts.CapabilityEvalRequest{
		Skill:      syscallCtx.Skill.Name,
		Capability: method,
		HomeRoot:   filepath.ToSlash(home),
		Declared:   syscallCtx.Skill.Manifest.Capabilities,
	}}

	resolveTarget := func(target string) (string, error) {
		call.target = core.PathTarget(target, label)
		if target == "" {
			return "", nil
		}
		resolved, canonical, err := resolveCanonicalPath(target, home)
		if err != nil {
			return "", outsideScope(fmt.Sprintf("failed to canonicalize path %q: %v", target, err))
		}
		call.eval.TargetPath = filepath.ToSlash(resolved)
		call.eval.CanonicalTargetPath = filepath.ToSlash(canonical)
		return canonical, nil
	}

	switch method {
	case contracts.CapFsRead:
		p, err := decodeStruct[contracts.FsReadParams](params)
		if err != nil {
			return call, invalidParams(method, err)
		}
		canonical, err := resolveTarget(p.Path)
		call.run = func(context.Context) (any, error) { return d.execFsRead(p, canonical) }
		return call, err

	case contracts.CapFsWrite:
		p, err := decodeFsWriteParams(params)
		if err != nil {
			return call, invalidParams(method, err)
		}
		canonical, err := resolveTarget(p.Path)
		call.run = func(context.Context) (any, error) { return d.execFsWrite(p, canonical) }
		return call, err

	case contracts.CapFsWatch:
		p, err := decodeStruct[contracts.FsWatchParams](params)
		if err != nil {
			return call, invalidParams(method, err)
		}
		canonical, err := resolveTarget(p.Path)
		call.run = func(context.Context) (any, error) { return d.execFsWatch(p, canonical, syscallCtx) }
		return call, err

	case contracts.CapExec:
		p, err := decodeStruct[contracts.ExecParams](params)
		if err != nil {
			return call, invalidParams(method, err)
		}
		call.target = core.ExecTarget(p.Command, p.Args, label)
		canonicalCwd := home
		if p.Cwd != "" {
			_, canonicalCwd, err = resolveCanonicalPath(p.Cwd, home)
			if err != nil {
				return call, outsideScope(fmt.Sprintf("failed to canonicalize cwd %q: %v", p.Cwd, err))
			}
		}
		call.eval.Command = p.Command
		call.run = func(ctx context.Context) (any, error) { return d.execCommand(ctx, p, canonicalCwd) }
		return call, nil

	case contracts.CapNet:
		p, err := decodeNetParams(params)
		if err != nil {
			return call, invalidParams(method, err)
		}
		call.target = core.NetTarget(p.Method, p.URL, label)
		call.eval.NetURL = p.URL
		call.run = func(ctx context.Context) (any, error) { return d.execNet(ctx, p) }
		return call, nil

	default:
		if run := d.blueprintCall(method, params, home, syscallCtx); run != nil {
			call.target = core.BlueprintStatePath(syscallCtx.Skill.Name)
			call.run = run
			return call, nil
		}
		return call, outsideScope(fmt.Sprintf("unsupported capability %q", method))
	}
}

// Execute checks a host call against its declaration, applies the person's control, runs it, and records it once.
func (d *DaemonHostCapabilities) Execute(
	ctx context.Context,
	method contracts.CapabilityName,
	params any,
	syscallCtx contracts.HostSyscallContext,
) (any, error) {
	start := time.Now()
	home := canonicalizeHome(syscallCtx.HomeRoot)
	rawLabel, _ := decodeStruct[contracts.CallLabel](params)
	label := core.NormalizeCallLabel(rawLabel)
	if own, ok := core.BlueprintCallLabel(method); ok {
		label = own
	}
	cause := syscallCtx.Cause
	if cause.Actor == "" {
		cause.Actor = contracts.AuditActorSystem
	}

	var waited time.Duration
	call, err := d.prepare(method, params, label, home, syscallCtx)
	if err == nil {
		if decision := core.EvaluateCapability(call.eval); !decision.Allowed {
			err = NewCapabilityDeniedError(contracts.HostErrorShape{Code: decision.Code, Message: decision.Reason})
		}
	}
	if err == nil && d.gate != nil {
		waited, err = d.gate(ctx, contracts.HostCall{
			BabaID:     syscallCtx.BabaID,
			Skill:      syscallCtx.Skill.Name,
			HomeDir:    home,
			Capability: method,
			Label:      label.Label,
			Kind:       label.Kind,
			Target:     call.target,
			Cause:      cause,
		})
	}
	var result any
	if err == nil {
		result, err = call.run(ctx)
	}

	event := contracts.AuditEvent{
		TS:         time.Now().UTC().Format(isoMillisFormat),
		BabaID:     syscallCtx.BabaID,
		Skill:      syscallCtx.Skill.Name,
		Actor:      cause.Actor,
		HomeDir:    home,
		Scope:      auditScope(syscallCtx.Skill.Source),
		Kind:       contracts.AuditKindSyscall,
		Capability: method,
		Label:      label.Label,
		CallKind:   label.Kind,
		Target:     call.target,
		Action:     cause.Action,
		Route:      cause.Route,
		WaitMs:     roundMs(waited),
		LatencyMs:  roundMs(time.Since(start) - waited),
	}
	measure(&event, result, err, label)
	if d.audit != nil {
		// The call has already happened: a log that cannot be written must not report it as failed.
		_ = d.audit.Append(context.WithoutCancel(ctx), event)
	}

	if err != nil {
		shape, ok := ExtractErrorShape(err)
		if !ok {
			shape = contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()}
		}
		return nil, NewCapabilityDeniedError(shape)
	}
	return result, nil
}

// measure fills the outcome, size, and exit code or HTTP status of a finished call. It never copies a body or output.
func measure(event *contracts.AuditEvent, result any, err error, label contracts.CallLabel) {
	event.Outcome = contracts.CallOK
	if err != nil {
		event.Outcome = contracts.CallFailed
		message := err.Error()
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			message = urlErr.Err.Error() // the full message repeats the address, query included
		}
		if shape, ok := ExtractErrorShape(err); ok {
			event.Code = shape.Code
			message = shape.Message
			switch shape.Code {
			case contracts.E_DECLINED:
				event.Outcome = contracts.CallDeclined
			case contracts.E_OFF:
				event.Outcome = contracts.CallOff
			}
		}
		event.Reason = core.CallFailureReason(message, label)
		return
	}

	switch r := result.(type) {
	case contracts.FsReadResult:
		if r.Content != nil {
			event.ResultBytes = len(*r.Content)
		}
		if r.Entries != nil {
			event.ResultBytes = len(strings.Join(*r.Entries, "\n"))
		}
	case contracts.FsWriteResult:
		if r.BytesWritten != nil {
			event.ResultBytes = *r.BytesWritten
		}
	case contracts.ExecResult:
		event.ExitCode = &r.ExitCode
		event.ResultBytes = len(r.Stdout) + len(r.Stderr)
		if r.ExitCode != 0 {
			event.Outcome = contracts.CallFailed
		}
	case contracts.NetResult:
		event.HTTPStatus = r.Status
		event.ResultBytes = len(r.Body)
		if r.Status >= 400 {
			event.Outcome = contracts.CallFailed
		}
	}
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
	action := &activeWatch{
		watchID: watchID,
		watcher: watcher,
		done:    make(chan struct{}),
	}

	d.mu.Lock()
	d.watches[syscallCtx.BabaID] = append(d.watches[syscallCtx.BabaID], action)
	d.mu.Unlock()

	emit := syscallCtx.EmitWatchEvent
	baseParamPath := params.Path

	go func() {
		defer close(action.done)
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

func canonicalizeHome(homeRoot string) string {
	abs, err := filepath.Abs(homeRoot)
	if err != nil {
		abs = filepath.Clean(homeRoot)
	}
	if canonical, err := filepath.EvalSymlinks(abs); err == nil {
		return canonical
	}
	return abs
}

// resolveCanonicalPath resolves targetPath relative to homeRoot and canonicalizes all symlinks,
// including dangling symlinks and nearest existing ancestor directories for not-yet-created targets.
func resolveCanonicalPath(targetPath, homeRoot string) (string, string, error) {
	var resolved string
	if filepath.IsAbs(targetPath) {
		resolved = filepath.Clean(targetPath)
	} else {
		resolved = filepath.Clean(filepath.Join(homeRoot, targetPath))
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

func auditScope(source contracts.SkillSourceKind) string {
	if source == contracts.SkillSourceGlobal {
		return "user"
	}
	return "home"
}

func roundMs(d time.Duration) float64 {
	return math.Round(float64(d.Microseconds()) / 1000.0)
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
