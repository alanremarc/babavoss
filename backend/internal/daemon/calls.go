// Host calls that wait for the person: the in-memory held list, the control gate, and baba operations that outlive their request.
package daemon

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/capabilities"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// heldCalls lists the calls waiting for an answer. It lives only in memory, so a restart drops every one of them.
type heldCalls struct {
	mu      sync.Mutex
	entries []heldEntry
}

type heldEntry struct {
	call   contracts.HeldCall
	answer chan bool
}

func (h *heldCalls) list() []contracts.HeldCall {
	return h.listWhere(func(contracts.HeldCall) bool { return true })
}

func (h *heldCalls) listWhere(keep func(contracts.HeldCall) bool) []contracts.HeldCall {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := make([]contracts.HeldCall, 0, len(h.entries))
	for _, entry := range h.entries {
		if keep(entry.call) {
			out = append(out, entry.call)
		}
	}
	return out
}

func (h *heldCalls) add(call contracts.HeldCall) <-chan bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	answer := make(chan bool, 1)
	h.entries = append(h.entries, heldEntry{call: call, answer: answer})
	return answer
}

func (h *heldCalls) take(id string) (heldEntry, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	i := slices.IndexFunc(h.entries, func(entry heldEntry) bool { return entry.call.ID == id })
	if i < 0 {
		return heldEntry{}, false
	}
	entry := h.entries[i]
	h.entries = slices.Delete(h.entries, i, i+1)
	return entry, true
}

// answer passes the person's decision to a held call. It reports false when the call is no longer waiting.
func (h *heldCalls) answer(id string, approve bool) bool {
	entry, ok := h.take(id)
	if ok {
		entry.answer <- approve
	}
	return ok
}

func (d *Daemon) emitHeldCalls() {
	d.emitStudioEvent(contracts.StudioEventCallsChanged, nil)
}

// heldCallsIn splits the waiting calls into those of one home and a count of the rest. An empty dir means all of them.
func (d *Daemon) heldCallsIn(ctx context.Context, homeDir string) contracts.ApiHeldCallsResponse {
	all := d.held.list()
	if homeDir == "" {
		return contracts.ApiHeldCallsResponse{Calls: all}
	}
	own := make([]contracts.HeldCall, 0, len(all))
	for _, call := range all {
		if d.babaHomeDir(ctx, call.BabaID) == homeDir {
			own = append(own, call)
		}
	}
	return contracts.ApiHeldCallsResponse{Calls: own, Elsewhere: len(all) - len(own)}
}

func callRefused(code contracts.ErrorCode, format string, args ...any) error {
	return capabilities.NewCapabilityDeniedError(contracts.HostErrorShape{Code: code, Message: fmt.Sprintf(format, args...)})
}

// gateCall applies the person's control to a host call, holding it until they answer when the control is ask.
func (d *Daemon) gateCall(ctx context.Context, call contracts.HostCall) (time.Duration, error) {
	settings, err := d.GetSettings(ctx, call.HomeDir)
	if err != nil {
		return 0, fmt.Errorf("read host call controls: %w", err)
	}

	// The log never guesses a cause. The control may: with no known cause, an agent's operation in flight is the likely one.
	op := d.getSlot(call.BabaID).opFor(call.Cause.ID)
	byAgent := call.Cause.Actor == contracts.AuditActorAgent || (op != nil && op.actor == contracts.AuditActorAgent)
	name := call.Label
	if name == "" {
		name = string(call.Capability)
	}

	switch core.ResolveCallControl(settings.Calls, call.Label, call.Kind, byAgent) {
	case contracts.CallControlOff:
		return 0, callRefused(contracts.E_OFF, "the person turned off %q", name)
	case contracts.CallAsk:
	default:
		return 0, nil
	}

	held := contracts.HeldCall{
		ID:        d.nextRPCID("call"),
		HostCall:  call,
		HeldAt:    nowISO(),
		StudioURL: d.studioURL(ctx, d.babaHomeDir(ctx, call.BabaID), "/audit"),
	}
	start := time.Now()
	answer := d.held.add(held)
	op.hold(call.Cause.ID, held)
	d.emitHeldCalls()

	answered, approved := false, false
	select {
	case approved = <-answer:
		answered = true
	case <-ctx.Done():
	case <-d.closingCh:
	}
	d.held.take(held.ID)
	d.emitHeldCalls()
	op.resume()
	waited := time.Since(start)

	switch {
	case answered && !approved:
		return waited, callRefused(contracts.E_DECLINED, "the person declined %q", name)
	case !answered || ctx.Err() != nil || d.isStopped():
		return waited, callRefused(contracts.E_INTERNAL, "dropped: the baba closed before %q could run", name)
	default:
		return waited, nil
	}
}

// babaOp is one view or act working on a baba. It holds the slot, except while one of its host calls waits for the person.
type babaOp struct {
	slot   *babaRuntimeSlot
	actor  contracts.AuditActor
	onHold func(contracts.HeldCall)

	mu       sync.Mutex
	request  string // the VM request in flight, which is also its cause id
	holding  int
	heldAt   time.Time
	since    time.Time     // when the VM last had only itself to wait for
	waited   time.Duration // time spent waiting for the person
	wasHeld  bool
	slotFree bool
}

func (s *babaRuntimeSlot) beginOp(ctx context.Context, actor contracts.AuditActor, onHold func(contracts.HeldCall)) (*babaOp, error) {
	if err := s.acquire(ctx); err != nil {
		return nil, err
	}
	op := &babaOp{slot: s, actor: actor, onHold: onHold}
	s.mu.Lock()
	s.ops = append(s.ops, op)
	s.mu.Unlock()
	return op, nil
}

