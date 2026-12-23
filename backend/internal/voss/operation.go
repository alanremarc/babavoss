// One view or action at work on a baba. It has the baba's turn, except while one of its host calls waits for the person.
package voss

import (
	"context"
	"slices"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type operation struct {
	baba    *liveBaba
	actor   contracts.AuditActor
	onHold  func(contracts.HeldCall)
	started time.Time

	mu       sync.Mutex
	request  string // the VM request in flight, which is also its cause id
	holding  int
	heldAt   time.Time
	since    time.Time     // when the VM last had only itself to wait for
	waited   time.Duration // time spent waiting for the person
	wasHeld  bool
	turnFree bool
}

// operate runs work as an operation of actor on a baba, until it finishes or one of its host calls waits for the person.
// In the second case it returns that call at once, work continues without the caller, and late receives how it ended.
func operate[T any](
	ctx context.Context,
	baba *liveBaba,
	actor contracts.AuditActor,
	work func(context.Context, *operation) (T, error),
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
		var op *operation
		op, err = baba.begin(workCtx, actor, func(call contracts.HeldCall) {
			follow()
			held <- call
		})
		if err == nil {
			defer op.end()
			result, err = work(workCtx, op)
		}
	}()

	var call contracts.HeldCall
	select {
	case call = <-held:
	case <-done:
		select {
		case call = <-held:
		default:
			return result, nil, err
		}
	}
	go func() {
		<-done
		late(result, err)
	}()
	var none T
	return none, &call, nil
}

// begin waits for the baba's turn. onHold hears of the first host call that waits for the person.
func (b *liveBaba) begin(ctx context.Context, actor contracts.AuditActor, onHold func(contracts.HeldCall)) (*operation, error) {
	if err := b.acquire(ctx); err != nil {
		return nil, err
	}
	op := &operation{baba: b, actor: actor, onHold: onHold, started: time.Now()}
	b.mu.Lock()
	b.ops = append(b.ops, op)
	b.usedAt = time.Now()
	b.mu.Unlock()
	return op, nil
}

func (op *operation) end() {
	b := op.baba
	b.mu.Lock()
	b.ops = slices.DeleteFunc(b.ops, func(other *operation) bool { return other == op })
	b.usedAt = time.Now()
	b.mu.Unlock()
	b.release()
}

// opFor finds the operation waiting on a host call. A call without a known cause may belong to any of them; an agent's comes first.
func (b *liveBaba) opFor(causeID string) *operation {
	if b == nil {
		return nil
	}
	b.mu.Lock()
	ops := slices.Clone(b.ops)
	b.mu.Unlock()
	var found *operation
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

// asked notes the request a VM works on now.
func (op *operation) asked(request string) {
	op.mu.Lock()
	op.request = request
	op.since = time.Now()
	op.mu.Unlock()
}

// answered ends the VM request and takes the turn back if a held call had freed it.
func (op *operation) answered() {
	op.mu.Lock()
	op.request = ""
	retake := op.turnFree
	op.turnFree = false
	op.mu.Unlock()
	if retake {
		op.baba.turn <- struct{}{} // also when the baba was closed meanwhile, because end releases it
	}
}

// hold frees the baba's turn so the baba stays usable, stops the request's clock, and tells the caller what it waits on.
func (op *operation) hold(causeID string, call contracts.HeldCall) {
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
	if !op.turnFree {
		op.turnFree = true
		op.baba.release()
	}
	if !op.wasHeld {
		op.wasHeld = true
		op.onHold(call)
	}
}

func (op *operation) resume() {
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
func (op *operation) remaining(timeout time.Duration) time.Duration {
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

func (op *operation) held() bool {
	op.mu.Lock()
	defer op.mu.Unlock()
	return op.wasHeld
}

// latencyMs is how long the operation works by now, without the time spent waiting for the person.
func (op *operation) latencyMs() float64 {
	op.mu.Lock()
	defer op.mu.Unlock()
	return float64((time.Since(op.started) - op.waited).Milliseconds())
}
