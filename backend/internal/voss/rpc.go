// WebSocket /__baba/rpc: the VM that runs a baba, the screens that show it, and the requests between them.
package voss

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const (
	wsReadLimitBytes  = 32 << 20 // 32 MiB
	defaultRPCTimeout = 10 * time.Second
)

type rpcReplyResult struct {
	raw json.RawMessage
	err error
}

type rpcRemoteError struct {
	shape contracts.HostErrorShape
}

func (e *rpcRemoteError) Error() string {
	return e.shape.Message
}

// vmFrame is a contracts.VMToVoss whose values are not decoded yet.
type vmFrame struct {
	Type   string                    `json:"type"`
	ID     string                    `json:"id,omitempty"`
	OK     bool                      `json:"ok,omitempty"`
	Result json.RawMessage           `json:"result,omitempty"`
	Error  *contracts.HostErrorShape `json:"error,omitempty"`
	Method contracts.HostCallName    `json:"method,omitempty"`
	Params any                       `json:"params,omitempty"`
	Cause  *contracts.CallCause      `json:"cause,omitempty"`
}

// socket is one WebSocket connection of a VM or a page.
type socket struct {
	id     string
	conn   *websocket.Conn
	ctx    context.Context
	cancel context.CancelFunc

	writeMu   sync.Mutex
	closeOnce sync.Once
}

func newSocket(id string, conn *websocket.Conn) *socket {
	ctx, cancel := context.WithCancel(context.Background())
	return &socket{id: id, conn: conn, ctx: ctx, cancel: cancel}
}

