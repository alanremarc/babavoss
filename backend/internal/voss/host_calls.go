// Host calls: what a baba's program asks of this machine, the person's control over it, and the calls that wait for them.
package voss

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// babaCalls answers the host calls of a baba's program.
type babaCalls struct {
	v      *Voss
	babaID string
}

func (c babaCalls) Call(ctx context.Context, vm contracts.VM, name contracts.HostCallName, params json.RawMessage, cause *contracts.CallCause) (any, error) {
	var known facts
	if baba := c.v.liveBaba(c.babaID); baba != nil {
		known = baba.facts()
	}
	if known.program == nil {
		return nil, callRefused(contracts.E_NOT_FOUND, `baba "%s" has no code here`, c.babaID)
	}
	call := contracts.CallContext{
		BabaID:  c.babaID,
		Skill:   *known.program,
		HomeDir: known.homeDir,
		EmitWatchEvent: func(event contracts.FsWatchEvent) {
			vm.WatchEvent(event)
			if name == contracts.CallBlueprintWatch {
				go c.v.showBlueprintChange(ctx, vm, c.babaID)
			}
		},
	}
	if cause != nil {
		call.Cause = *cause
	}
	return c.v.hostCalls.Execute(ctx, name, params, call)
}

func callRefused(code contracts.ErrorCode, format string, args ...any) error {
	return contracts.HostErrorShape{Code: code, Message: fmt.Sprintf(format, args...)}
}

// gateCall applies the person's control to a host call, holding it until they answer when the control is ask.
func (v *Voss) gateCall(ctx context.Context, call contracts.HostCall) (time.Duration, error) {
	settings, err := v.studioSettings(ctx, call.HomeDir)
	if err != nil {
		return 0, fmt.Errorf("read host call controls: %w", err)
	}

	// The log never guesses a cause. The control may: with no known cause, an agent's operation in flight is the likely one.
	op := v.liveBaba(call.BabaID).opFor(call.Cause.ID)
	byAgent := call.Cause.Actor == contracts.AuditActorAgent || (op != nil && op.actor == contracts.AuditActorAgent)
	name := cmp.Or(call.Label, string(call.Call))

	switch core.ResolveCallControl(settings.Calls, call.Label, call.Kind, byAgent) {
	case contracts.CallControlOff:
		return 0, callRefused(contracts.E_OFF, "the person turned off %q", name)
	case contracts.CallAsk:
	default:
		return 0, nil
	}

	held := contracts.HeldCall{
		ID:        v.nextID("call"),
		HostCall:  call,
		HeldAt:    nowISO(),
		StudioURL: v.studioURL(ctx, v.babaHomeDir(ctx, call.BabaID), "/audit"),
	}
	start := time.Now()
	answer := v.held.add(held)
	op.hold(call.Cause.ID, held)
	v.tell(contracts.StudioEventCallsChanged, nil)

	answered, approved := false, false
	select {
	case approved = <-answer:
		answered = true
	case <-ctx.Done():
	case <-v.closing:
	}
	v.held.take(held.ID)
	v.tell(contracts.StudioEventCallsChanged, nil)
	op.resume()
	waited := time.Since(start)

	switch {
	case answered && !approved:
		return waited, callRefused(contracts.E_DECLINED, "the person declined %q", name)
	case !answered || ctx.Err() != nil || v.isStopped():
		return waited, callRefused(contracts.E_INTERNAL, "dropped: the baba closed before %q could run", name)
	default:
		return waited, nil
	}
}

// heldCalls lists the calls waiting for an answer. It lives only in memory, so a restart drops every one of them.
type heldCalls struct {
	mu      sync.Mutex
	entries []heldEntry
}

type heldEntry struct {
	call   contracts.HeldCall
	answer chan bool
}

// all lists every held call. Studio shows them all, whichever home they are in.
func (h *heldCalls) all() []contracts.HeldCall {
	h.mu.Lock()
	defer h.mu.Unlock()
	calls := make([]contracts.HeldCall, 0, len(h.entries))
	for _, entry := range h.entries {
		calls = append(calls, entry.call)
	}
	return calls
}

// of lists the held calls of one baba.
func (h *heldCalls) of(babaID string) []contracts.HeldCall {
	return slices.DeleteFunc(h.all(), func(call contracts.HeldCall) bool { return call.BabaID != babaID })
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
