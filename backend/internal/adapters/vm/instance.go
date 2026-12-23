// One running VM: its connection to the voss over /__baba/rpc, and how it stops.
package vm

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type actorEventKind int

const (
	actorEventRPC actorEventKind = iota + 1
	actorEventTimer
)

type actorEvent struct {
	kind    actorEventKind
	rpcRaw  string
	timerID int64
}

type qjsInstance struct {
	id           string
	spec         contracts.VMSpec
	preparedCode string
	sandboxDir   string
	limits       *QuickJS

	conn *websocket.Conn

	ctx    context.Context
	cancel context.CancelFunc

	actorCh chan actorEvent
	writeCh chan contracts.VMToVoss

	actorDone chan struct{}
	readDone  chan struct{}
	writeDone chan struct{}

	stopOnce sync.Once

	timersMu sync.Mutex
	timers   map[int64]*qjsTimer
}

func (inst *qjsInstance) ID() string {
	return inst.id
}

func (inst *qjsInstance) Stop(ctx context.Context) error {
	inst.stopOnce.Do(func() {
		inst.cancel()
		inst.stopAllTimers()
		_ = inst.conn.Close(websocket.StatusNormalClosure, "baba asleep")
	})

	for _, done := range []chan struct{}{inst.actorDone, inst.writeDone, inst.readDone} {
		select {
		case <-done:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	return nil
}

func (inst *qjsInstance) abort(reason string) {
	inst.stopOnce.Do(func() {
		fmt.Fprintf(os.Stderr, "[qjs] aborting baba=%s skill=%s: %s\n", inst.spec.BabaID, inst.spec.Skill.Name, reason)
		inst.cancel()
		inst.stopAllTimers()
		_ = inst.conn.Close(websocket.StatusInternalError, reason)
	})
}

func (inst *qjsInstance) enqueueWrite(frame contracts.VMToVoss) {
	select {
	case inst.writeCh <- frame:
	case <-inst.ctx.Done():
	}
}

func (inst *qjsInstance) runWriter() {
	defer close(inst.writeDone)
	for {
		select {
		case <-inst.ctx.Done():
			return
		case frame := <-inst.writeCh:
			data, err := json.Marshal(frame)
			if err != nil {
				continue
			}
			writeCtx, cancel := context.WithTimeout(inst.ctx, 10*time.Second)
			err = inst.conn.Write(writeCtx, websocket.MessageText, data)
			cancel()
			if err != nil {
				inst.cancel()
				return
			}
		}
	}
}

func (inst *qjsInstance) runReader() {
	defer close(inst.readDone)
	for {
		_, data, err := inst.conn.Read(inst.ctx)
		if err != nil {
			inst.cancel()
			return
		}
		ev := actorEvent{
			kind:   actorEventRPC,
			rpcRaw: string(data),
		}
		select {
		case inst.actorCh <- ev:
		case <-inst.ctx.Done():
			return
		}
	}
}