func (s *socket) write(frame any) {
	data, err := json.Marshal(frame)
	if err != nil {
		return
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()

	writeCtx, cancel := context.WithTimeout(s.ctx, 5*time.Second)
	defer cancel()
	_ = s.conn.Write(writeCtx, websocket.MessageText, data)
}

func (s *socket) close(code websocket.StatusCode, reason string) {
	s.closeOnce.Do(func() {
		s.cancel()
		_ = s.conn.Close(code, reason)
	})
}

// vmConnection is the connection of a VM. The voss asks, and the VM replies. The VM asks only for host calls.
type vmConnection struct {
	*socket

	readyOnce sync.Once
	readyCh   chan struct{}

	pendingMu sync.Mutex
	pending   map[string]chan rpcReplyResult
}

func newVMConnection(id string, conn *websocket.Conn) *vmConnection {
	return &vmConnection{
		socket:  newSocket(id, conn),
		readyCh: make(chan struct{}),
		pending: make(map[string]chan rpcReplyResult),
	}
}

func (c *vmConnection) send(frame contracts.VossToVM) { c.write(frame) }

func (c *vmConnection) markReady() {
	c.readyOnce.Do(func() {
		close(c.readyCh)
	})
}

func (c *vmConnection) waitReady(ctx context.Context) error {
	select {
	case <-c.readyCh:
		return nil
	case <-c.ctx.Done():
		return fmt.Errorf("the VM %s ended before it was ready", c.id)
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (c *vmConnection) failAllPending(err error) {
	c.pendingMu.Lock()
	for id, ch := range c.pending {
		ch <- rpcReplyResult{err: err}
		delete(c.pending, id)
	}
	c.pendingMu.Unlock()
}

func (c *vmConnection) forget(id string) {
	c.pendingMu.Lock()
	delete(c.pending, id)
	c.pendingMu.Unlock()
}

func (c *vmConnection) takeReply(msg vmFrame) {
	c.pendingMu.Lock()
	ch, exists := c.pending[msg.ID]
	delete(c.pending, msg.ID)
	c.pendingMu.Unlock()
	if !exists {
		return
	}
	if msg.OK {
		ch <- rpcReplyResult{raw: msg.Result}
		return
	}
	shape := contracts.HostErrorShape{Code: contracts.E_PROGRAM_FAILED, Message: "the program failed"}
	if msg.Error != nil {
		shape = *msg.Error
	}
	ch <- rpcReplyResult{err: &rpcRemoteError{shape: shape}}
}

// screen is the connection of a browser tab that shows a baba. Its requests are answered one after another.
type screen struct {
	*socket
	requests chan contracts.ScreenToVoss
}

func newScreen(id string, conn *websocket.Conn) *screen {
	return &screen{socket: newSocket(id, conn), requests: make(chan contracts.ScreenToVoss, 64)}
}

func (s *screen) send(frame contracts.VossToScreen) { s.write(frame) }

// refuse answers a screen's request with what went wrong. Without an id it says that the baba cannot run.
func (s *screen) refuse(id string, shape contracts.HostErrorShape) {
	s.send(contracts.VossToScreen{Type: "error", ID: id, Error: &shape})
}

func (d *Voss) askVMRaw(
	ctx context.Context,
	vm *vmConnection,
	buildFrame func(id string) contracts.VossToVM,
	timeout time.Duration,
	op *babaOp,
) (json.RawMessage, error) {
	if timeout <= 0 {
		timeout = defaultRPCTimeout
	}
	id := d.nextRPCID("rpc")
	ch := make(chan rpcReplyResult, 1)

	vm.pendingMu.Lock()
	if vm.ctx.Err() != nil {
		vm.pendingMu.Unlock()
		return nil, fmt.Errorf("the VM %s ended", vm.id)
	}
	vm.pending[id] = ch
	vm.pendingMu.Unlock()

	if op != nil {
		op.begin(id)
		defer op.settle()
	}
	vm.send(buildFrame(id))

	timer := time.NewTimer(timeout)
	defer timer.Stop()

wait:
	select {
	case res := <-ch:
		return res.raw, res.err
	case <-vm.ctx.Done():
		vm.forget(id)
		return nil, fmt.Errorf("the VM %s ended", vm.id)
	case <-ctx.Done():
		vm.forget(id)
		return nil, ctx.Err()
	case <-timer.C:
		if left := op.remaining(timeout); left > 0 {
			timer.Reset(left)
			goto wait
		}
		vm.forget(id)
		d.logf("the VM %s did not answer in time", vm.id)
		return nil, fmt.Errorf("the VM %s did not answer in time", vm.id)
	}
}

// askVM sends one request to a VM and waits for its reply.
func askVM[T any](
	ctx context.Context,
	d *Voss,
	vm *vmConnection,
	buildFrame func(id string) contracts.VossToVM,
) (T, error) {
	return askVMFor[T](ctx, d, nil, vm, buildFrame)
}

// askVMFor sends a view or act request on behalf of op, naming op as the cause of the host calls it leads to.
func askVMFor[T any](
	ctx context.Context,
	d *Voss,
	op *babaOp,
	vm *vmConnection,
	buildFrame func(id string) contracts.VossToVM,
) (T, error) {
	var zero T
	raw, err := d.askVMRaw(ctx, vm, func(id string) contracts.VossToVM {
		frame := buildFrame(id)
		if op != nil {
			frame.Cause = &contracts.CallCause{ID: id, Actor: op.actor, Action: frame.Action, Route: frame.Route}
		}
		return frame
	}, d.rpcTimeout, op)
	if err != nil {
		return zero, err
	}
	if len(raw) == 0 || string(raw) == "null" {
		return zero, nil
	}
	var out T
	if err := json.Unmarshal(raw, &out); err != nil {
		return zero, fmt.Errorf("decode the VM's reply: %w", err)
	}
	return out, nil
}

func (d *Voss) handleWS(w http.ResponseWriter, r *http.Request, parsedHost core.ParsedHostRoute) {
	token := r.URL.Query().Get("token")
	record, ok := d.getLaunchToken(token)
	if !ok {
		http.Error(w, "Invalid or expired launch token", http.StatusUnauthorized)
		return
	}

	if parsedHost.Kind == core.HostRouteBaba {
		if parsedHost.Skill != record.Skill || parsedHost.BabaID != record.BabaID {
			http.Error(w, "Launch token origin mismatch", http.StatusForbidden)
			return
		}
	} else {
		qSkill := r.URL.Query().Get("skill")
		qBabaID := r.URL.Query().Get("babaId")
		if qSkill != record.Skill || qBabaID != record.BabaID {
			http.Error(w, "Launch token scope mismatch", http.StatusForbidden)
			return
		}
	}

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		InsecureSkipVerify: true,
	})
	if err != nil {
		d.logf("websocket accept error (%s): %v", r.URL.Path, err)
		return
	}
	conn.SetReadLimit(wsReadLimitBytes)

	if record.trial != nil {
		d.serveTrialWS(conn, record.trial)
		return
	}

	switch {
	case record.ForVM:
		d.serveVM(newVMConnection("vm-"+randomHex(4), conn), record)
	case record.ForSettings:
		d.serveSettingsPage(newScreen("settings-"+randomHex(4), conn), record)
	default:
		d.serveScreen(newScreen("screen-"+randomHex(4), conn), record)
	}
}

// serveVM takes a baba's VM until its connection ends. The voss started it, and whoever did so holds the slot.
func (d *Voss) serveVM(vm *vmConnection, record launchTokenRecord) {
	slot := d.getOrCreateSlot(record.BabaID, record.Skill, record.HomeDir)
	if err := d.vmConnected(vm, slot); err != nil {
		d.logf("the VM of %s (%s) was turned away: %v", slot.babaID, slot.skill, err)
		vm.close(websocket.StatusPolicyViolation, "turned away")
		return
	}

	for {
		_, raw, err := vm.conn.Read(vm.ctx)
		if err != nil {
			break
		}
		var msg vmFrame
		if json.Unmarshal(raw, &msg) != nil {
			continue
		}
		switch msg.Type {
		case "ready":
			vm.markReady()
		case "reply":
			vm.takeReply(msg)
		case "call":
			go d.handleCall(vm, slot.babaID, msg)
		}
	}

	vm.cancel()
	slot.mu.Lock()
	if slot.vm == vm {
		slot.vm = nil // the next request must not find a VM that ended
	}
	slot.mu.Unlock()
	vm.failAllPending(fmt.Errorf("the VM %s ended", vm.id))
	if d.getSlot(slot.babaID) == slot && !d.isStopped() {
		d.vmLeft(slot, vm)
	}
}

// serveScreen lets a browser tab show a baba until its connection ends.
func (d *Voss) serveScreen(tab *screen, record launchTokenRecord) {
	slot := d.getOrCreateSlot(record.BabaID, record.Skill, record.HomeDir)
	slot.mu.Lock()
	slot.screens[tab.id] = tab
	slot.mu.Unlock()

	answered := make(chan struct{})
	go func() {
		defer close(answered)
		d.screenConnected(tab, slot)
		for {
			select {
			case <-tab.ctx.Done():
				return
			case msg := <-tab.requests:
				d.answerScreen(tab, record, msg)
			}
		}
	}()

	for {
		_, raw, err := tab.conn.Read(tab.ctx)
		if err != nil {
			break
		}
		var msg contracts.ScreenToVoss
		if json.Unmarshal(raw, &msg) != nil {
			continue
		}
		if msg.Type == "call" {
			tab.refuse(msg.ID, contracts.HostErrorShape{Code: contracts.E_INVALID_REQUEST, Message: "a page makes no host calls: the baba's program makes them"})
			continue
		}
		select {
		case tab.requests <- msg:
		case <-tab.ctx.Done():
		}
	}

	tab.cancel()
	<-answered
	d.screenLeft(tab, record.BabaID)
}

func (d *Voss) answerScreen(tab *screen, record launchTokenRecord, msg contracts.ScreenToVoss) {
	switch msg.Type {
	case "act":
		d.runScreenOp(tab, record, msg, d.handleScreenAct)
	case "view":
		d.runScreenOp(tab, record, msg, d.handleScreenView)
	case "skill_settings_get":
		d.handleSkillSettingsGet(tab, record, msg.ID)
	case "skill_settings_patch":
		d.handleSkillSettingsPatch(tab, record, msg)
	}
}

// vmOf returns the VM that runs the baba, or nil while it sleeps.
func (d *Voss) vmOf(slot *babaRuntimeSlot) *vmConnection {
	info, ok := d.babas.Get(slot.babaID)
	if !ok || info.VMID == nil {
		return nil
	}
	slot.mu.Lock()
	defer slot.mu.Unlock()
	if slot.vm == nil || slot.vm.id != *info.VMID {
		return nil
	}
	return slot.vm
}

// openScreens returns the browser tabs that show the baba now.
func (s *babaRuntimeSlot) openScreens() []*screen {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Collect(maps.Values(s.screens))
}

func screenIDs(screens []*screen) []string {
	ids := make([]string, 0, len(screens))
	for _, tab := range screens {
		ids = append(ids, tab.id)
	}
	return ids
}

// showOnScreens sends a view to every screen of the baba, except the one that already has it.
func (d *Voss) showOnScreens(slot *babaRuntimeSlot, gen int, view contracts.BabaView, except *screen) {
	for _, tab := range slot.openScreens() {
		if tab != except {
			tab.send(contracts.VossToScreen{Type: "view_push", Gen: gen, View: &view})
		}
	}
}

// noteStatus records a change of a baba's status and tells Studio.
func (d *Voss) noteStatus(ctx context.Context, slot *babaRuntimeSlot, effect *contracts.BabaTransitionEffect, actor contracts.AuditActor) {
	if effect == nil {
		return
	}
	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:     nowISO(),
		BabaID: slot.babaID,
		Skill:  slot.skill,
		Actor:  actor,
		Kind:   contracts.AuditKindBaba,
		From:   effect.From,
		To:     effect.To,
		Reason: string(effect.Reason),
	})
	d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
	d.emitStudioEvent(contracts.StudioEventHomesChanged, map[string]any{"babaId": slot.babaID})
}

