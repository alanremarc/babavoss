// Runs the host calls of babas: checks each one, asks for the person's control, runs it, and records it.
package hostcalls

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// Runner checks, runs, and records host.* calls, and owns file watch lifecycles.
type Runner struct {
	record     func(ctx context.Context, event contracts.AuditEvent) error
	gate       contracts.CallGate
	httpClient *http.Client

	mu       sync.Mutex
	watches  map[string][]*activeWatch
	watchSeq atomic.Uint64
}

var _ contracts.HostCalls = (*Runner)(nil)

// NewRunner creates a Runner that asks gate before running a call and hands every call to record.
// Either may be nil.
func NewRunner(record func(ctx context.Context, event contracts.AuditEvent) error, gate contracts.CallGate) *Runner {
	return &Runner{
		record: record,
		gate:   gate,
		httpClient: &http.Client{
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
		watches: make(map[string][]*activeWatch),
	}
}

// Execute checks a host call against the declared paths, applies the person's control, runs it, and records it once.
func (r *Runner) Execute(
	ctx context.Context,
	method contracts.HostCallName,
	params any,
	callCtx contracts.CallContext,
) (any, error) {
	start := time.Now()
	home := canonicalizeHome(callCtx.HomeDir)
	given, _ := decodeStruct[contracts.CallLabel](params)
	named, isNamed := core.NameCall(callCtx.Skill.About.Calls, method, given.Label)
	cause := callCtx.Cause
	if cause.Actor == "" {
		cause.Actor = contracts.AuditActorSystem
	}

	var waited time.Duration
	call, err := r.prepare(method, params, named, home, callCtx)
	if err == nil {
		if verdict := core.CheckCall(call.check); !verdict.Allowed {
			err = contracts.HostErrorShape{Code: verdict.Code, Message: verdict.Reason}
		}
	}
	if err == nil && method != contracts.CallNet && !files.IsDir(home) {
		err = contracts.HostErrorShape{
			Code:    contracts.E_NOT_FOUND,
			Message: fmt.Sprintf("the folder this baba points at no longer exists: %s", callCtx.HomeDir),
		}
	}
	if err == nil && r.gate != nil {
		waited, err = r.gate(ctx, contracts.HostCall{
			BabaID:  callCtx.BabaID,
			Skill:   callCtx.Skill.Name,
			HomeDir: home,
			Call:    method,
			Label:   named.Label,
			Kind:    named.Kind,
			Target:  call.target,
			Cause:   cause,
		})
	}
	var result any
	if err == nil {
		result, err = call.run(ctx)
	}

	event := contracts.AuditEvent{
		TS:        time.Now().UTC().Format(contracts.TimeLayout),
		BabaID:    callCtx.BabaID,
		Skill:     callCtx.Skill.Name,
		Actor:     cause.Actor,
		HomeDir:   home,
		Kind:      contracts.AuditKindCall,
		Call:      method,
		Label:     cmp.Or(named.Label, core.CleanCallLabel(given.Label)),
		CallKind:  named.Kind,
		Unnamed:   !isNamed,
		Target:    call.target,
		Action:    cause.Action,
		Route:     cause.Route,
		WaitMs:    roundMs(waited),
		LatencyMs: roundMs(time.Since(start) - waited),
	}
	measure(&event, result, err, named)
	if r.record != nil {
		// The call has already happened: a log that cannot be written must not report it as failed.
		_ = r.record(context.WithoutCancel(ctx), event)
	}

	if err != nil {
		var shape contracts.HostErrorShape
		if !errors.As(err, &shape) {
			shape = contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()}
		}
		return nil, shape
	}
	return result, nil
}
