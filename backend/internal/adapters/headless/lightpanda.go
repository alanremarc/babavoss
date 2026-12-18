// Lightpanda CDP-over-WebSocket HeadlessRuntime adapter.
package headless

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	defaultLightpandaReadyTimeout = 8 * time.Second
	defaultLightpandaPollInterval = 40 * time.Millisecond
)

var (
	_ contracts.HeadlessRuntime  = (*LightpandaRuntime)(nil)
	_ contracts.HeadlessInstance = (*lightpandaInstance)(nil)
)

// LightpandaRuntime launches headless skill pages inside an external Lightpanda CDP browser process.
type LightpandaRuntime struct {
	// BinaryPath overrides env/PATH discovery when non-empty.
	BinaryPath string
	// ReadyTimeout bounds waiting for Lightpanda's /json/version CDP endpoint.
	ReadyTimeout time.Duration
}

// NewLightpandaRuntime returns a LightpandaRuntime with default settings.
func NewLightpandaRuntime() *LightpandaRuntime {
	return &LightpandaRuntime{
		ReadyTimeout: defaultLightpandaReadyTimeout,
	}
}

// Name returns the canonical backend name ("lightpanda").
func (r *LightpandaRuntime) Name() string {
	return "lightpanda"
}

// ResolveBinary returns the configured, env-specified, or PATH-discovered lightpanda executable path.
func (r *LightpandaRuntime) ResolveBinary() (string, bool) {
	if r != nil && strings.TrimSpace(r.BinaryPath) != "" {
		return strings.TrimSpace(r.BinaryPath), true
	}
	if fromEnv := strings.TrimSpace(os.Getenv("SURFACE_LIGHTPANDA_BIN")); fromEnv != "" {
		return fromEnv, true
	}
	path, err := exec.LookPath("lightpanda")
	if err != nil || path == "" {
		return "", false
	}
	return path, true
}

// IsAvailable reports whether a lightpanda binary can be resolved.
func (r *LightpandaRuntime) IsAvailable(_ context.Context) bool {
	_, ok := r.ResolveBinary()
	return ok
}

// Launch spawns `lightpanda serve` on an ephemeral loopback port, connects over CDP WebSocket, and navigates to spec.PageURL.
func (r *LightpandaRuntime) Launch(ctx context.Context, spec contracts.HeadlessLaunchSpec) (contracts.HeadlessInstance, error) {
	bin, ok := r.ResolveBinary()
	if !ok {
		return nil, errors.New("lightpanda binary not found (set SURFACE_LIGHTPANDA_BIN or install lightpanda)")
	}
	if spec.PageURL == "" {
		return nil, errors.New("lightpanda headless launch requires non-empty PageURL")
	}

	cdpPort, err := allocateFreeLoopbackPort()
	if err != nil {
		return nil, fmt.Errorf("allocate ephemeral CDP port: %w", err)
	}

	cmd := exec.Command(bin, "serve", "--host", "127.0.0.1", "--port", strconv.Itoa(cdpPort))
	cmd.Stdout = io.Discard
	cmd.Stderr = io.Discard
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start lightpanda %q: %w", bin, err)
	}

	exited := make(chan error, 1)
	go func() {
		exited <- cmd.Wait()
	}()

	cleanup := func(cdp *cdpClient) {
		if cdp != nil {
			cdp.close()
		}
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		select {
		case <-exited:
		case <-time.After(3 * time.Second):
		}
	}

	readyTimeout := defaultLightpandaReadyTimeout
	if r != nil && r.ReadyTimeout > 0 {
		readyTimeout = r.ReadyTimeout
	}

	wsURL, err := waitForCDPWebSocketURL(ctx, cdpPort, readyTimeout, exited)
	if err != nil {
		cleanup(nil)
		return nil, err
	}

	cdp, err := dialCDPClient(ctx, wsURL)
	if err != nil {
		cleanup(nil)
		return nil, err
	}

	if err := navigateLightpandaCDP(ctx, cdp, spec); err != nil {
		cleanup(cdp)
		return nil, err
	}

	return &lightpandaInstance{
		id:      "lightpanda-" + randomHex(4),
		backend: r.Name(),
		cmd:     cmd,
		cdp:     cdp,
		exited:  exited,
	}, nil
}