// vmConnected gives a sleeping baba to the VM the voss started for it.
func (d *Voss) vmConnected(vm *vmConnection, slot *babaRuntimeSlot) error {
	ctx := context.Background()
	defer func() {
		slot.mu.Lock()
		waiters := slot.vmWaiters
		slot.vmWaiters = nil
		slot.mu.Unlock()
		for _, ch := range waiters {
			close(ch)
		}
	}()

	if _, err := d.hydrate(ctx, slot); err != nil {
		return err
	}
	if d.awake(slot.babaID) {
		return errors.New("another VM runs the baba")
	}
	effect, _, err := d.babas.Wake(slot.babaID, vm.id)
	if err != nil {
		return err
	}
	slot.mu.Lock()
	slot.vm = vm
	slot.mu.Unlock()
	d.noteStatus(ctx, slot, effect, contracts.AuditActorSystem)
	return nil
}

// screenConnected wakes the baba for a browser tab. The tab runs none of the program: it asks for views, sends actions,
// and is told when the view changes.
func (d *Voss) screenConnected(tab *screen, slot *babaRuntimeSlot) {
	ctx := context.Background()
	if err := slot.acquire(tab.ctx); err != nil {
		return
	}
	defer slot.release()

	if _, err := d.wakeLocked(ctx, slot); err != nil {
		tab.refuse("", errorShape(err))
		tab.close(websocket.StatusPolicyViolation, "the baba cannot run here")
		return
	}
	slot.mu.Lock()
	reloaded := slot.reloading // the voss asked this page to load again, so no person opened anything
	slot.reloading = false
	slot.mu.Unlock()

	slot.cancelTimers()
	effect, info := d.babas.SetScreens(slot.babaID, screenIDs(slot.openScreens()), !reloaded)
	d.recordOpenBaba(slot)
	d.noteStatus(ctx, slot, effect, contracts.AuditActorPerson)
	tab.send(contracts.VossToScreen{Type: "screen", Gen: info.Gen})
}

