// Embedded QuickJS-NG (wazero) HeadlessRuntime adapter running isolated Phase 1 skill VMs over /__baba/rpc.
package headless

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/fastschema/qjs"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const (
	defaultQjsMemoryLimit  = 64 * 1024 * 1024 // 64 MiB per baba VM
	defaultQjsMaxStackSize = 2 * 1024 * 1024  // 2 MiB JS call stack
	defaultQjsBootTimeout  = 10 * time.Second
	defaultQjsExecTimeout  = 10 * time.Second
	defaultQjsWSReadLimit  = 32 * 1024 * 1024 // 32 MiB for snapshots and fs.read payloads
	defaultQjsChanBuffer   = 64
)

var (
	_ contracts.HeadlessRuntime  = (*QjsRuntime)(nil)
	_ contracts.HeadlessInstance = (*qjsInstance)(nil)
)

// QjsOption configures QjsRuntime limits and timeouts.
type QjsOption func(*QjsRuntime)

// WithMemoryLimit sets the QuickJS heap memory limit in bytes for each launched baba VM.
func WithMemoryLimit(bytes int) QjsOption {
	return func(r *QjsRuntime) {
		if bytes > 0 {
			r.memoryLimit = bytes
		}
	}
}

// WithExecTimeout sets the maximum wall-clock duration a single JS RPC or timer callback may execute before the VM is aborted.
func WithExecTimeout(d time.Duration) QjsOption {
	return func(r *QjsRuntime) {
		if d > 0 {
			r.execTimeout = d
		}
	}
}

// QjsRuntime executes Phase 1 skill bundles inside per-baba QuickJS-NG (wazero) VMs.
type QjsRuntime struct {
	memoryLimit  int
	maxStackSize int
	bootTimeout  time.Duration
	execTimeout  time.Duration
}