func navigateLightpandaCDP(ctx context.Context, cdp *cdpClient, spec contracts.HeadlessLaunchSpec) error {
	created, err := cdp.send(ctx, "Target.createTarget", map[string]any{"url": "about:blank"}, "")
	if err != nil {
		return fmt.Errorf("cdp Target.createTarget: %w", err)
	}
	targetID, _ := created["targetId"].(string)

	attached, err := cdp.send(ctx, "Target.attachToTarget", map[string]any{
		"targetId": targetID,
		"flatten":  true,
	}, "")
	if err != nil {
		return fmt.Errorf("cdp Target.attachToTarget: %w", err)
	}
	sessionID, _ := attached["sessionId"].(string)

	if _, err := cdp.send(ctx, "Page.enable", map[string]any{}, sessionID); err != nil {
		return fmt.Errorf("cdp Page.enable: %w", err)
	}
	if _, err := cdp.send(ctx, "Runtime.enable", map[string]any{}, sessionID); err != nil {
		return fmt.Errorf("cdp Runtime.enable: %w", err)
	}
	if _, err := cdp.send(ctx, "Page.addScriptToEvaluateOnNewDocument", map[string]any{
		"source": "window.__SURFACE_HEADLESS = true;",
	}, sessionID); err != nil {
		return fmt.Errorf("cdp Page.addScriptToEvaluateOnNewDocument: %w", err)
	}

	headlessURL := buildHeadlessPageURL(spec.PageURL, spec.LaunchToken)
	if _, err := cdp.send(ctx, "Page.navigate", map[string]any{"url": headlessURL}, sessionID); err != nil {
		return fmt.Errorf("cdp Page.navigate: %w", err)
	}
	return nil
}

func buildHeadlessPageURL(pageURL, launchToken string) string {
	sep := "?"
	if strings.Contains(pageURL, "?") {
		sep = "&"
	}
	return pageURL + sep + "__headless=1&__token=" + url.QueryEscape(launchToken)
}

func allocateFreeLoopbackPort() (int, error) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	defer ln.Close()

	addr, ok := ln.Addr().(*net.TCPAddr)
	if !ok {
		return 0, errors.New("unexpected non-TCP listener address")
	}
	return addr.Port, nil
}