// screenLeft notes that a browser tab went away. The baba counts as shown a little longer, for the tab may only be
// loading again.
func (d *Voss) screenLeft(tab *screen, babaID string) {
	slot := d.getSlot(babaID)
	if slot == nil || d.isStopped() {
		return
	}
	slot.mu.Lock()
	delete(slot.screens, tab.id)
	slot.mu.Unlock()

	if len(slot.openScreens()) > 0 {
		d.babas.SetScreens(slot.babaID, screenIDs(slot.openScreens()), false)
		return
	}

	slot.mu.Lock()
	wait := d.screenGrace
	if slot.reloading {
		wait = d.pageWait
	}
	if slot.screenTimer != nil {
		slot.screenTimer.Stop()
	}
	var timer *time.Timer
	timer = time.AfterFunc(wait, func() {
		slot.mu.Lock()
		stale := slot.screenTimer != timer
		reloaded := slot.reloading
		if !stale {
			slot.screenTimer, slot.reloading = nil, false
		}
		slot.mu.Unlock()
		if stale || d.isStopped() {
			return
		}
		effect, _ := d.babas.SetScreens(slot.babaID, screenIDs(slot.openScreens()), !reloaded)
		d.noteStatus(context.Background(), slot, effect, contracts.AuditActorPerson)
		slot.touch()
		if !d.awake(slot.babaID) && slot.acquireWithTimeout(time.Second) { // it could not run, and nobody looks any more
			if !d.awake(slot.babaID) && len(slot.openScreens()) == 0 {
				d.settle(context.Background(), slot)
			}
			slot.release()
		}
	})
	slot.screenTimer = timer
	slot.mu.Unlock()
}

