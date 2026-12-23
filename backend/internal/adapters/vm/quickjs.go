// Runs each baba in a QuickJS-NG VM of its own (embedded through wazero). This file holds the limits and starts a VM.
package vm

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	defaultQjsMemoryLimit  = 64 * 1024 * 1024 // 64 MiB per baba VM
	defaultQjsMaxStackSize = 2 * 1024 * 1024  // 2 MiB JS call stack
	defaultQjsBootTimeout  = 10 * time.Second
	defaultQjsExecTimeout  = 10 * time.Second
	defaultQjsWSReadLimit  = 32 * 1024 * 1024 // 32 MiB for states and fs.read results
	defaultQjsChanBuffer   = 64
)

var (
	_ contracts.VMRunner = (*QuickJS)(nil)
	_ contracts.VM       = (*qjsInstance)(nil)
)

// QjsOption configures QuickJS limits and timeouts.
type QjsOption func(*QuickJS)

// WithMemoryLimit sets the QuickJS heap memory limit in bytes for each launched baba VM.
func WithMemoryLimit(bytes int) QjsOption {
	return func(r *QuickJS) {
		if bytes > 0 {
			r.memoryLimit = bytes
		}
	}
}

// WithExecTimeout sets the maximum wall-clock duration a single JS RPC or timer callback may execute before the VM is aborted.
func WithExecTimeout(d time.Duration) QjsOption {
	return func(r *QuickJS) {
		if d > 0 {
			r.execTimeout = d
		}
	}
}

// QuickJS runs one VM per baba.
type QuickJS struct {
	memoryLimit  int
	maxStackSize int
	bootTimeout  time.Duration
	execTimeout  time.Duration
}

// NewQuickJS creates a runner with the default limits.
func NewQuickJS(opts ...QjsOption) *QuickJS {
	r := &QuickJS{
		memoryLimit:  defaultQjsMemoryLimit,
		maxStackSize: defaultQjsMaxStackSize,
		bootTimeout:  defaultQjsBootTimeout,
		execTimeout:  defaultQjsExecTimeout,
	}
	for _, opt := range opts {
		if opt != nil {
			opt(r)
		}
	}
	return r
}

// Name returns "qjs".
func (r *QuickJS) Name() string {
	return "qjs"
}

// Launch connects a new VM to spec.RPCURL, evaluates the program, and begins to answer frames.
func (r *QuickJS) Launch(ctx context.Context, spec contracts.VMSpec) (contracts.VM, error) {
	if spec.RPCURL == "" {
		return nil, errors.New("a VM needs an RPCURL")
	}

	if spec.EntryBundleCode == "" {
		return nil, fmt.Errorf("skill %q has no built program", spec.Skill.Name)
	}
	preparedCode := prepareModuleForSandbox(spec.EntryBundleCode)

	sandboxDir, err := os.MkdirTemp("", "babavoss-qjs-sandbox-*")
	if err != nil {
		return nil, fmt.Errorf("create isolated qjs sandbox dir: %w", err)
	}

	dialCtx, dialCancel := context.WithTimeout(ctx, r.bootTimeout)
	defer dialCancel()

	conn, _, err := websocket.Dial(dialCtx, spec.RPCURL, nil)
	if err != nil {
		_ = os.RemoveAll(sandboxDir)
		return nil, fmt.Errorf("dial rpc %q: %w", spec.RPCURL, err)
	}
	conn.SetReadLimit(defaultQjsWSReadLimit)

	instCtx, instCancel := context.WithCancel(context.Background())
	inst := &qjsInstance{
		id:           "qjs-" + randomHex(4),
		spec:         spec,
		preparedCode: preparedCode,
		sandboxDir:   sandboxDir,
		limits:       r,
		conn:         conn,
		ctx:          instCtx,
		cancel:       instCancel,
		actorCh:      make(chan actorEvent, defaultQjsChanBuffer),
		writeCh:      make(chan contracts.VMToVoss, defaultQjsChanBuffer),
		actorDone:    make(chan struct{}),
		readDone:     make(chan struct{}),
		writeDone:    make(chan struct{}),
		timers:       make(map[int64]*qjsTimer),
	}

	go inst.runWriter()
	go inst.runReader()

	bootCh := make(chan error, 1)
	go inst.runActor(bootCh)

	bootTimer := time.NewTimer(r.bootTimeout)
	defer bootTimer.Stop()

	var bootErr error
	select {
	case bootErr = <-bootCh:
		if bootErr == nil {
			return inst, nil
		}
	case <-ctx.Done():
		bootErr = ctx.Err()
	case <-bootTimer.C:
		bootErr = fmt.Errorf("qjs timed out starting %q after %s", spec.Skill.Name, r.bootTimeout)
	}
	stopCtx, stopCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer stopCancel()
	_ = inst.Stop(stopCtx)
	return nil, bootErr
}

func randomHex(numBytes int) string {
	b := make([]byte, numBytes)
	_, _ = rand.Read(b) // never fails
	return hex.EncodeToString(b)
}
