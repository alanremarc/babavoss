// One running VM: what waits for its goroutine, and how it stops.
package vm

import (
	"context"
	"fmt"
	"os"
	"sync"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type actorEventKind int

const (
	actorEventMessage actorEventKind = iota + 1
	actorEventTimer
)

type actorEvent struct {
	kind    actorEventKind
	message string
	timerID int64
}

type qjsInstance struct {
	spec         contracts.VMSpec
	preparedCode string
	sandboxDir   string
	limits       *QuickJS
	description  contracts.Description // set before Launch returns

	ctx    context.Context
	cancel context.CancelFunc

	inbox     chan actorEvent // what the actor does next, in order
	evaluated chan error      // how evaluating the firmware ended
	ready     chan struct{}   // closed when the firmware set window.__baba
	actorDone chan struct{}

	stopOnce sync.Once

	requestsMu sync.Mutex
	requestSeq int
	requests   map[string]chan firmwareReply // requests the firmware has not answered yet

	timersMu sync.Mutex
	timers   map[int64]*qjsTimer
}

func (inst *qjsInstance) ID() string {
	return inst.spec.ID
}

func (inst *qjsInstance) Done() <-chan struct{} {
	return inst.ctx.Done()
}

func (inst *qjsInstance) Stop(ctx context.Context) error {
	inst.stopOnce.Do(func() {
		inst.cancel()
		inst.stopAllTimers()
	})
	select {
	case <-inst.actorDone:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (inst *qjsInstance) abort(reason string) {
	inst.stopOnce.Do(func() {
		fmt.Fprintf(os.Stderr, "[qjs] aborting baba=%s tool=%s: %s\n", inst.spec.BabaID, inst.spec.Tool.Name, reason)
		inst.cancel()
		inst.stopAllTimers()
	})
}