// vmLeft handles a VM that ended. One the voss stopped itself has already lost the baba, and nothing is left to do.
// One that ended by itself leaves the baba asleep, with its screens waiting: the next request starts a new VM from the
// last save.
func (d *Voss) vmLeft(slot *babaRuntimeSlot, vm *vmConnection) {
	ctx := context.Background()
	if err := slot.acquire(ctx); err != nil {
		return
	}
	defer slot.release()
	if d.isStopped() {
		return
	}
	effect := d.babas.DropVM(slot.babaID, vm.id, contracts.BabaTransitionStopped)
	if effect == nil {
		return
	}
	d.logf("the program of %s (%s) stopped by itself", slot.babaID, slot.skill)
	d.stopVM(ctx, slot, "")
	d.noteStatus(ctx, slot, effect, contracts.AuditActorSystem)
	if len(slot.openScreens()) == 0 {
		d.settle(ctx, slot)
	}
}

func (d *Voss) handleCall(vm *vmConnection, babaID string, msg vmFrame) {
	fail := func(shape contracts.HostErrorShape) {
		vm.send(contracts.VossToVM{Type: "call_result", ID: msg.ID, Error: &shape})
	}
	slot := d.getSlot(babaID)
	var program *contracts.DiscoveredSkill
	if slot != nil {
		program = slot.getProgram()
	}
	if program == nil {
		fail(contracts.HostErrorShape{Code: contracts.E_NOT_FOUND, Message: fmt.Sprintf(`baba "%s" has no code here`, babaID)})
		return
	}

	var cause contracts.CallCause
	if msg.Cause != nil {
		cause = *msg.Cause
	}
	result, err := d.hostCalls.Execute(vm.ctx, msg.Method, msg.Params, contracts.CallContext{
		BabaID:  babaID,
		Skill:   *program,
		HomeDir: slot.getHomeDir(),
		Cause:   cause,
		EmitWatchEvent: func(event contracts.FsWatchEvent) {
			vm.send(contracts.VossToVM{Type: "watch_event", Event: &event})
			if msg.Method == contracts.CallBlueprintWatch {
				go d.showBlueprintChange(vm, babaID)
			}
		},
	})
	if err != nil {
		fail(errorShape(err))
		return
	}
	vm.send(contracts.VossToVM{Type: "call_result", ID: msg.ID, OK: true, Result: result})
}

