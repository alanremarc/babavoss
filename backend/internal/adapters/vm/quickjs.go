// Runs each baba in a QuickJS-NG VM of its own (embedded through wazero). This file holds the limits and starts a VM.
package vm

import (
	"context"
	"fmt"
	"os"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const (
	defaultQjsMemoryLimit  = 64 * 1024 * 1024 // 64 MiB per baba VM
	defaultQjsMaxStackSize = 2 * 1024 * 1024  // 2 MiB JS call stack
	defaultQjsBootTimeout  = 10 * time.Second
	defaultQjsExecTimeout  = 10 * time.Second
	defaultQjsInboxSize    = 64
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

// WithExecTimeout sets the maximum wall-clock duration a single request, host call result, or timer callback may execute before the VM is aborted.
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

// Launch evaluates the firmware in a new VM and returns once it described itself.
func (r *QuickJS) Launch(ctx context.Context, spec contracts.VMSpec) (contracts.VM, error) {
	if spec.Code == "" {
		return nil, fmt.Errorf("the firmware of %q is empty", spec.Tool.Name)
	}
	sandboxDir, err := os.MkdirTemp("", "babavoss-qjs-sandbox-*")
	if err != nil {
		return nil, fmt.Errorf("create isolated qjs sandbox dir: %w", err)
	}

	instCtx, instCancel := context.WithCancel(context.Background())
	inst := &qjsInstance{
		spec:         spec,
		preparedCode: prepareModuleForSandbox(spec.Code),
		sandboxDir:   sandboxDir,
		limits:       r,
		ctx:          instCtx,
		cancel:       instCancel,
		inbox:        make(chan actorEvent, defaultQjsInboxSize),
		evaluated:    make(chan error, 1),
		ready:        make(chan struct{}),
		actorDone:    make(chan struct{}),
		requests:     make(map[string]chan firmwareReply),
		timers:       make(map[int64]*qjsTimer),
	}
	go inst.runActor()

	if err := inst.start(ctx); err != nil {
		stopCtx, stopCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer stopCancel()
		_ = inst.Stop(stopCtx)
		return nil, err
	}
	return inst, nil
}

// start waits until the firmware is ready and has said what it is.
func (inst *qjsInstance) start(ctx context.Context) error {
	if err := inst.waitReady(ctx); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, inst.limits.bootTimeout)
	defer cancel()
	said, _, err := ask[struct {
		Form  string `json:"form"`
		About any    `json:"about"`
	}](ctx, inst, message{Type: "describe"})
	if err != nil {
		return err
	}
	about, err := core.CheckAbout(said.About)
	inst.description = contracts.Description{Form: said.Form, About: about}
	return err
}

// waitReady waits until the firmware is evaluated and has set window.__baba, which it may do later than at once.
func (inst *qjsInstance) waitReady(ctx context.Context) error {
	limit := inst.limits.bootTimeout
	timer := time.NewTimer(limit)
	defer timer.Stop()
	timedOut := func() error { return fmt.Errorf("qjs timed out starting %q after %s", inst.spec.Tool.Name, limit) }

	select {
	case err := <-inst.evaluated: // also when the VM was aborted meanwhile
		if err != nil {
			return err
		}
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return timedOut()
	}
	select {
	case <-inst.ready:
		return nil
	case <-inst.ctx.Done():
		return fmt.Errorf("the VM %s ended before it was ready", inst.spec.ID)
	case <-ctx.Done():
		return ctx.Err()
	case <-timer.C:
		return timedOut()
	}
}
