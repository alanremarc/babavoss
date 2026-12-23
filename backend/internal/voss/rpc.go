// What the voss asks of a VM and answers its program, and the WebSocket /__baba/rpc of the screens that show a baba.
package voss

import (
	"cmp"
	"context"
	"encoding/json"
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

// screen is the connection of a browser tab that shows a baba. Its requests are answered one after another.
type screen struct {
	id       string
	conn     *websocket.Conn
	ctx      context.Context
	cancel   context.CancelFunc
	requests chan contracts.ScreenToVoss

	writeMu   sync.Mutex
	closeOnce sync.Once
}

func newScreen(id string, conn *websocket.Conn) *screen {
	ctx, cancel := context.WithCancel(context.Background())
	return &screen{id: id, conn: conn, ctx: ctx, cancel: cancel, requests: make(chan contracts.ScreenToVoss, 64)}
}

func (s *screen) send(frame contracts.VossToScreen) {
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

func (s *screen) close(code websocket.StatusCode, reason string) {
	s.closeOnce.Do(func() {
		s.cancel()
		_ = s.conn.Close(code, reason)
	})
}

// refuse answers a screen's request with what went wrong. Without an id it says that the baba cannot run.
func (s *screen) refuse(id string, shape contracts.HostErrorShape) {
	s.send(contracts.VossToScreen{Type: "error", ID: id, Error: &shape})
}

// askVM makes one request of a VM and waits for its answer, at most rpcTimeout. On behalf of op, it names the request as
// the cause of the host calls it leads to, and time spent waiting for the person does not count.
func askVM[T any](
	ctx context.Context,
	d *Voss,
	op *babaOp,
	vm contracts.VM,
	cause contracts.CallCause,
	request func(ctx context.Context, cause *contracts.CallCause) (T, error),
) (T, error) {
	var named *contracts.CallCause
	if op != nil {
		cause.ID, cause.Actor = d.nextRPCID("rpc"), op.actor
		named = &cause
		op.begin(cause.ID)
		defer op.settle()
	}
	timeout := d.rpcTimeout
	if timeout <= 0 {
		timeout = defaultRPCTimeout
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	type answer struct {
		value T
		err   error
	}
	answered := make(chan answer, 1)
	go func() {
		value, err := request(ctx, named)
		answered <- answer{value, err}
	}()

	timer := time.NewTimer(timeout)
	defer timer.Stop()
	for {
		select {
		case got := <-answered:
			return got.value, got.err
		case <-timer.C:
			if left := op.remaining(timeout); left > 0 {
				timer.Reset(left)
				continue
			}
			d.logf("the VM %s did not answer in time", vm.ID())
			var none T
			return none, fmt.Errorf("the VM %s did not answer in time", vm.ID())
		}
	}
}

func (d *Voss) askView(ctx context.Context, op *babaOp, vm contracts.VM, route string) (contracts.BabaView, error) {
	return askVM(ctx, d, op, vm, contracts.CallCause{Route: route},
		func(ctx context.Context, cause *contracts.CallCause) (contracts.BabaView, error) {
			return vm.View(ctx, route, cause)
		})
}

func (d *Voss) askAct(ctx context.Context, op *babaOp, vm contracts.VM, action string, payload any, route string) (contracts.ActResult, error) {
	return askVM(ctx, d, op, vm, contracts.CallCause{Action: action, Route: route},
		func(ctx context.Context, cause *contracts.CallCause) (contracts.ActResult, error) {
			return vm.Act(ctx, action, payload, route, cause)
		})
}

func (d *Voss) askDump(ctx context.Context, vm contracts.VM) (any, error) {
	return askVM(ctx, d, nil, vm, contracts.CallCause{},
		func(ctx context.Context, _ *contracts.CallCause) (any, error) { return vm.Dump(ctx) })
}

func (d *Voss) askLoad(ctx context.Context, vm contracts.VM, state any) error {
	_, err := askVM(ctx, d, nil, vm, contracts.CallCause{},
		func(ctx context.Context, _ *contracts.CallCause) (struct{}, error) {
			return struct{}{}, vm.Load(ctx, state)
		})
	return err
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

	if record.ForSettings {
		d.serveSettingsPage(newScreen("settings-"+randomHex(4), conn), record)
		return
	}
	d.serveScreen(newScreen("screen-"+randomHex(4), conn), record)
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

// vmOf returns the VM that runs the baba, or nil while it sleeps or starts, and when the VM ended.
func (d *Voss) vmOf(slot *babaRuntimeSlot) contracts.VM {
	info, ok := d.babas.Get(slot.babaID)
	if !ok || info.VMID == nil {
		return nil
	}
	slot.mu.Lock()
	defer slot.mu.Unlock()
	if slot.vm == nil || slot.vm.ID() != *info.VMID {
		return nil
	}
	select {
	case <-slot.vm.Done():
		return nil
	default:
		return slot.vm
	}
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

// followVM waits for a VM to end. One the voss stopped itself has already lost the baba, and nothing is left to do.
// One that ended by itself leaves the baba asleep, with its screens waiting: the next request starts a new VM from the
// last save.
func (d *Voss) followVM(slot *babaRuntimeSlot, vm contracts.VM) {
	<-vm.Done()
	if d.getSlot(slot.babaID) != slot || d.isStopped() {
		return
	}
	ctx := context.Background()
	if err := slot.acquire(ctx); err != nil {
		return
	}
	defer slot.release()
	if d.isStopped() {
		return
	}
	effect := d.babas.DropVM(slot.babaID, vm.ID(), contracts.BabaTransitionStopped)
	if effect == nil {
		return
	}
	d.logf("the program of %s (%s) stopped by itself", slot.babaID, slot.skill)
	d.stopVM(ctx, slot)
	d.noteStatus(ctx, slot, effect, contracts.AuditActorSystem)
	if len(slot.openScreens()) == 0 {
		d.settle(ctx, slot)
	}
}

// babaCalls answers the host calls of a baba's program.
type babaCalls struct {
	d      *Voss
	babaID string
}

func (c babaCalls) Call(ctx context.Context, vm contracts.VM, name contracts.HostCallName, params json.RawMessage, cause *contracts.CallCause) (any, error) {
	slot := c.d.getSlot(c.babaID)
	var program *contracts.DiscoveredSkill
	if slot != nil {
		program = slot.getProgram()
	}
	if program == nil {
		return nil, contracts.HostErrorShape{Code: contracts.E_NOT_FOUND, Message: fmt.Sprintf(`baba "%s" has no code here`, c.babaID)}
	}
	callCtx := contracts.CallContext{
		BabaID:  c.babaID,
		Skill:   *program,
		HomeDir: slot.getHomeDir(),
		EmitWatchEvent: func(event contracts.FsWatchEvent) {
			vm.WatchEvent(event)
			if name == contracts.CallBlueprintWatch {
				go c.d.showBlueprintChange(ctx, vm, c.babaID)
			}
		},
	}
	if cause != nil {
		callCtx.Cause = *cause
	}
	return c.d.hostCalls.Execute(ctx, name, params, callCtx)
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

	result, err := d.askAct(ctx, op, vm, msg.Action, msg.Payload, msg.Route)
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

	view, viewErr := d.askView(ctx, op, vm, route)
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

	view, err := d.askView(ctx, op, vm, route)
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