// NewQjsRuntime constructs a pure-Go QuickJS headless runtime with sensible isolation defaults.
func NewQjsRuntime(opts ...QjsOption) *QjsRuntime {
	r := &QjsRuntime{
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

// Name returns the canonical backend name ("qjs").
func (r *QjsRuntime) Name() string {
	return "qjs"
}

// IsAvailable always returns true because QuickJS-NG runs in-process via wazero with zero external dependencies.
func (r *QjsRuntime) IsAvailable(_ context.Context) bool {
	return true
}

// Launch starts an isolated QuickJS VM, connects to spec.RPCURL, boots the Phase 1 bundle, and begins handling RPC frames.
func (r *QjsRuntime) Launch(ctx context.Context, spec contracts.HeadlessLaunchSpec) (contracts.HeadlessInstance, error) {
	if spec.RPCURL == "" {
		return nil, errors.New("qjs headless launch requires non-empty RPCURL")
	}

	rawBundle, err := resolveEntryCode(spec)
	if err != nil {
		return nil, err
	}
	preparedCode := PrepareModuleForSandbox(rawBundle)

	bootTimeout := r.bootTimeout
	if bootTimeout <= 0 {
		bootTimeout = defaultQjsBootTimeout
	}
	execTimeout := r.execTimeout
	if execTimeout <= 0 {
		execTimeout = defaultQjsExecTimeout
	}
	memoryLimit := r.memoryLimit
	if memoryLimit <= 0 {
		memoryLimit = defaultQjsMemoryLimit
	}
	maxStackSize := r.maxStackSize
	if maxStackSize <= 0 {
		maxStackSize = defaultQjsMaxStackSize
	}

	sandboxDir, err := os.MkdirTemp("", "babavoss-qjs-sandbox-*")
	if err != nil {
		return nil, fmt.Errorf("create isolated qjs sandbox dir: %w", err)
	}

	dialCtx, dialCancel := context.WithTimeout(ctx, bootTimeout)
	defer dialCancel()

	conn, _, err := websocket.Dial(dialCtx, spec.RPCURL, nil)
	if err != nil {
		_ = os.RemoveAll(sandboxDir)
		return nil, fmt.Errorf("dial headless rpc %q: %w", spec.RPCURL, err)
	}
	conn.SetReadLimit(defaultQjsWSReadLimit)

	instCtx, instCancel := context.WithCancel(context.Background())
	inst := &qjsInstance{
		id:           "qjs-" + randomHex(4),
		backend:      r.Name(),
		spec:         spec,
		preparedCode: preparedCode,
		sandboxDir:   sandboxDir,
		memoryLimit:  memoryLimit,
		maxStackSize: maxStackSize,
		bootTimeout:  bootTimeout,
		execTimeout:  execTimeout,
		conn:         conn,
		ctx:          instCtx,
		cancel:       instCancel,
		actorCh:      make(chan actorEvent, defaultQjsChanBuffer),
		writeCh:      make(chan contracts.RpcClientToDaemon, defaultQjsChanBuffer),
		actorDone:    make(chan struct{}),
		readDone:     make(chan struct{}),
		writeDone:    make(chan struct{}),
		timers:       make(map[int64]*qjsTimer),
	}

	go inst.runWriter()
	go inst.runReader()

	bootCh := make(chan error, 1)
	go inst.runActor(bootCh)

	bootTimer := time.NewTimer(bootTimeout)
	defer bootTimer.Stop()

	select {
	case bootErr := <-bootCh:
		if bootErr != nil {
			stopCtx, stopCancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer stopCancel()
			_ = inst.Stop(stopCtx)
			return nil, bootErr
		}
		return inst, nil
	case <-ctx.Done():
		stopCtx, stopCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer stopCancel()
		_ = inst.Stop(stopCtx)
		return nil, ctx.Err()
	case <-bootTimer.C:
		stopCtx, stopCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer stopCancel()
		_ = inst.Stop(stopCtx)
		return nil, fmt.Errorf("qjs headless runtime timed out booting %q after %s", spec.Skill.Name, bootTimeout)
	}
}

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

type qjsTimer struct {
	mu      sync.Mutex
	stopped bool
	timer   *time.Timer
	repeat  bool
	delay   time.Duration
}

type qjsInstance struct {
	id           string
	backend      string
	spec         contracts.HeadlessLaunchSpec
	preparedCode string
	sandboxDir   string
	memoryLimit  int
	maxStackSize int
	bootTimeout  time.Duration
	execTimeout  time.Duration

	conn *websocket.Conn

	ctx    context.Context
	cancel context.CancelFunc

	actorCh chan actorEvent
	writeCh chan contracts.RpcClientToDaemon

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

func (inst *qjsInstance) Backend() string {
	return inst.backend
}

func (inst *qjsInstance) Stop(ctx context.Context) error {
	inst.stopOnce.Do(func() {
		inst.cancel()
		inst.stopAllTimers()
		_ = inst.conn.Close(websocket.StatusNormalClosure, "headless stop")
	})

	waitCh := func(ch <-chan struct{}) error {
		select {
		case <-ch:
			return nil
		case <-ctx.Done():
			return ctx.Err()
		}
	}

	if err := waitCh(inst.actorDone); err != nil {
		return err
	}
	if err := waitCh(inst.writeDone); err != nil {
		return err
	}
	if err := waitCh(inst.readDone); err != nil {
		return err
	}
	return nil
}

func (inst *qjsInstance) enqueueWrite(frame contracts.RpcClientToDaemon) {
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

func (inst *qjsInstance) scheduleTimer(id int64, delayMs int64, repeat bool) {
	if delayMs < 0 {
		delayMs = 0
	}
	delay := time.Duration(delayMs) * time.Millisecond

	t := &qjsTimer{
		repeat: repeat,
		delay:  delay,
	}

	var fire func()
	fire = func() {
		t.mu.Lock()
		if t.stopped {
			t.mu.Unlock()
			return
		}
		if t.repeat {
			nextDelay := t.delay
			if nextDelay < time.Millisecond {
				nextDelay = time.Millisecond
			}
			t.timer = time.AfterFunc(nextDelay, fire)
		}
		t.mu.Unlock()

		select {
		case inst.actorCh <- actorEvent{kind: actorEventTimer, timerID: id}:
		case <-inst.ctx.Done():
		}
	}

	t.mu.Lock()
	t.timer = time.AfterFunc(delay, fire)
	t.mu.Unlock()

	inst.timersMu.Lock()
	if prev, ok := inst.timers[id]; ok {
		prev.mu.Lock()
		prev.stopped = true
		if prev.timer != nil {
			prev.timer.Stop()
		}
		prev.mu.Unlock()
	}
	inst.timers[id] = t
	inst.timersMu.Unlock()
}

func (inst *qjsInstance) clearTimer(id int64) {
	inst.timersMu.Lock()
	t, ok := inst.timers[id]
	if ok {
		delete(inst.timers, id)
	}
	inst.timersMu.Unlock()

	if ok {
		t.mu.Lock()
		t.stopped = true
		if t.timer != nil {
			t.timer.Stop()
		}
		t.mu.Unlock()
	}
}

func (inst *qjsInstance) stopAllTimers() {
	inst.timersMu.Lock()
	all := make([]*qjsTimer, 0, len(inst.timers))
	for id, t := range inst.timers {
		all = append(all, t)
		delete(inst.timers, id)
	}
	inst.timersMu.Unlock()

	for _, t := range all {
		t.mu.Lock()
		t.stopped = true
		if t.timer != nil {
			t.timer.Stop()
		}
		t.mu.Unlock()
	}
}

func (inst *qjsInstance) abort(reason string) {
	inst.stopOnce.Do(func() {
		fmt.Fprintf(os.Stderr, "[qjs] aborting baba=%s skill=%s: %s\n", inst.spec.BabaID, inst.spec.Skill.Name, reason)
		inst.cancel()
		inst.stopAllTimers()
		_ = inst.conn.Close(websocket.StatusInternalError, reason)
	})
}

func readProcessRSSBytes() int64 {
	if runtime.GOOS == "linux" {
		if data, err := os.ReadFile("/proc/self/statm"); err == nil {
			fields := strings.Fields(string(data))
			if len(fields) >= 2 {
				if pages, parseErr := strconv.ParseInt(fields[1], 10, 64); parseErr == nil && pages > 0 {
					return pages * int64(os.Getpagesize())
				}
			}
		}
	}
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	return int64(m.Sys)
}

func (inst *qjsInstance) startExecWatchdog(label string, timeout time.Duration) func() {
	if timeout <= 0 {
		timeout = defaultQjsExecTimeout
	}
	baselineRSS := readProcessRSSBytes()
	rssDeltaLimit := int64(128 * 1024 * 1024)
	if inst.memoryLimit > 0 {
		rssDeltaLimit = max(int64(inst.memoryLimit)*2, 32*1024*1024)
	}

	done := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		execTimer := time.NewTimer(timeout)
		defer execTimer.Stop()
		memTicker := time.NewTicker(50 * time.Millisecond)
		defer memTicker.Stop()

		for {
			select {
			case <-done:
				return
			case <-inst.ctx.Done():
				return
			case <-execTimer.C:
				inst.abort(fmt.Sprintf("%s timed out after %s", label, timeout))
				return
			case <-memTicker.C:
				curRSS := readProcessRSSBytes()
				if delta := curRSS - baselineRSS; delta > rssDeltaLimit {
					inst.abort(fmt.Sprintf("%s RSS spike +%d MiB exceeded limit %d MiB", label, delta/(1024*1024), rssDeltaLimit/(1024*1024)))
					return
				}
			}
		}
	}()

	var once sync.Once
	return func() {
		once.Do(func() {
			close(done)
			wg.Wait()
		})
	}
}

func (inst *qjsInstance) runProtected(label string, fn func()) (panicked bool) {
	defer func() {
		if r := recover(); r != nil {
			panicked = true
			inst.abort(fmt.Sprintf("%s panicked: %v", label, r))
		}
	}()
	fn()
	return false
}

func (inst *qjsInstance) runActor(bootCh chan<- error) {
	defer close(inst.actorDone)
	booted := false
	defer func() {
		if r := recover(); r != nil {
			inst.abort(fmt.Sprintf("actor panicked: %v", r))
			if !booted {
				select {
				case bootCh <- fmt.Errorf("qjs runtime aborted during boot: %v", r):
				default:
				}
			}
		}
		inst.stopAllTimers()
		if inst.sandboxDir != "" {
			_ = os.RemoveAll(inst.sandboxDir)
		}
	}()

	rt, err := qjs.New(qjs.Option{
		CWD:                inst.sandboxDir,
		Context:            inst.ctx,
		CloseOnContextDone: true,
		MemoryLimit:        inst.memoryLimit,
		MaxStackSize:       inst.maxStackSize,
		Stdout:             io.Discard,
		Stderr:             io.Discard,
	})
	if err != nil {
		bootCh <- fmt.Errorf("create qjs runtime: %w", err)
		return
	}
	defer func() {
		defer func() { _ = recover() }()
		rt.Close()
	}()

	qctx := rt.Context()

	// Register temporary native bridge hooks that bootstrap captures in closure scope and deletes from globalThis.
	qctx.SetFunc("__qjsRandomUUID", func(this *qjs.This) (*qjs.Value, error) {
		return newString(this.Context(), randomUUIDv4()), nil
	})
	setHostFunc(qctx, "__qjsNotifyReady", func(args []*qjs.Value) {
		inst.enqueueWrite(contracts.RpcClientToDaemon{Type: "ready"})
	})
	setHostFunc(qctx, "__qjsEmitSyscall", func(args []*qjs.Value) {
		if len(args) < 3 {
			return
		}
		id := readString(args[0])
		method := contracts.CapabilityName(readString(args[1]))
		paramsStr := readString(args[2])

		var params any
		if paramsStr != "" && paramsStr != "undefined" && paramsStr != "null" {
			params = json.RawMessage(paramsStr)
		}
		var cause *contracts.CallCause
		if len(args) > 3 {
			if causeStr := readString(args[3]); causeStr != "" {
				_ = json.Unmarshal([]byte(causeStr), &cause)
			}
		}
		inst.enqueueWrite(contracts.RpcClientToDaemon{
			Type:   "syscall",
			ID:     id,
			Method: method,
			Params: params,
			Cause:  cause,
		})
	})
	setHostFunc(qctx, "__qjsSendReply", func(args []*qjs.Value) {
		if len(args) < 3 {
			return
		}
		id := readString(args[0])
		ok := args[1].Bool()
		payloadStr := readString(args[2])

		if ok {
			var res any
			if payloadStr != "" && payloadStr != "undefined" {
				res = json.RawMessage(payloadStr)
			}
			inst.enqueueWrite(contracts.RpcClientToDaemon{
				Type:   "reply",
				ID:     id,
				OK:     true,
				Result: res,
			})
			return
		}

		shape := contracts.HostErrorShape{
			Code:    contracts.E_RUNTIME_FAILED,
			Message: "headless runtime error",
		}
		if payloadStr != "" {
			_ = json.Unmarshal([]byte(payloadStr), &shape)
			if shape.Code == "" {
				shape.Code = contracts.E_RUNTIME_FAILED
			}
		}
		inst.enqueueWrite(contracts.RpcClientToDaemon{
			Type:  "reply",
			ID:    id,
			OK:    false,
			Error: &shape,
		})
	})
	setHostFunc(qctx, "__qjsSetTimer", func(args []*qjs.Value) {
		if len(args) < 3 {
			return
		}
		inst.scheduleTimer(args[0].Int64(), args[1].Int64(), args[2].Bool())
	})
	setHostFunc(qctx, "__qjsClearTimer", func(args []*qjs.Value) {
		if len(args) < 1 {
			return
		}
		inst.clearTimer(args[0].Int64())
	})

	// Set initial launch metadata globals directly so no JS string escaping is needed.
	global := qctx.Global()
	global.SetPropertyStr("__BABA_HEADLESS", qctx.NewBool(true))
	global.SetPropertyStr("__BABA_RPC_URL", newString(qctx, inst.spec.RPCURL))
	global.SetPropertyStr("__BABA_LAUNCH_TOKEN", newString(qctx, inst.spec.LaunchToken))
	global.SetPropertyStr("__BABA_SKILL", newString(qctx, inst.spec.Skill.Name))
	global.SetPropertyStr("__BABA_ID", newString(qctx, inst.spec.BabaID))
	for old, current := range map[string]string{
		"__SURFACE_HEADLESS": "__BABA_HEADLESS", "__SURFACE_RPC_URL": "__BABA_RPC_URL", "__SURFACE_LAUNCH_TOKEN": "__BABA_LAUNCH_TOKEN",
		"__SURFACE_SKILL": "__BABA_SKILL", "__SURFACE_TASK_ID": "__BABA_ID", "__SURFACE_PAGE_ID": "__BABA_ID",
	} {
		global.SetPropertyStr(old, global.GetPropertyStr(current))
	}

	// Evaluate bootstrap harness; returns the private bridge object held only by Go.
	bridge, err := rt.Eval("<baba-bootstrap>", qjs.Code(qjsBootstrapJS))
	if err != nil {
		bootCh <- fmt.Errorf("evaluate qjs sandbox bootstrap: %w", err)
		return
	}
	defer bridge.Free()

	// Announce headless client BEFORE executing the bundle so ready (triggered on window.__baba assignment) always follows hello.
	inst.enqueueWrite(contracts.RpcClientToDaemon{
		Type: "hello",
		Role: contracts.ClientRoleHeadless,
	})

	bundleName := inst.spec.Skill.Name + "/blueprint.js"
	if inst.spec.Skill.Name == "" {
		bundleName = "blueprint.js"
	}

	stopBootWatch := inst.startExecWatchdog("bundle boot", inst.bootTimeout)
	var evalVal *qjs.Value
	var evalErr error
	panicked := inst.runProtected("bundle boot", func() {
		evalVal, evalErr = rt.Eval(bundleName, qjs.Code(inst.preparedCode))
	})
	stopBootWatch()
	if evalVal != nil {
		evalVal.Free()
	}
	if panicked {
		bootCh <- fmt.Errorf("evaluate skill bundle %q aborted", inst.spec.Skill.Name)
		return
	}
	if evalErr != nil {
		bootCh <- fmt.Errorf("evaluate skill bundle %q: %w", inst.spec.Skill.Name, evalErr)
		return
	}

	// Ensure ready is sent if window.__baba was registered via defineProperty or prior to setter hook.
	if inst.runProtected("maybeSendReady", func() {
		if v, callErr := bridge.InvokeJS("maybeSendReady"); callErr == nil && v != nil {
			v.Free()
		}
		drainMicrotasks(rt)
	}) {
		bootCh <- fmt.Errorf("skill bundle %q aborted during ready check", inst.spec.Skill.Name)
		return
	}

	booted = true
	bootCh <- nil

	memCheckLimit := int64(32 * 1024 * 1024)
	if inst.memoryLimit > 0 {
		memCheckLimit = max(int64(inst.memoryLimit)*2, 32*1024*1024)
	}

	for {
		select {
		case <-inst.ctx.Done():
			return
		case ev := <-inst.actorCh:
			switch ev.kind {
			case actorEventRPC:
				stopWatch := inst.startExecWatchdog("rpc dispatch", inst.execTimeout)
				panicked := inst.runProtected("rpc dispatch", func() {
					arg := newString(qctx, ev.rpcRaw)
					res, callErr := bridge.InvokeJS("handleMessage", arg)
					arg.Free()
					if res != nil {
						res.Free()
					}
					if callErr == nil {
						drainMicrotasks(rt)
					}
				})
				stopWatch()
				if panicked {
					return
				}
				if rt.Mem() != nil && int64(rt.Mem().Size()) > memCheckLimit {
					inst.abort(fmt.Sprintf("wasm linear memory %d MiB exceeded limit %d MiB", rt.Mem().Size()/(1024*1024), memCheckLimit/(1024*1024)))
					return
				}
			case actorEventTimer:
				stopWatch := inst.startExecWatchdog("timer callback", inst.execTimeout)
				panicked := inst.runProtected("timer callback", func() {
					arg := qctx.NewInt64(ev.timerID)
					res, callErr := bridge.InvokeJS("fireTimer", arg)
					arg.Free()
					if res != nil {
						res.Free()
					}
					if callErr == nil {
						drainMicrotasks(rt)
					}
				})
				stopWatch()
				if panicked {
					return
				}
				if rt.Mem() != nil && int64(rt.Mem().Size()) > memCheckLimit {
					inst.abort(fmt.Sprintf("wasm linear memory %d MiB exceeded limit %d MiB", rt.Mem().Size()/(1024*1024), memCheckLimit/(1024*1024)))
					return
				}
			}
		}
	}
}

// setHostFunc registers a native function that returns undefined. The binding hands it clones of the arguments and
// never frees them, so they are freed here once fn returns; fn must not keep them.
func setHostFunc(qctx *qjs.Context, name string, fn func(args []*qjs.Value)) {
	qctx.SetFunc(name, func(this *qjs.This) (*qjs.Value, error) {
		args := this.Args()
		defer func() {
			for _, arg := range args {
				arg.Free()
			}
		}()
		fn(args)
		return this.Context().NewUndefined(), nil
	})
}

// newString is Context.NewString without its leak: that one never frees the buffer it copies the text through.
func newString(qctx *qjs.Context, text string) *qjs.Value {
	buf := qctx.NewStringHandle(text)
	defer qctx.FreeHandle(buf.Raw())
	return qctx.Call("QJS_NewString", qctx.Raw(), buf.Raw())
}

// readString is Value.String without its leak: that one never releases the C string QuickJS made for it.
func readString(v *qjs.Value) string {
	qctx := v.Context()
	ref := qctx.Call("QJS_ToCString", qctx.Raw(), v.Raw()).Raw()
	if ref == 0 {
		return ""
	}
	defer qctx.FreeHandle(ref)
	// QJS_ToCString returns a pointer to one word: the address in the high half, the length in the low half.
	packed := binary.LittleEndian.Uint64(qctx.MemRead(uint32(ref), 8))
	addr, size := packed>>32, packed&0xffffffff
	defer qctx.Call("JS_FreeCString", qctx.Raw(), addr)
	if size == 0 {
		return ""
	}
	return string(qctx.MemRead(uint32(addr), size))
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

func randomHex(numBytes int) string {
	b := make([]byte, numBytes)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%08x", time.Now().UnixNano()&0xffffffff)
	}
	return hex.EncodeToString(b)
}

func randomUUIDv4() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		ns := uint64(time.Now().UnixNano())
		for i := range b {
			b[i] = byte(ns >> ((i % 8) * 8))
		}
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	return fmt.Sprintf("%08x-%04x-%04x-%04x-%012x",
		b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}

// qjsBootstrapJS sets up browser-compatible globals, scrubs QuickJS/Node/Bun globals, wires
// window.__babaHost syscalls, and returns the private RPC dispatcher object to Go.
const qjsBootstrapJS = `(function() {
  const randomUUID = globalThis.__qjsRandomUUID;
  const notifyReady = globalThis.__qjsNotifyReady;
  const emitSyscall = globalThis.__qjsEmitSyscall;
  const sendReply = globalThis.__qjsSendReply;
  const hostSetTimer = globalThis.__qjsSetTimer;
  const hostClearTimer = globalThis.__qjsClearTimer;

  delete globalThis.__qjsRandomUUID;
  delete globalThis.__qjsNotifyReady;
  delete globalThis.__qjsEmitSyscall;
  delete globalThis.__qjsSendReply;
  delete globalThis.__qjsSetTimer;
  delete globalThis.__qjsClearTimer;

  // Remove QuickJS-libc host modules and non-browser globals so skills have zero ambient authority.
  const scrub = [
    "std", "os", "bjson", "scriptArgs", "print", "loadScript", "loadFile",
    "Bun", "process", "require", "module", "exports", "Buffer", "Deno",
    "fetch", "WebSocket", "Worker", "SharedWorker", "XMLHttpRequest", "EventSource",
    "importScripts", "postMessage", "onmessage", "close"
  ];
  for (const key of scrub) {
    try {
      delete globalThis[key];
    } catch (_) {}
    if (key in globalThis) {
      try {
        Object.defineProperty(globalThis, key, { value: undefined, configurable: true, writable: false });
      } catch (_) {}
    }
  }

  // Browser global aliases.
  globalThis.window = globalThis;
  globalThis.self = globalThis;

  // crypto.randomUUID()
  globalThis.crypto = {
    randomUUID: function() {
      return randomUUID();
    }
  };

  // structuredClone fallback supporting primitives, Date, RegExp, Map, Set, Array, and plain objects.
  if (typeof globalThis.structuredClone !== "function") {
    const deepClone = function(val, seen) {
      if (val === null || typeof val !== "object") return val;
      if (seen.has(val)) return seen.get(val);
      if (val instanceof Date) return new Date(val.getTime());
      if (val instanceof RegExp) return new RegExp(val.source, val.flags);
      if (Array.isArray(val)) {
        const out = [];
        seen.set(val, out);
        for (let i = 0; i < val.length; i += 1) {
          out[i] = deepClone(val[i], seen);
        }
        return out;
      }
      if (val instanceof Map) {
        const out = new Map();
        seen.set(val, out);
        for (const [k, v] of val.entries()) {
          out.set(deepClone(k, seen), deepClone(v, seen));
        }
        return out;
      }
      if (val instanceof Set) {
        const out = new Set();
        seen.set(val, out);
        for (const item of val.values()) {
          out.add(deepClone(item, seen));
        }
        return out;
      }
      const out = {};
      seen.set(val, out);
      for (const k of Object.keys(val)) {
        out[k] = deepClone(val[k], seen);
      }
      return out;
    };
    globalThis.structuredClone = function(value) {
      return deepClone(value, new Map());
    };
  }

  // Capturing noop console so skill logging never leaks to host stdout/stderr.
  const consoleLogs = [];
  const pushLog = function(level, args) {
    if (consoleLogs.length >= 200) {
      consoleLogs.shift();
    }
    consoleLogs.push({ level, args });
  };
  globalThis.console = {
    log: (...args) => pushLog("log", args),
    info: (...args) => pushLog("info", args),
    warn: (...args) => pushLog("warn", args),
    error: (...args) => pushLog("error", args),
    debug: (...args) => pushLog("debug", args),
    trace: (...args) => pushLog("trace", args),
    dir: (...args) => pushLog("dir", args),
    table: (...args) => pushLog("table", args),
    time: () => {},
    timeEnd: () => {},
    assert: () => {}
  };

  // queueMicrotask + Go-backed timers (avoiding QuickJS-libc os.setTimeout blocking js_std_loop).
  globalThis.queueMicrotask = function(fn) {
    Promise.resolve().then(fn);
  };

  let timerSeq = 0;
  const timers = new Map();
  globalThis.setTimeout = function(fn, delay, ...args) {
    if (typeof fn !== "function") return 0;
    const id = ++timerSeq;
    const ms = Number.isFinite(Number(delay)) ? Math.max(0, Math.floor(Number(delay))) : 0;
    timers.set(id, { fn, args, repeat: false });
    hostSetTimer(id, ms, false);
    return id;
  };
  globalThis.clearTimeout = function(id) {
    const num = Number(id);
    if (timers.delete(num)) {
      hostClearTimer(num);
    }
  };
  globalThis.setInterval = function(fn, delay, ...args) {
    if (typeof fn !== "function") return 0;
    const id = ++timerSeq;
    const ms = Number.isFinite(Number(delay)) ? Math.max(1, Math.floor(Number(delay))) : 1;
    timers.set(id, { fn, args, repeat: true });
    hostSetTimer(id, ms, true);
    return id;
  };
  globalThis.clearInterval = globalThis.clearTimeout;

  // Base64 helpers (atob/btoa) for browser parity.
  const b64Chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  if (typeof globalThis.btoa !== "function") {
    globalThis.btoa = function(input) {
      const str = String(input);
      let out = "";
      for (let i = 0; i < str.length; i += 3) {
        const a = str.charCodeAt(i);
        const b = i + 1 < str.length ? str.charCodeAt(i + 1) : NaN;
        const c = i + 2 < str.length ? str.charCodeAt(i + 2) : NaN;
        if (a > 255 || b > 255 || c > 255) {
          throw new Error("btoa: character out of Latin1 range");
        }
        const n = (a << 16) | ((Number.isNaN(b) ? 0 : b) << 8) | (Number.isNaN(c) ? 0 : c);
        out += b64Chars[(n >> 18) & 63];
        out += b64Chars[(n >> 12) & 63];
        out += Number.isNaN(b) ? "=" : b64Chars[(n >> 6) & 63];
        out += Number.isNaN(c) ? "=" : b64Chars[n & 63];
      }
      return out;
    };
  }
  if (typeof globalThis.atob !== "function") {
    globalThis.atob = function(input) {
      const clean = String(input).replace(/[\t\n\f\r ]+/g, "");
      let out = "";
      let buffer = 0;
      let bits = 0;
      for (let i = 0; i < clean.length; i += 1) {
        const ch = clean[i];
        if (ch === "=") break;
        const idx = b64Chars.indexOf(ch);
        if (idx < 0) throw new Error("atob: invalid base64 character");
        buffer = (buffer << 6) | idx;
        bits += 6;
        if (bits >= 8) {
          bits -= 8;
          out += String.fromCharCode((buffer >> bits) & 255);
        }
      }
      return out;
    };
  }

  // Host capability RPC bridge (window.__babaHost).
  let syscallSeq = 0;
  const pendingSyscalls = new Map();
  const watchHandlers = new Map();

  function makeHostError(shape) {
    const msg = shape && typeof shape.message === "string" ? shape.message : "host capability error";
    const err = new Error(msg);
    err.shape = shape && typeof shape === "object" ? shape : { code: "E_INTERNAL", message: msg };
    return err;
  }

` + core.CallCauseJS + `
  function syscall(method, params) {
    const cause = callCause;
    return new Promise((resolve, reject) => {
      const id = "sys-" + (++syscallSeq);
      pendingSyscalls.set(id, { resolve, reject, cause });
      let serialized = "null";
      if (params !== undefined) {
        serialized = JSON.stringify(params);
      }
      emitSyscall(id, method, serialized, cause ? JSON.stringify(cause) : "");
    });
  }

  globalThis.__babaHost = {
    fs: {
      read: (params) => syscall("host.fs.read", params),
      write: (params) => syscall("host.fs.write", params),
      watch: async (params, onEvent) => {
        const res = await syscall("host.fs.watch", params);
        const watchId = res && typeof res.watchId === "string" ? res.watchId : "";
        if (watchId && typeof onEvent === "function") {
          watchHandlers.set(watchId, onEvent);
        }
        return {
          watchId,
          close: async () => {
            watchHandlers.delete(watchId);
          }
        };
      }
    },
    exec: (params) => syscall("host.exec", params),
    net: (params) => syscall("host.net", params),
` + core.BlueprintClientJS + `  };

  // Track window.__baba registration and send "ready" at most once.
  let programRef = undefined;
  let readySent = false;
  function maybeSendReady() {
    if (readySent || !programRef) {
      return;
    }
    readySent = true;
    notifyReady();
  }

  Object.defineProperty(globalThis, "__baba", {
    configurable: true,
    enumerable: true,
    get() {
      return programRef;
    },
    set(val) {
      programRef = val;
      if (val) {
        maybeSendReady();
      }
    }
  });

  // Bundles built before babas had their own words register and read the same objects under older names.
  Object.defineProperty(globalThis, "__surface", {
    configurable: true,
    get() {
      return programRef;
    },
    set(val) {
      globalThis.__baba = val;
    }
  });
  globalThis.__surfaceHost = globalThis.__babaHost;

  // Serialize lease_assigned snapshot hydration ahead of subsequent vm_* RPC calls.
  let leaseInitPromise = Promise.resolve();

  function extractErrorShape(err) {
    if (err && typeof err === "object" && err.shape && typeof err.shape === "object") {
      return err.shape;
    }
    const message = err instanceof Error ? err.message : String(err);
    return { code: "E_RUNTIME_FAILED", message };
  }

  function handleMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (_) {
      return;
    }
    if (!msg || typeof msg.type !== "string") {
      return;
    }

    if (msg.type === "lease_assigned") {
      if (msg.role === "leader" && msg.hasSnapshot) {
        const snapshot = msg.snapshot;
        leaseInitPromise = leaseInitPromise.then(async () => {
          try {
            if (programRef && typeof programRef.load === "function") {
              await programRef.load(snapshot);
            }
          } catch (_) {
            // Handled via explicit vm_load if needed.
          }
        });
      }
      return;
    }

    if (msg.type === "syscall_result") {
      const pending = pendingSyscalls.get(msg.id);
      if (!pending) {
        return;
      }
      pendingSyscalls.delete(msg.id);
      descend(pending.cause, () => {
        if (msg.ok) pending.resolve(msg.result);
        else pending.reject(makeHostError(msg.error));
      });
      return;
    }

    if (msg.type === "fs_watch_event") {
      if (msg.event && typeof msg.event.watchId === "string") {
        const handler = watchHandlers.get(msg.event.watchId);
        if (handler) {
          try {
            handler(msg.event);
          } catch (_) {}
        }
      }
      return;
    }

    if (msg.type === "vm_view" || msg.type === "vm_act" || msg.type === "vm_dump" || msg.type === "vm_load" || msg.type === "vm_birth") {
      const reqId = String(msg.id || "");
      (async () => {
        try {
          await leaseInitPromise;
          if (!programRef) {
            throw new Error("window.__baba was not registered by skill bundle");
          }
          let result;
          if (msg.type === "vm_view") {
            result = await descend(msg.cause, () => programRef.view(msg.route));
          } else if (msg.type === "vm_act") {
            result = await descend(msg.cause, () => programRef.act(msg.action, msg.payload, msg.route ? { route: msg.route } : undefined));
          } else if (msg.type === "vm_dump") {
            result = await programRef.dump();
          } else if (msg.type === "vm_birth") {
            const rule = typeof programRef.birth === "function";
            const born = rule ? await programRef.birth(msg.payload) : null;
            result = { rule, name: born && born.name, avatar: born && born.avatar };
          } else {
            await programRef.load(msg.snapshot);
            result = { ok: true };
          }
          const jsonOut = result === undefined ? "null" : JSON.stringify(result);
          sendReply(reqId, true, jsonOut);
        } catch (err) {
          sendReply(reqId, false, JSON.stringify(extractErrorShape(err)));
        }
      })();
    }
  }

  function fireTimer(id) {
    const entry = timers.get(id);
    if (!entry) {
      return;
    }
    if (!entry.repeat) {
      timers.delete(id);
    }
    try {
      entry.fn(...entry.args);
    } catch (_) {}
  }

  return {
    maybeSendReady,
    handleMessage,
    fireTimer
  };
})()`