func (op *babaOp) end() {
	s := op.slot
	s.mu.Lock()
	s.ops = slices.DeleteFunc(s.ops, func(other *babaOp) bool { return other == op })
	s.mu.Unlock()
	s.release()
}

// opFor finds the operation waiting on a host call. A call without a known cause may belong to any of them; an agent's comes first.
func (s *babaRuntimeSlot) opFor(causeID string) *babaOp {
	if s == nil {
		return nil
	}
	s.mu.Lock()
	ops := slices.Clone(s.ops)
	s.mu.Unlock()
	var found *babaOp
	for _, op := range ops {
		op.mu.Lock()
		request := op.request
		op.mu.Unlock()
		if request == "" || (causeID != "" && request != causeID) {
			continue
		}
		if found == nil || op.actor == contracts.AuditActorAgent {
			found = op
		}
	}
	return found
}

func (op *babaOp) begin(request string) {
	op.mu.Lock()
	op.request = request
	op.since = time.Now()
	op.mu.Unlock()
}

// settle ends the VM request and takes the slot back if a held call had freed it.
func (op *babaOp) settle() {
	op.mu.Lock()
	op.request = ""
	retake := op.slotFree
	op.slotFree = false
	op.mu.Unlock()
	if retake {
		op.slot.opSem <- struct{}{} // also when the baba was closed meanwhile, because end releases it
	}
}

// hold frees the slot so the baba stays usable, stops the request's clock, and tells the caller what it waits on.
func (op *babaOp) hold(causeID string, call contracts.HeldCall) {
	if op == nil {
		return
	}
	op.mu.Lock()
	defer op.mu.Unlock()
	if op.request == "" || (causeID != "" && op.request != causeID) {
		return // the request ended first, so nothing waits on this call
	}
	op.holding++
	if op.holding == 1 {
		op.heldAt = time.Now()
	}
	if !op.slotFree {
		op.slotFree = true
		op.slot.release()
	}
	if !op.wasHeld {
		op.wasHeld = true
		op.onHold(call)
	}
}

func (op *babaOp) resume() {
	if op == nil {
		return
	}
	op.mu.Lock()
	defer op.mu.Unlock()
	if op.holding == 0 {
		return
	}
	op.holding--
	if op.holding == 0 {
		op.since = time.Now()
		op.waited += op.since.Sub(op.heldAt)
	}
}

// remaining says how much of timeout the VM request has left, not counting time spent waiting for the person.
func (op *babaOp) remaining(timeout time.Duration) time.Duration {
	if op == nil {
		return 0
	}
	op.mu.Lock()
	defer op.mu.Unlock()
	if op.holding > 0 {
		return timeout
	}
	return timeout - time.Since(op.since)
}

func (op *babaOp) held() bool {
	op.mu.Lock()
	defer op.mu.Unlock()
	return op.wasHeld
}

// latencyMs is the time since start without the time spent waiting for the person.
func (op *babaOp) latencyMs(start time.Time) float64 {
	op.mu.Lock()
	defer op.mu.Unlock()
	return float64((time.Since(start) - op.waited).Milliseconds())
}

// untilHeld runs work until it finishes or one of its host calls waits for the person. In the second case it returns
// that call at once, work continues without the caller, and late receives how it ended.
func untilHeld[T any](
	ctx context.Context,
	work func(ctx context.Context, onHold func(contracts.HeldCall)) (T, error),
	late func(T, error),
) (T, *contracts.HeldCall, error) {
	workCtx, cancel := context.WithCancel(context.WithoutCancel(ctx))
	follow := context.AfterFunc(ctx, cancel)

	var result T
	var err error
	done := make(chan struct{})
	held := make(chan contracts.HeldCall, 1)
	go func() {
		defer cancel()
		defer close(done)
		result, err = work(workCtx, func(call contracts.HeldCall) {
			follow()
			held <- call
		})
	}()

	wait := func(call contracts.HeldCall) (T, *contracts.HeldCall, error) {
		go func() {
			<-done
			late(result, err)
		}()
		var none T
		return none, &call, nil
	}
	select {
	case call := <-held:
		return wait(call)
	case <-done:
	}
	select {
	case call := <-held:
		return wait(call)
	default:
		return result, nil, err
	}
}

// waitUntilAnswered blocks while the baba has held calls, so opening a tab on a headless baba does not drop them.
func (d *Daemon) waitUntilAnswered(ctx context.Context, slot *babaRuntimeSlot) {
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		waiting := d.heldFor(slot.babaID)
		slot.mu.Lock()
		ops := slices.Clone(slot.ops)
		slot.mu.Unlock()
		if len(waiting) == 0 && !slices.ContainsFunc(ops, (*babaOp).held) {
			return
		}
		select {
		case <-ticker.C:
		case <-ctx.Done():
			return
		case <-d.closingCh:
			return
		}
	}
}

func (d *Daemon) heldFor(babaID string) []contracts.HeldCall {
	return d.held.listWhere(func(call contracts.HeldCall) bool { return call.BabaID == babaID })
}

// errorShape keeps the typed code of an error on its way to an API response.
func errorShape(err error) contracts.HostErrorShape {
	var remote *rpcRemoteError
	if errors.As(err, &remote) {
		return remote.shape
	}
	var shape contracts.HostErrorShape
	if errors.As(err, &shape) {
		return shape
	}
	return contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()}
}
