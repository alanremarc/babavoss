// The one goroutine that touches a VM: it loads the program, then hands it one message at a time.
package quickjs

import (
	"crypto/sha256"
	_ "embed"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"time"

	"github.com/fastschema/qjs"
	"github.com/tetratelabs/wazero/experimental"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

//go:embed bootstrap.js
var bootstrapJS string

func (v *vm) runActor() {
	defer close(v.actorDone)
	defer func() {
		if r := recover(); r != nil {
			v.abort(domain.NewError(domain.E_PROGRAM, "the VM crashed: %v", r))
			v.reportLoad(v.ended())
		}
		v.stopTimers()
		_ = os.RemoveAll(v.sandboxDir)
	}()

	rt, err := qjs.New(qjs.Option{
		CWD:                v.sandboxDir,
		Context:            experimental.WithMemoryAllocator(v.ctx, v.memory()),
		CloseOnContextDone: true,
		MaxStackSize:       defaultMaxStackSize,
		Stdout:             io.Discard,
		Stderr:             io.Discard,
	})
	if err != nil {
		v.reportLoad(fmt.Errorf("start a QuickJS VM: %w", err))
		return
	}
	defer func() {
		defer func() { _ = recover() }() // a runtime that was interrupted cannot free itself
		rt.Close()
	}()

	v.registerBridge(rt.Context())
	bridge, err := rt.Eval("<bootstrap>", qjs.Code(bootstrapJS))
	if err != nil {
		v.reportLoad(fmt.Errorf("prepare a QuickJS VM: %w", err))
		return
	}
	defer func() {
		defer func() { _ = recover() }()
		bridge.Free()
	}()

	err = v.guard("loading program.js", v.limits.loadTimeout, func() error {
		value, err := rt.Eval(v.spec.Skill+"/program.js", qjs.Code(asScript(v.spec.Code)))
		if value != nil {
			value.Free()
		}
		if err != nil {
			return explainLoadFailure(v.spec.Code, err)
		}
		drainMicrotasks(rt)
		return nil
	})
	v.reportLoad(err)
	if err != nil {
		return
	}

	for {
		raw, ok := v.nextMessage()
		if !ok {
			return
		}
		err := v.guard("one step of the program", v.limits.turnTimeout, func() error {
			arg := newString(rt.Context(), raw)
			result, err := bridge.InvokeJS("handle", arg)
			arg.Free()
			if result != nil {
				result.Free()
			}
			if err != nil {
				return domain.NewError(domain.E_PROGRAM, "the program broke its VM: %v", err)
			}
			drainMicrotasks(rt)
			return nil
		})
		if err != nil {
			v.abort(err)
			return
		}
	}
}

// reportLoad tells Launch how loading ended. Only the first report counts.
func (v *vm) reportLoad(err error) {
	select {
	case v.loaded <- err:
	default:
	}
}

// guard runs JS, and aborts the VM when it does not come back in time. An aborted runtime panics; the error then says why
// it was aborted.
func (v *vm) guard(what string, limit time.Duration, run func() error) (err error) {
	watchdog := time.AfterFunc(limit, func() {
		v.abort(domain.NewError(domain.E_TIMEOUT, "%s took longer than %s", what, limit))
	})
	defer watchdog.Stop()
	defer func() {
		if r := recover(); r != nil {
			v.abort(domain.NewError(domain.E_PROGRAM, "the VM crashed: %v", r))
		}
		if v.ctx.Err() != nil {
			err = v.ended()
		}
	}()
	return run()
}

// drainMicrotasks runs every promise continuation that is ready. The timers and files of QuickJS are taken away by the
// bootstrap, so an eval waits for nothing else.
func drainMicrotasks(rt *qjs.Runtime) {
	if value, err := rt.Eval("<drain>", qjs.Code("0")); err == nil && value != nil {
		value.Free()
	}
}

// registerBridge gives the bootstrap its native functions and the start of its clock and of chance. The bootstrap keeps
// them to itself and deletes them from globalThis.
func (v *vm) registerBridge(qctx *qjs.Context) {
	qctx.Global().SetPropertyStr("__qjsStart", newString(qctx, v.startJSON()))
	setHostFunc(qctx, "__qjsCall", func(args []*qjs.Value) {
		var cause ports.CallCause
		if text := readString(args[3]); text != "" {
			_ = json.Unmarshal([]byte(text), &cause)
		}
		v.startCall(readString(args[0]), domain.HostCallName(readString(args[1])), json.RawMessage(readString(args[2])), cause)
	})
	setHostFunc(qctx, "__qjsReply", func(args []*qjs.Value) {
		v.takeReply(readString(args[0]), args[1].Bool(), readString(args[2]))
	})
	setHostFunc(qctx, "__qjsSetTimer", func(args []*qjs.Value) {
		v.setTimer(args[0].Int64(), time.Duration(args[1].Int64())*time.Millisecond)
	})
	setHostFunc(qctx, "__qjsClearTimer", func(args []*qjs.Value) {
		v.clearTimer(args[0].Int64())
	})
}

func (v *vm) startJSON() string {
	sum := sha256.Sum256([]byte(v.spec.Seed))
	start := struct {
		Now    int64     `json:"now"`
		Seed   [4]uint32 `json:"seed"`
		Sealed bool      `json:"sealed"`
	}{Now: v.spec.StartedAt.UnixMilli(), Sealed: v.sealed}
	for i := range start.Seed {
		start.Seed[i] = binary.LittleEndian.Uint32(sum[i*4:])
	}
	raw, _ := json.Marshal(start) // never fails
	return string(raw)
}
