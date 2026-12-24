// Package quickjs runs each session's program in a QuickJS-NG VM of its own (embedded through wazero). This file holds the
// limits, starts a VM, and reads what a program declares.
package quickjs

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const (
	defaultMemoryLimit  = 128 * 1024 * 1024 // of everything a VM holds
	defaultMaxStackSize = 2 * 1024 * 1024   // of the JS call stack
	defaultLoadTimeout  = 10 * time.Second
	defaultTurnTimeout  = 10 * time.Second
	stopTimeout         = 5 * time.Second
)

var (
	_ ports.VMRunner = (*Runner)(nil)
	_ ports.VM       = (*vm)(nil)
)

// Runner starts one VM per session.
type Runner struct {
	memoryLimit int
	loadTimeout time.Duration
	turnTimeout time.Duration
}

// Option changes a limit of a Runner.
type Option func(*Runner)

// WithMemoryLimit sets how many bytes a VM may hold.
func WithMemoryLimit(bytes int) Option {
	return func(r *Runner) { r.memoryLimit = bytes }
}

// WithTurnTimeout sets how long a program may keep a request waiting. Time spent in host calls does not count.
func WithTurnTimeout(limit time.Duration) Option {
	return func(r *Runner) { r.turnTimeout = limit }
}

// NewRunner creates a Runner with the default limits.
func NewRunner(opts ...Option) *Runner {
	r := &Runner{memoryLimit: defaultMemoryLimit, loadTimeout: defaultLoadTimeout, turnTimeout: defaultTurnTimeout}
	for _, opt := range opts {
		opt(r)
	}
	return r
}

// Launch loads the program in a new VM and returns once it has said what it is.
func (r *Runner) Launch(ctx context.Context, spec ports.VMSpec) (ports.VM, error) {
	started, err := r.launch(ctx, spec, false)
	if err != nil {
		return nil, err
	}
	return started, nil
}

// DescribeCode loads a program in a VM without window.__babavossHost, reads what it declares, and ends the VM. The program
// does not boot.
func DescribeCode(ctx context.Context, skillName, code string) (domain.ProgramDescription, error) {
	started, err := NewRunner().launch(ctx, ports.VMSpec{Skill: skillName, Code: code, StartedAt: time.Now()}, true)
	if err != nil {
		return domain.ProgramDescription{}, err
	}
	started.discard()
	return started.Describe(), nil
}

func (r *Runner) launch(ctx context.Context, spec ports.VMSpec, sealed bool) (*vm, error) {
	if strings.TrimSpace(spec.Code) == "" {
		return nil, domain.NewError(domain.E_PROGRAM, "the program.js of %q is empty", spec.Skill)
	}
	sandboxDir, err := os.MkdirTemp("", "babavoss-vm-*")
	if err != nil {
		return nil, fmt.Errorf("create the empty directory a VM sees: %w", err)
	}
	vmCtx, cancel := context.WithCancelCause(context.Background())
	started := &vm{
		spec:       spec,
		sealed:     sealed,
		limits:     *r,
		sandboxDir: sandboxDir,
		ctx:        vmCtx,
		cancel:     cancel,
		loaded:     make(chan error, 1),
		actorDone:  make(chan struct{}),
		wake:       make(chan struct{}, 1),
		timers:     make(map[int64]*time.Timer),
	}
	go started.runActor()

	if err := started.start(ctx); err != nil {
		started.discard()
		return nil, err
	}
	return started, nil
}

// start waits until the program is loaded, and checks what it declares.
func (v *vm) start(ctx context.Context) error {
	select {
	case err := <-v.loaded:
		if err != nil {
			return err
		}
	case <-ctx.Done():
		return callerGone(ctx)
	}
	raw, err := v.ask(ctx, "", message{Type: "describe"})
	if err != nil {
		return err
	}
	v.description, err = readDescription(raw)
	return err
}

// readDescription names everything that is wrong with a program in one error.
func readDescription(raw json.RawMessage) (domain.ProgramDescription, error) {
	var said struct {
		Missing []string        `json:"missing"`
		Schemas json.RawMessage `json:"schemas"`
		About   json.RawMessage `json:"about"`
	}
	if err := json.Unmarshal(raw, &said); err != nil {
		return domain.ProgramDescription{}, malformed("window.__babavossProgram", err)
	}
	var problems []string
	for _, name := range said.Missing {
		problems = append(problems, name+" must be a function")
	}
	check := func(err error) {
		if failure, ok := err.(*domain.Error); ok {
			problems = append(problems, failure.Message)
		}
	}

	var description domain.ProgramDescription
	if len(said.Schemas) > 0 && json.Unmarshal(said.Schemas, &description.Schemas) != nil {
		problems = append(problems, `schemas must be a list of names, such as ["canvas/1"]`)
	} else {
		_, err := domain.ValidateSchemas(description.Schemas)
		check(err)
	}
	if len(said.About) == 0 {
		problems = append(problems, "about must say what the program is")
	} else if err := json.Unmarshal(said.About, &description.About); err != nil {
		problems = append(problems, fmt.Sprintf("about cannot be read: %v", err))
	} else {
		check(domain.ValidateAbout(description.About))
	}
	if len(problems) > 0 {
		return domain.ProgramDescription{}, domain.NewError(domain.E_PROGRAM, "window.__babavossProgram is not complete: %s", strings.Join(problems, "; "))
	}
	return description, nil
}