// runScreenOp runs one act or view of a screen. It returns early when the operation waits on a held host call, so the
// page's other requests keep flowing.
func (d *Voss) runScreenOp(
	tab *screen,
	record launchTokenRecord,
	msg contracts.ScreenToVoss,
	run func(*babaOp, *screen, contracts.ScreenToVoss),
) {
	slot := d.getOrCreateSlot(record.BabaID, record.Skill, record.HomeDir)
	_, _, _ = untilHeld(tab.ctx, func(ctx context.Context, onHold func(contracts.HeldCall)) (struct{}, error) {
		op, err := slot.beginOp(ctx, contracts.AuditActorPerson, onHold)
		if err != nil {
			return struct{}{}, err
		}
		defer op.end()
		run(op, tab, msg)
		return struct{}{}, nil
	}, func(struct{}, error) {})
}

// programFailure is what a screen is told when its baba did not answer.
func programFailure(err error) contracts.HostErrorShape {
	shape := errorShape(err)
	if shape.Code == contracts.E_INTERNAL {
		shape.Code = contracts.E_PROGRAM_FAILED
	}
	return shape
}

func (d *Voss) handleScreenAct(op *babaOp, tab *screen, msg contracts.ScreenToVoss) {
	ctx := context.Background()
	slot := op.slot

	start := time.Now()
	vm, err := d.wakeLocked(ctx, slot)
	if err != nil {
		tab.refuse(msg.ID, programFailure(err))
		return
	}

	genBefore := 0
	if info, ok := d.babas.Get(slot.babaID); ok {
		genBefore = info.Gen
	}

	result, err := askVMFor[contracts.ActResult](ctx, d, op, vm, func(id string) contracts.VossToVM {
		return contracts.VossToVM{Type: "act", ID: id, Action: msg.Action, Payload: msg.Payload, Route: msg.Route}
	})
	if err != nil {
		d.logf("the person's action %s on %s failed: %v", msg.Action, slot.babaID, err)
		tab.refuse(msg.ID, programFailure(err))
		return
	}

	if op.held() { // the baba may have moved on while the person decided
		if info, ok := d.babas.Get(slot.babaID); ok {
			genBefore = info.Gen
		}
	}

	if !result.OK {
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:        nowISO(),
			BabaID:    slot.babaID,
			Skill:     slot.skill,
			Actor:     contracts.AuditActorPerson,
			Kind:      contracts.AuditKindAct,
			Action:    msg.Action,
			GenBefore: genBefore,
			GenAfter:  genBefore,
			Status:    422,
			Quiet:     false,
			Reason:    result.Reason,
			LatencyMs: op.latencyMs(start),
		})
		tab.send(contracts.VossToScreen{Type: "act_result", ID: msg.ID, Gen: genBefore, Result: &result})
		return
	}

	genAfter := genBefore
	if !result.Quiet {
		genAfter, err = d.babas.AdvanceGen(slot.babaID)
		if err == nil {
			slot.setChange(&contracts.BabaChange{By: contracts.AuditActorPerson, Action: msg.Action, Summary: result.Summary, At: nowISO()})
			err = d.saveState(ctx, slot, vm, genAfter)
		}
		if err != nil {
			d.logf("the person's action %s on %s was not saved: %v", msg.Action, slot.babaID, err)
			shape := errorShape(err)
			shape.Message = "The change was not saved: " + shape.Message
			tab.refuse(msg.ID, shape)
			return
		}
		d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
	}

	route := cmp.Or(result.Route, msg.Route, "/")
	d.babas.SetRoute(slot.babaID, route)

	view, viewErr := askVMFor[contracts.BabaView](ctx, d, op, vm, func(id string) contracts.VossToVM {
		return contracts.VossToVM{Type: "view", ID: id, Route: route}
	})
	if viewErr != nil {
		tab.refuse(msg.ID, programFailure(viewErr))
		return
	}
	normalizeView(&view)
	slot.setTitle(view.Title)

	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:        nowISO(),
		BabaID:    slot.babaID,
		Skill:     slot.skill,
		Actor:     contracts.AuditActorPerson,
		Kind:      contracts.AuditKindAct,
		Action:    msg.Action,
		GenBefore: genBefore,
		GenAfter:  genAfter,
		Status:    200,
		Quiet:     result.Quiet,
		LatencyMs: op.latencyMs(start),
	})

	tab.send(contracts.VossToScreen{Type: "act_result", ID: msg.ID, Gen: genAfter, Result: &result, View: &view})
	d.showOnScreens(slot, genAfter, view, tab)
}