func waitForCDPWebSocketURL(ctx context.Context, port int, timeout time.Duration, exited <-chan error) (string, error) {
	deadline := time.NewTimer(timeout)
	defer deadline.Stop()
	ticker := time.NewTicker(defaultLightpandaPollInterval)
	defer ticker.Stop()

	client := &http.Client{Timeout: 500 * time.Millisecond}
	endpoint := fmt.Sprintf("http://127.0.0.1:%d/json/version", port)

	tryOnce := func() (string, bool) {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
		if err != nil {
			return "", false
		}
		resp, err := client.Do(req)
		if err != nil {
			return "", false
		}
		defer resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			return "", false
		}
		var payload struct {
			WebSocketDebuggerURL string `json:"webSocketDebuggerUrl"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
			return "", false
		}
		return payload.WebSocketDebuggerURL, payload.WebSocketDebuggerURL != ""
	}

	if wsURL, ok := tryOnce(); ok {
		return wsURL, nil
	}

	for {
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case err := <-exited:
			return "", fmt.Errorf("lightpanda exited before CDP became ready: %w", err)
		case <-deadline.C:
			return "", fmt.Errorf("lightpanda CDP endpoint on 127.0.0.1:%d did not become ready within %s", port, timeout)
		case <-ticker.C:
			if wsURL, ok := tryOnce(); ok {
				return wsURL, nil
			}
		}
	}
}

type cdpResponse struct {
	result map[string]any
	err    error
}

type cdpClient struct {
	conn   *websocket.Conn
	ctx    context.Context
	cancel context.CancelFunc

	seq     atomic.Int64
	writeMu sync.Mutex

	pendingMu sync.Mutex
	pending   map[int64]chan cdpResponse

	readDone  chan struct{}
	closeOnce sync.Once
}

func dialCDPClient(ctx context.Context, wsURL string) (*cdpClient, error) {
	conn, _, err := websocket.Dial(ctx, wsURL, nil)
	if err != nil {
		return nil, fmt.Errorf("connect lightpanda CDP at %q: %w", wsURL, err)
	}
	conn.SetReadLimit(defaultQjsWSReadLimit)

	cctx, cancel := context.WithCancel(context.Background())
	c := &cdpClient{
		conn:     conn,
		ctx:      cctx,
		cancel:   cancel,
		pending:  make(map[int64]chan cdpResponse),
		readDone: make(chan struct{}),
	}
	go c.readLoop()
	return c, nil
}

func (c *cdpClient) readLoop() {
	defer close(c.readDone)
	defer c.failAllPending(errors.New("lightpanda CDP connection closed"))

	for {
		_, data, err := c.conn.Read(c.ctx)
		if err != nil {
			return
		}
		var frame struct {
			ID     *int64         `json:"id"`
			Result map[string]any `json:"result"`
			Error  *struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if err := json.Unmarshal(data, &frame); err != nil || frame.ID == nil {
			continue
		}

		c.pendingMu.Lock()
		ch, ok := c.pending[*frame.ID]
		if ok {
			delete(c.pending, *frame.ID)
		}
		c.pendingMu.Unlock()

		if !ok {
			continue
		}
		if frame.Error != nil {
			msg := frame.Error.Message
			if msg == "" {
				msg = "CDP error"
			}
			ch <- cdpResponse{err: errors.New(msg)}
		} else {
			res := frame.Result
			if res == nil {
				res = map[string]any{}
			}
			ch <- cdpResponse{result: res}
		}
	}
}

func (c *cdpClient) failAllPending(err error) {
	c.pendingMu.Lock()
	defer c.pendingMu.Unlock()
	for id, ch := range c.pending {
		ch <- cdpResponse{err: err}
		delete(c.pending, id)
	}
}

func (c *cdpClient) send(ctx context.Context, method string, params map[string]any, sessionID string) (map[string]any, error) {
	id := c.seq.Add(1)
	if params == nil {
		params = map[string]any{}
	}

	payload := map[string]any{
		"id":     id,
		"method": method,
		"params": params,
	}
	if sessionID != "" {
		payload["sessionId"] = sessionID
	}

	raw, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	ch := make(chan cdpResponse, 1)
	c.pendingMu.Lock()
	c.pending[id] = ch
	c.pendingMu.Unlock()

	c.writeMu.Lock()
	writeErr := c.conn.Write(ctx, websocket.MessageText, raw)
	c.writeMu.Unlock()
	if writeErr != nil {
		c.pendingMu.Lock()
		delete(c.pending, id)
		c.pendingMu.Unlock()
		return nil, writeErr
	}

	select {
	case resp := <-ch:
		return resp.result, resp.err
	case <-ctx.Done():
		c.pendingMu.Lock()
		delete(c.pending, id)
		c.pendingMu.Unlock()
		return nil, ctx.Err()
	}
}

func (c *cdpClient) close() {
	c.closeOnce.Do(func() {
		c.cancel()
		_ = c.conn.Close(websocket.StatusNormalClosure, "stop")
		<-c.readDone
	})
}

type lightpandaInstance struct {
	id      string
	backend string
	cmd     *exec.Cmd
	cdp     *cdpClient
	exited  <-chan error

	stopOnce sync.Once
}

func (inst *lightpandaInstance) ID() string {
	return inst.id
}

func (inst *lightpandaInstance) Backend() string {
	return inst.backend
}

func (inst *lightpandaInstance) Stop(ctx context.Context) error {
	inst.stopOnce.Do(func() {
		if inst.cdp != nil {
			inst.cdp.close()
		}
		if inst.cmd != nil && inst.cmd.Process != nil {
			_ = inst.cmd.Process.Kill()
		}
	})

	if inst.exited == nil {
		return nil
	}
	select {
	case <-inst.exited:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}
