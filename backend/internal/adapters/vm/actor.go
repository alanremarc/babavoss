// The one goroutine that touches a VM: it boots the program, then hands it one message or timer at a time.
package vm

import (
	_ "embed"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/fastschema/qjs"
)

//go:embed bootstrap.js
var bootstrapJS string

func (inst *qjsInstance) runActor() {
	defer close(inst.actorDone)
	booted := false
	defer func() {
		if r := recover(); r != nil {
			inst.abort(fmt.Sprintf("actor panicked: %v", r))
			if !booted {
				select {
				case inst.evaluated <- fmt.Errorf("qjs runtime aborted during boot: %v", r):
				default:
				}
			}
		}
		inst.stopAllTimers()
		_ = os.RemoveAll(inst.sandboxDir)
	}()

	rt, err := qjs.New(qjs.Option{
		CWD:                inst.sandboxDir,
		Context:            inst.ctx,
		CloseOnContextDone: true,
		MemoryLimit:        inst.limits.memoryLimit,
		MaxStackSize:       inst.limits.maxStackSize,
		Stdout:             io.Discard,
		Stderr:             io.Discard,
	})
	if err != nil {
		inst.evaluated <- fmt.Errorf("create qjs runtime: %w", err)
		return
	}
	defer func() {
		defer func() { _ = recover() }()
		rt.Close()
	}()

	qctx := rt.Context()

	inst.registerBridge(qctx)

	// Set the launch globals directly, so that no JS string escaping is needed.
	global := qctx.Global()
	global.SetPropertyStr("__BABA_SKILL", newString(qctx, inst.spec.Skill.Name))
	global.SetPropertyStr("__BABA_ID", newString(qctx, inst.spec.BabaID))
	global.SetPropertyStr("__qjsRunStart", newString(qctx, inst.runStart()))

	// Evaluate bootstrap harness; returns the private bridge object held only by Go.
	bridge, err := rt.Eval("<baba-bootstrap>", qjs.Code(bootstrapJS))
	if err != nil {
		inst.evaluated <- fmt.Errorf("evaluate qjs sandbox bootstrap: %w", err)
		return
	}
	defer bridge.Free()

	stopBootWatch := inst.startExecWatchdog("bundle boot", inst.limits.bootTimeout)
	var evalVal *qjs.Value
	var evalErr error
	panicked := inst.runProtected("bundle boot", func() {
		evalVal, evalErr = rt.Eval(inst.spec.Skill.Name+"/blueprint.js", qjs.Code(inst.preparedCode))
	})
	stopBootWatch()
	if evalVal != nil {
		evalVal.Free()
	}
	if panicked {
		inst.evaluated <- fmt.Errorf("evaluate skill bundle %q aborted", inst.spec.Skill.Name)
		return
	}
	if evalErr != nil {
		inst.evaluated <- explainFailure(inst.spec.Code, fmt.Errorf("evaluate skill bundle %q: %w", inst.spec.Skill.Name, evalErr))
		return
	}

	// Ensure ready is sent if window.__baba was registered via defineProperty or prior to setter hook.
	if inst.runProtected("maybeSendReady", func() {
		if v, callErr := bridge.InvokeJS("maybeSendReady"); callErr == nil && v != nil {
			v.Free()
		}
		drainMicrotasks(rt)
	}) {
		inst.evaluated <- fmt.Errorf("skill bundle %q aborted during ready check", inst.spec.Skill.Name)
		return
	}

	booted = true
	inst.evaluated <- nil

	for {
		select {
		case <-inst.ctx.Done():
			return
		case ev := <-inst.inbox:
			alive := true
			switch ev.kind {
			case actorEventMessage:
				alive = inst.dispatch(rt, bridge, "rpc dispatch", "handleMessage", func() *qjs.Value { return newString(qctx, ev.message) })
			case actorEventTimer:
				alive = inst.dispatch(rt, bridge, "timer callback", "fireTimer", func() *qjs.Value { return qctx.NewInt64(ev.timerID) })
			}
			if !alive {
				return
			}
		}
	}
}

// dispatch hands one message to the bootstrap, with the time at which the program's clock stands from now on, and runs what
// follows from it. It reports false when the VM was aborted.
func (inst *qjsInstance) dispatch(rt *qjs.Runtime, bridge *qjs.Value, label, method string, newArg func() *qjs.Value) bool {
	stopWatch := inst.startExecWatchdog(label, inst.limits.execTimeout)
	panicked := inst.runProtected(label, func() {
		now, arg := rt.Context().NewInt64(time.Now().UnixMilli()), newArg()
		res, err := bridge.InvokeJS(method, now, arg)
		now.Free()
		arg.Free()
		if res != nil {
			res.Free()
		}
		if err == nil {
			drainMicrotasks(rt)
		}
	})
	stopWatch()
	if panicked {
		return false
	}
	if limit := inst.memoryCeiling(); rt.Mem() != nil && int64(rt.Mem().Size()) > limit {
		inst.abort(fmt.Sprintf("wasm linear memory %d MiB exceeded limit %d MiB", rt.Mem().Size()/(1024*1024), limit/(1024*1024)))
		return false
	}
	return true
}

// drainMicrotasks flushes the QuickJS promise job queue without blocking on any Go-side async work.
// Because QuickJS-libc os timers/FDs are removed during bootstrap, QJS_Eval's js_std_loop drains only
// JS microtasks and returns immediately once all runnable Promise continuations settle.
func drainMicrotasks(rt *qjs.Runtime) {
	v, err := rt.Eval("d", qjs.Code("0"))
	if err == nil && v != nil {
		v.Free()
	}
}