func (d *Voss) handleScreenView(op *babaOp, tab *screen, msg contracts.ScreenToVoss) {
	ctx := context.Background()
	slot := op.slot

	vm, err := d.wakeLocked(ctx, slot)
	if err != nil {
		tab.refuse(msg.ID, programFailure(err))
		return
	}

	gen := 0
	if info, ok := d.babas.Get(slot.babaID); ok {
		gen = info.Gen
	}
	route := cmp.Or(msg.Route, "/")
	d.babas.SetRoute(slot.babaID, route)

	view, err := askVMFor[contracts.BabaView](ctx, d, op, vm, func(id string) contracts.VossToVM {
		return contracts.VossToVM{Type: "view", ID: id, Route: route}
	})
	if err != nil {
		d.logf("the person's view of %s failed: %v", slot.babaID, err)
		tab.refuse(msg.ID, programFailure(err))
		return
	}
	normalizeView(&view)
	slot.setTitle(view.Title)

	tab.send(contracts.VossToScreen{Type: "view_result", ID: msg.ID, Gen: gen, View: &view})
}

// settingsPage is the connection of a page that shows the settings of a skill. It belongs to no baba.
type settingsPage struct {
	*screen
	skill   string
	homeDir string
}

func (d *Voss) serveSettingsPage(tab *screen, record launchTokenRecord) {
	page := &settingsPage{screen: tab, skill: record.Skill, homeDir: record.HomeDir}

	d.settingsPagesMu.Lock()
	d.settingsPages[page.id] = page
	d.settingsPagesMu.Unlock()

	defer func() {
		d.settingsPagesMu.Lock()
		delete(d.settingsPages, page.id)
		d.settingsPagesMu.Unlock()
		page.close(websocket.StatusNormalClosure, "closed")
	}()

	for {
		_, raw, err := page.conn.Read(page.ctx)
		if err != nil {
			break
		}
		var msg contracts.ScreenToVoss
		if json.Unmarshal(raw, &msg) != nil {
			continue
		}
		switch msg.Type {
		case "skill_settings_get":
			d.handleSkillSettingsGet(tab, record, msg.ID)
		case "skill_settings_patch":
			d.handleSkillSettingsPatch(tab, record, msg)
		}
	}
}

func (d *Voss) handleSkillSettingsGet(tab *screen, record launchTokenRecord, id string) {
	settings, err := d.GetLayeredSkillSettings(context.Background(), record.Skill, record.HomeDir)
	sendSkillSettings(tab, id, settings, err)
}

func (d *Voss) handleSkillSettingsPatch(tab *screen, record launchTokenRecord, msg contracts.ScreenToVoss) {
	settings, err := d.UpdateSkillSettings(context.Background(), record.Skill, record.HomeDir, msg)
	sendSkillSettings(tab, msg.ID, settings, err)
}

func sendSkillSettings(tab *screen, id string, settings contracts.LayeredSkillSettingsSnapshot, err error) {
	frame := contracts.VossToScreen{Type: "skill_settings_result", ID: id, OK: err == nil, SkillSettings: &settings}
	if err != nil {
		frame.Error = &contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()}
	}
	tab.send(frame)
}

func normalizeView(v *contracts.BabaView) {
	if v == nil {
		return
	}
	if v.Facts == nil {
		v.Facts = map[string]any{}
	}
	if v.Actions == nil {
		v.Actions = []contracts.ActionDescriptor{}
	}
}
