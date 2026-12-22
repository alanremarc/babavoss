// WebSocket /__baba/rpc endpoint, leader/follower lease lifecycle, syscall dispatch, and VM RPC calls.
package daemon

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/adapters/capabilities"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

const (
	wsReadLimitBytes  = 32 << 20 // 32 MiB
	defaultRPCTimeout = 10 * time.Second
)

type wsSocketData struct {
	ClientID    string
	BabaID      string
	Skill       string
	HomeDir     string
	LaunchToken string
	Headless    bool
}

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

type inboundClientFrame struct {
	Type    string                    `json:"type"`
	Role    contracts.ClientRole      `json:"role,omitempty"`
	Steal   bool                      `json:"steal,omitempty"`
	ID      string                    `json:"id,omitempty"`
	OK      bool                      `json:"ok,omitempty"`
	Result  json.RawMessage           `json:"result,omitempty"`
	Error   *contracts.HostErrorShape `json:"error,omitempty"`
	Method  contracts.CapabilityName  `json:"method,omitempty"`
	Params  json.RawMessage           `json:"params,omitempty"`
	Action  string                    `json:"action,omitempty"`
	Payload json.RawMessage           `json:"payload,omitempty"`
	Route   string                    `json:"route,omitempty"`
	Cause   *contracts.CallCause      `json:"cause,omitempty"`
	State   json.RawMessage           `json:"state,omitempty"`
	Layer   contracts.ConfigLayer     `json:"layer,omitempty"`
	Values  map[string]any            `json:"values,omitempty"`
	Reset   bool                      `json:"reset,omitempty"`
	Keys    []string                  `json:"keys,omitempty"`
}

type connectedClient struct {
	clientID string
	role     contracts.ClientRole
	conn     *websocket.Conn

	ctx    context.Context
	cancel context.CancelFunc

	readyOnce sync.Once
	readyCh   chan struct{}

	writeMu   sync.Mutex
	closeOnce sync.Once

	pendingMu sync.Mutex
	pending   map[string]chan rpcReplyResult

	workCh chan inboundClientFrame
}

func newConnectedClient(clientID string, role contracts.ClientRole, conn *websocket.Conn) *connectedClient {
	ctx, cancel := context.WithCancel(context.Background())
	return &connectedClient{
		clientID: clientID,
		role:     role,
		conn:     conn,
		ctx:      ctx,
		cancel:   cancel,
		readyCh:  make(chan struct{}),
		pending:  make(map[string]chan rpcReplyResult),
		workCh:   make(chan inboundClientFrame, 64),
	}
}

func (c *connectedClient) markReady() {
	c.readyOnce.Do(func() {
		close(c.readyCh)
	})
}

func (c *connectedClient) waitReady(ctx context.Context) error {
	select {
	case <-c.readyCh:
		return nil
	case <-c.ctx.Done():
		return fmt.Errorf("client %s disconnected before ready", c.clientID)
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (c *connectedClient) send(msg contracts.RpcDaemonToClient) {
	data, err := json.Marshal(msg)
	if err != nil {
		return
	}
	c.writeMu.Lock()
	defer c.writeMu.Unlock()

	writeCtx, cancel := context.WithTimeout(c.ctx, 5*time.Second)
	defer cancel()
	_ = c.conn.Write(writeCtx, websocket.MessageText, data)
}

func (c *connectedClient) close(code websocket.StatusCode, reason string) {
	c.closeOnce.Do(func() {
		c.cancel()
		_ = c.conn.Close(code, reason)
	})
}

func (c *connectedClient) failAllPending(err error) {
	c.pendingMu.Lock()
	for id, ch := range c.pending {
		ch <- rpcReplyResult{err: err}
		delete(c.pending, id)
	}
	c.pendingMu.Unlock()
}

func (c *connectedClient) takeReply(msg inboundClientFrame) {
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
	shape := contracts.HostErrorShape{Code: contracts.E_RUNTIME_FAILED, Message: "client RPC error"}
	if msg.Error != nil {
		shape = *msg.Error
	}
	ch <- rpcReplyResult{err: &rpcRemoteError{shape: shape}}
}

func (d *Daemon) callClientRaw(
	ctx context.Context,
	client *connectedClient,
	buildFrame func(id string) contracts.RpcDaemonToClient,
	timeout time.Duration,
	op *babaOp,
) (json.RawMessage, error) {
	if timeout <= 0 {
		timeout = defaultRPCTimeout
	}
	id := d.nextRPCID("rpc")
	ch := make(chan rpcReplyResult, 1)

	client.pendingMu.Lock()
	if client.ctx.Err() != nil {
		client.pendingMu.Unlock()
		return nil, fmt.Errorf("client %s disconnected", client.clientID)
	}
	client.pending[id] = ch
	client.pendingMu.Unlock()

	if op != nil {
		op.begin(id)
		defer op.settle()
	}
	client.send(buildFrame(id))

	timer := time.NewTimer(timeout)
	defer timer.Stop()

wait:
	select {
	case res := <-ch:
		return res.raw, res.err
	case <-client.ctx.Done():
		client.pendingMu.Lock()
		delete(client.pending, id)
		client.pendingMu.Unlock()
		return nil, fmt.Errorf("client %s disconnected", client.clientID)
	case <-ctx.Done():
		client.pendingMu.Lock()
		delete(client.pending, id)
		client.pendingMu.Unlock()
		return nil, ctx.Err()
	case <-timer.C:
		if left := op.remaining(timeout); left > 0 {
			timer.Reset(left)
			goto wait
		}
		client.pendingMu.Lock()
		delete(client.pending, id)
		client.pendingMu.Unlock()
		d.logf("RPC timeout calling client %s", client.clientID)
		return nil, fmt.Errorf("RPC timeout calling client %s", client.clientID)
	}
}

func callClient[T any](
	ctx context.Context,
	d *Daemon,
	client *connectedClient,
	buildFrame func(id string) contracts.RpcDaemonToClient,
) (T, error) {
	return callClientFor[T](ctx, d, nil, client, buildFrame)
}

// callClientFor sends a view or act request on behalf of op, naming op as the cause of the host calls it leads to.
func callClientFor[T any](
	ctx context.Context,
	d *Daemon,
	op *babaOp,
	client *connectedClient,
	buildFrame func(id string) contracts.RpcDaemonToClient,
) (T, error) {
	var zero T
	raw, err := d.callClientRaw(ctx, client, func(id string) contracts.RpcDaemonToClient {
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
		return zero, fmt.Errorf("decode RPC reply: %w", err)
	}
	return out, nil
}

func (d *Daemon) handleWS(w http.ResponseWriter, r *http.Request, parsedHost core.ParsedHostRoute) {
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

	prefix := "br"
	role := contracts.ClientRoleBrowser
	if record.Headless {
		prefix = "hl"
		role = contracts.ClientRoleHeadless
	} else if record.SettingsView {
		prefix = "st"
	}
	clientID := fmt.Sprintf("%s-%s", prefix, randomHex(4))

	if record.SettingsView {
		d.serveSettingsWS(conn, clientID, record)
		return
	}

	data := wsSocketData{
		ClientID:    clientID,
		BabaID:      record.BabaID,
		Skill:       record.Skill,
		HomeDir:     record.HomeDir,
		LaunchToken: token,
		Headless:    record.Headless,
	}

	slot := d.getOrCreateSlot(data.BabaID, data.Skill, data.HomeDir)
	client := newConnectedClient(clientID, role, conn)

	slot.mu.Lock()
	slot.clients[clientID] = client
	slot.mu.Unlock()

	workDone := make(chan struct{})
	go func() {
		defer close(workDone)
		for {
			select {
			case <-client.ctx.Done():
				return
			case msg, ok := <-client.workCh:
				if !ok {
					return
				}
				switch msg.Type {
				case "hello":
					d.handleWsHello(client, data, msg.Steal)
				case "person_act":
					d.runPersonOp(client, data, msg, d.handlePersonAct)
				case "person_view":
					d.runPersonOp(client, data, msg, d.handlePersonView)
				case "state_flush":
					d.handleStateFlush(client, data, msg.State)
				case "skill_settings_get":
					d.handleSkillSettingsGet(client.send, data.Skill, data.HomeDir, msg.ID)
				case "skill_settings_patch":
					d.handleSkillSettingsPatch(client.send, data.Skill, data.HomeDir, msg)
				}
			}
		}
	}()

	// Read loop owns conn.Read exclusively.
	for {
		_, raw, readErr := conn.Read(client.ctx)
		if readErr != nil {
			break
		}

		var msg inboundClientFrame
		if err := json.Unmarshal(raw, &msg); err != nil {
			continue
		}

		switch msg.Type {
		case "ready":
			client.markReady()

		case "reply":
			client.takeReply(msg)

		case "syscall":
			frameCopy := msg
			go d.handleSyscall(client, data, frameCopy)

		case "hello", "person_act", "person_view", "state_flush", "skill_settings_get", "skill_settings_patch":
			select {
			case client.workCh <- msg:
			case <-client.ctx.Done():
			}
		}
	}

	client.cancel()
	<-workDone
	d.handleWsDisconnect(client, data)
}

func (d *Daemon) getLeaderClient(slot *babaRuntimeSlot) *connectedClient {
	snap, ok := d.babas.Get(slot.babaID)
	if !ok || snap.LeaderClientID == nil {
		return nil
	}
	slot.mu.Lock()
	c := slot.clients[*snap.LeaderClientID]
	slot.mu.Unlock()
	return c
}

func (d *Daemon) pushViewToFollowers(slot *babaRuntimeSlot, gen int, view contracts.ViewSnapshot, excludeClientID string) {
	slot.mu.Lock()
	targets := make([]*connectedClient, 0, len(slot.clients))
	for _, c := range slot.clients {
		if c.role == contracts.ClientRoleBrowser && c.clientID != excludeClientID {
			targets = append(targets, c)
		}
	}
	slot.mu.Unlock()

	viewCopy := view
	for _, c := range targets {
		c.send(contracts.RpcDaemonToClient{
			Type: "view_push",
			Gen:  gen,
			View: &viewCopy,
		})
	}
}

func (d *Daemon) handleWsHello(client *connectedClient, data wsSocketData, steal bool) {
	ctx := context.Background()
	slot := d.getOrCreateSlot(data.BabaID, data.Skill, data.HomeDir)

	if client.role == contracts.ClientRoleHeadless {
		saved, hydrateErr := d.hydrate(ctx, slot)
		currentSnap, ok := d.babas.Get(slot.babaID)

		if hydrateErr == nil && ok && currentSnap.State == contracts.BabaStateClosed {
			woke, err := d.babas.WakeHeadless(slot.babaID, client.clientID)
			if err != nil {
				return
			}
			if woke.Effect != nil {
				_ = d.appendAudit(ctx, contracts.AuditEvent{
					TS:     nowISO(),
					BabaID: slot.babaID,
					Skill:  slot.skill,
					Actor:  contracts.AuditActorSystem,
					Kind:   contracts.AuditKindBaba,
					From:   woke.Effect.From,
					To:     woke.Effect.To,
					Reason: string(woke.Effect.Reason),
				})
				d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
			}

			frame := contracts.RpcDaemonToClient{
				Type:        "lease_assigned",
				Role:        contracts.LeaseRoleLeader,
				ClientID:    client.clientID,
				Gen:         woke.Snapshot.Gen,
				Snapshot:    stateOf(saved),
				HasSnapshot: stateOf(saved) != nil,
			}
			client.send(frame)

			slot.mu.Lock()
			waiters := slot.waitingLeaders
			slot.waitingLeaders = nil
			slot.mu.Unlock()
			for _, ch := range waiters {
				close(ch)
			}
		} else {
			client.send(contracts.RpcDaemonToClient{
				Type:   "lease_demoted",
				Reason: "browser holds baba",
			})
		}
		return
	}

	if snap, ok := d.babas.Get(slot.babaID); ok && snap.State == contracts.BabaStateHeadless {
		d.waitUntilAnswered(client.ctx, slot)
	}
	if err := slot.acquire(client.ctx); err != nil {
		return
	}
	defer slot.release()

	saved, err := d.hydrate(ctx, slot)
	if err == nil && !d.awake(slot.babaID) {
		err = d.claim(slot)
	}
	if err != nil {
		shape := errorShape(err)
		client.send(contracts.RpcDaemonToClient{Type: "error", Error: &shape})
		client.close(websocket.StatusPolicyViolation, "the baba cannot run here")
		return
	}
	slot.cancelTimers()
	if program := d.ownProgram(slot); program != nil {
		slot.setProgram(program)
	}

	currentSnap, hasSnap := d.babas.Get(slot.babaID)
	latestSnapshot := saved
	staleLeaderReplaced := false

	if hasSnap && currentSnap.State == contracts.BabaStateBrowser && currentSnap.LeaderClientID != nil {
		priorID := *currentSnap.LeaderClientID
		if priorID != client.clientID {
			slot.mu.Lock()
			_, priorAlive := slot.clients[priorID]
			slot.mu.Unlock()
			if !priorAlive {
				// Prior browser WS dropped during a reload grace window; clean it up silently so the reloaded tab takes leadership cleanly.
				d.babas.DisconnectClient(slot.babaID, priorID, contracts.BabaTransitionReload, false)
				currentSnap, hasSnap = d.babas.Get(slot.babaID)
				staleLeaderReplaced = true
			}
		}
	}

	if hasSnap && currentSnap.State == contracts.BabaStateHeadless {
		headlessClient := d.getLeaderClient(slot)
		if headlessClient != nil {
			if waitErr := headlessClient.waitReady(ctx); waitErr == nil {
				if err := d.persistCheckpoint(ctx, slot, headlessClient, currentSnap.Gen); err == nil {
					if reloaded, loadErr := d.saves.Load(ctx, slot.babaID); loadErr == nil && reloaded != nil {
						latestSnapshot = reloaded
					}
				}
			}
			slot.mu.Lock()
			delete(slot.clients, headlessClient.clientID)
			slot.mu.Unlock()
			headlessClient.close(websocket.StatusNormalClosure, "promoted to browser")
		}

		slot.mu.Lock()
		toStop := slot.headlessInstance
		slot.headlessInstance = nil
		slot.mu.Unlock()
		d.stopInstance(toStop)
	} else if hasSnap && currentSnap.State == contracts.BabaStateBrowser && steal {
		priorLeader := d.getLeaderClient(slot)
		if priorLeader != nil && priorLeader.clientID != client.clientID {
			if err := d.persistCheckpoint(ctx, slot, priorLeader, currentSnap.Gen); err == nil {
				if reloaded, loadErr := d.saves.Load(ctx, slot.babaID); loadErr == nil && reloaded != nil {
					latestSnapshot = reloaded
				}
			}
			priorLeader.send(contracts.RpcDaemonToClient{
				Type:   "lease_demoted",
				Reason: "taken over by another tab",
			})
		}
	}

	slot.mu.Lock()
	isReloadReconnect := slot.reloading || staleLeaderReplaced
	slot.reloading = false
	slot.mu.Unlock()

	connected, err := d.babas.ConnectBrowser(slot.babaID, client.clientID, steal, !isReloadReconnect)
	if err != nil {
		return
	}
	d.recordOpenBaba(slot.babaID, slot.skill, slot.getHomeDir(), slot.getTitle())

	if connected.Effect != nil {
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:     nowISO(),
			BabaID: slot.babaID,
			Skill:  slot.skill,
			Actor:  contracts.AuditActorPerson,
			Kind:   contracts.AuditKindBaba,
			From:   connected.Effect.From,
			To:     connected.Effect.To,
			Reason: string(connected.Effect.Reason),
		})
		d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
	}

	assignFrame := contracts.RpcDaemonToClient{
		Type:        "lease_assigned",
		Role:        connected.AssignedRole,
		ClientID:    client.clientID,
		Gen:         connected.Snapshot.Gen,
		HasSnapshot: connected.AssignedRole == contracts.LeaseRoleLeader && stateOf(latestSnapshot) != nil,
	}
	if assignFrame.HasSnapshot {
		assignFrame.Snapshot = latestSnapshot.State
	}
	client.send(assignFrame)

	if connected.AssignedRole == contracts.LeaseRoleFollower {
		leader := d.getLeaderClient(slot)
		if leader != nil {
			if view, err := callClient[contracts.ViewSnapshot](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
				return contracts.RpcDaemonToClient{Type: "vm_view", ID: id, Route: "/"}
			}); err == nil {
				normalizeViewSnapshot(&view)
				slot.setTitle(view.Title)
				client.send(contracts.RpcDaemonToClient{
					Type: "view_push",
					Gen:  connected.Snapshot.Gen,
					View: &view,
				})
			}
		}
	}
}

func (d *Daemon) handleWsDisconnect(client *connectedClient, data wsSocketData) {
	client.failAllPending(fmt.Errorf("Client %s disconnected", client.clientID))

	if d.isStopped() {
		return
	}

	slot := d.getSlot(data.BabaID)
	if slot == nil {
		return
	}

	slot.mu.Lock()
	delete(slot.clients, client.clientID)
	slot.mu.Unlock()

	ctx := context.Background()
	if err := slot.acquire(ctx); err != nil {
		return
	}
	defer slot.release()

	if d.isStopped() {
		return
	}

	slot.mu.Lock()
	reloading := slot.reloading
	remainingClients := len(slot.clients)
	slot.mu.Unlock()

	if client.role == contracts.ClientRoleBrowser && !reloading && remainingClients == 0 {
		// Give Studio a brief reload grace window before marking the baba closed so F5 reloads keep open tabs alive.
		const browserReloadGrace = 1500 * time.Millisecond
		slot.mu.Lock()
		if slot.disconnectTimer != nil {
			slot.disconnectTimer.Stop()
		}
		var timerRef *time.Timer
		timerRef = time.AfterFunc(browserReloadGrace, func() {
			bgCtx := context.Background()
			if d.isStopped() {
				return
			}
			if err := slot.acquire(bgCtx); err != nil {
				return
			}
			defer slot.release()
			if d.isStopped() {
				return
			}
			slot.mu.Lock()
			if slot.disconnectTimer != timerRef || len(slot.clients) > 0 {
				slot.mu.Unlock()
				return
			}
			slot.disconnectTimer = nil
			slot.reloading = false
			slot.mu.Unlock()

			d.finalizeWsDisconnect(bgCtx, slot, client, contracts.BabaTransitionTabClose, true)
		})
		slot.disconnectTimer = timerRef
		slot.mu.Unlock()
		return
	}

	reason := contracts.BabaTransitionTabClose
	if reloading {
		reason = contracts.BabaTransitionReload
	}
	d.finalizeWsDisconnect(ctx, slot, client, reason, !reloading)
}

func (d *Daemon) finalizeWsDisconnect(
	ctx context.Context,
	slot *babaRuntimeSlot,
	client *connectedClient,
	reason contracts.BabaTransitionReason,
	emitNotice bool,
) {
	disconnected := d.babas.DisconnectClient(slot.babaID, client.clientID, reason, emitNotice)

	if disconnected.Effect != nil {
		actor := contracts.AuditActorSystem
		if client.role == contracts.ClientRoleBrowser {
			actor = contracts.AuditActorPerson
		}
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:     nowISO(),
			BabaID: slot.babaID,
			Skill:  slot.skill,
			Actor:  actor,
			Kind:   contracts.AuditKindBaba,
			From:   disconnected.Effect.From,
			To:     disconnected.Effect.To,
			Reason: string(disconnected.Effect.Reason),
		})
		d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})

		if disconnected.Effect.PromoteClientID != "" && disconnected.Snapshot != nil {
			slot.mu.Lock()
			promoted := slot.clients[disconnected.Effect.PromoteClientID]
			slot.mu.Unlock()
			if promoted != nil {
				saved, _ := d.saves.Load(ctx, slot.babaID)
				promoted.send(contracts.RpcDaemonToClient{
					Type:        "lease_promoted",
					Gen:         disconnected.Snapshot.Gen,
					Snapshot:    stateOf(saved),
					HasSnapshot: stateOf(saved) != nil,
				})
			}
		}
	}

	slot.mu.Lock()
	remaining := len(slot.clients)
	slot.mu.Unlock()
	if remaining == 0 && d.capabilities != nil {
		_ = d.capabilities.CloseWatches(ctx, slot.babaID)
	}
	if reason == contracts.BabaTransitionReload && !d.awake(slot.babaID) {
		d.expectPage(slot) // the page is on its way back
	}
	d.settle(ctx, slot)
}

func (d *Daemon) handleSyscall(client *connectedClient, data wsSocketData, msg inboundClientFrame) {
	ctx := client.ctx
	slot := d.getSlot(data.BabaID)
	var program *contracts.DiscoveredSkill
	if slot != nil {
		program = slot.getProgram()
	}
	if program == nil {
		client.send(contracts.RpcDaemonToClient{
			Type: "syscall_result",
			ID:   msg.ID,
			OK:   false,
			Error: &contracts.HostErrorShape{
				Code:    contracts.E_NOT_FOUND,
				Message: fmt.Sprintf(`baba "%s" has no code here`, data.BabaID),
			},
		})
		return
	}

	var params any
	if len(msg.Params) > 0 && string(msg.Params) != "null" {
		_ = json.Unmarshal(msg.Params, &params)
	}

	var cause contracts.CallCause
	if msg.Cause != nil {
		cause = *msg.Cause
	}

	result, execErr := d.capabilities.Execute(ctx, msg.Method, params, contracts.HostSyscallContext{
		BabaID:   data.BabaID,
		Skill:    *program,
		HomeRoot: slot.getHomeDir(),
		Cause:    cause,
		EmitWatchEvent: func(ev contracts.FsWatchEvent) {
			evCopy := ev
			client.send(contracts.RpcDaemonToClient{
				Type:  "fs_watch_event",
				Event: &evCopy,
			})
			if msg.Method == contracts.CapBlueprintWatch {
				go d.showBlueprintChange(client, data.BabaID)
			}
		},
	})
	if execErr != nil {
		shape, ok := capabilities.ExtractErrorShape(execErr)
		if !ok {
			shape = contracts.HostErrorShape{
				Code:    contracts.E_INTERNAL,
				Message: execErr.Error(),
			}
		}
		client.send(contracts.RpcDaemonToClient{
			Type:  "syscall_result",
			ID:    msg.ID,
			OK:    false,
			Error: &shape,
		})
		return
	}

	client.send(contracts.RpcDaemonToClient{
		Type:   "syscall_result",
		ID:     msg.ID,
		OK:     true,
		Result: result,
	})
}

// runPersonOp runs one person_act or person_view. It returns early when the operation waits on a held host call,
// so the page's other requests keep flowing.
func (d *Daemon) runPersonOp(
	client *connectedClient,
	data wsSocketData,
	msg inboundClientFrame,
	action func(*babaOp, *connectedClient, inboundClientFrame),
) {
	slot := d.getOrCreateSlot(data.BabaID, data.Skill, data.HomeDir)
	_, _, _ = untilHeld(client.ctx, func(ctx context.Context, onHold func(contracts.HeldCall)) (struct{}, error) {
		op, err := slot.beginOp(ctx, contracts.AuditActorPerson, onHold)
		if err != nil {
			return struct{}{}, err
		}
		defer op.end()
		action(op, client, msg)
		return struct{}{}, nil
	}, func(struct{}, error) {})
}

func (d *Daemon) handlePersonAct(op *babaOp, client *connectedClient, msg inboundClientFrame) {
	ctx := context.Background()
	slot := op.slot

	start := time.Now()
	leader := d.getLeaderClient(slot)
	if leader == nil {
		client.send(contracts.RpcDaemonToClient{
			Type: "error",
			Error: &contracts.HostErrorShape{
				Code:    contracts.E_LEASE_LOST,
				Message: "no active leader for baba",
			},
		})
		return
	}

	if err := leader.waitReady(ctx); err != nil {
		client.send(contracts.RpcDaemonToClient{
			Type: "error",
			Error: &contracts.HostErrorShape{
				Code:    contracts.E_RUNTIME_FAILED,
				Message: err.Error(),
			},
		})
		return
	}

	var payload any
	if len(msg.Payload) > 0 && string(msg.Payload) != "null" {
		_ = json.Unmarshal(msg.Payload, &payload)
	}

	genBefore := 0
	if snap, ok := d.babas.Get(slot.babaID); ok {
		genBefore = snap.Gen
	}

	result, err := callClientFor[contracts.ActResult](ctx, d, op, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{
			Type:    "vm_act",
			ID:      id,
			Action:  msg.Action,
			Payload: payload,
			Route:   msg.Route,
		}
	})
	if err != nil {
		d.logf("person_act error on %s (%s): %v", slot.babaID, msg.Action, err)
		client.send(contracts.RpcDaemonToClient{
			Type: "error",
			Error: &contracts.HostErrorShape{
				Code:    contracts.E_RUNTIME_FAILED,
				Message: err.Error(),
			},
		})
		return
	}

	if op.held() { // the baba may have moved on while the person decided
		if snap, ok := d.babas.Get(slot.babaID); ok {
			genBefore = snap.Gen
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
		resCopy := result
		client.send(contracts.RpcDaemonToClient{
			Type:      "person_act_result",
			ID:        msg.ID,
			Gen:       genBefore,
			ActResult: &resCopy,
		})
		return
	}

	genAfter := genBefore
	if !result.Quiet {
		if nextGen, advErr := d.babas.AdvanceGen(slot.babaID); advErr == nil {
			genAfter = nextGen
			slot.setChange(&contracts.BabaChange{By: contracts.AuditActorPerson, Action: msg.Action, Summary: result.Summary, At: nowISO()})
		}
		_ = d.persistCheckpoint(ctx, slot, leader, genAfter)
		d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
	}

	route := result.Route
	if route == "" {
		route = msg.Route
	}
	if route == "" {
		route = "/"
	}
	d.babas.SetRoute(slot.babaID, route)

	view, viewErr := callClientFor[contracts.ViewSnapshot](ctx, d, op, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{
			Type:  "vm_view",
			ID:    id,
			Route: route,
		}
	})
	if viewErr != nil {
		return
	}
	normalizeViewSnapshot(&view)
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

	resCopy := result
	viewCopy := view
	client.send(contracts.RpcDaemonToClient{
		Type:      "person_act_result",
		ID:        msg.ID,
		Gen:       genAfter,
		ActResult: &resCopy,
		View:      &viewCopy,
	})

	d.pushViewToFollowers(slot, genAfter, view, client.clientID)
}

func (d *Daemon) handlePersonView(op *babaOp, client *connectedClient, msg inboundClientFrame) {
	ctx := context.Background()
	slot := op.slot

	leader := d.getLeaderClient(slot)
	if leader == nil {
		return
	}
	if err := leader.waitReady(ctx); err != nil {
		return
	}

	gen := 0
	if snap, ok := d.babas.Get(slot.babaID); ok {
		gen = snap.Gen
	}
	route := msg.Route
	if route == "" {
		route = "/"
	}
	d.babas.SetRoute(slot.babaID, route)

	view, err := callClientFor[contracts.ViewSnapshot](ctx, d, op, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{
			Type:  "vm_view",
			ID:    id,
			Route: route,
		}
	})
	if err != nil {
		d.logf("person_view error on %s: %v", slot.babaID, err)
		return
	}
	normalizeViewSnapshot(&view)
	slot.setTitle(view.Title)

	client.send(contracts.RpcDaemonToClient{
		Type: "person_view_result",
		ID:   msg.ID,
		Gen:  gen,
		View: &view,
	})
}

// handleStateFlush saves what a leaving page holds, so that a page reload also keeps quiet changes.
func (d *Daemon) handleStateFlush(client *connectedClient, data wsSocketData, rawState json.RawMessage) {
	slot := d.getSlot(data.BabaID)
	if slot == nil || slot.isReloading() || d.getLeaderClient(slot) != client {
		return
	}
	var state any
	if err := json.Unmarshal(rawState, &state); err != nil || state == nil {
		return
	}
	snap, _ := d.babas.Get(data.BabaID)
	_ = d.save(context.Background(), slot, slot.envelope(snap.Gen, state))
}

func (d *Daemon) serveSettingsWS(conn *websocket.Conn, clientID string, record launchTokenRecord) {
	ctx, cancel := context.WithCancel(context.Background())
	client := &settingsSocketClient{
		clientID: clientID,
		skill:    record.Skill,
		homeDir:  record.HomeDir,
		conn:     conn,
		ctx:      ctx,
		cancel:   cancel,
	}

	d.settingsClientsMu.Lock()
	d.settingsClients[clientID] = client
	d.settingsClientsMu.Unlock()

	defer func() {
		d.settingsClientsMu.Lock()
		delete(d.settingsClients, clientID)
		d.settingsClientsMu.Unlock()
		client.close(websocket.StatusNormalClosure, "closed")
	}()

	for {
		_, raw, readErr := conn.Read(client.ctx)
		if readErr != nil {
			break
		}
		var msg inboundClientFrame
		if err := json.Unmarshal(raw, &msg); err != nil {
			continue
		}
		switch msg.Type {
		case "skill_settings_get":
			d.handleSkillSettingsGet(client.send, record.Skill, record.HomeDir, msg.ID)
		case "skill_settings_patch":
			d.handleSkillSettingsPatch(client.send, record.Skill, record.HomeDir, msg)
		}
	}
}

func (d *Daemon) handleSkillSettingsGet(sendFn func(contracts.RpcDaemonToClient), skill, homeDir, id string) {
	snap, err := d.GetLayeredSkillSettings(context.Background(), skill, homeDir)
	if err != nil {
		sendFn(contracts.RpcDaemonToClient{
			Type:  "skill_settings_result",
			ID:    id,
			OK:    false,
			Error: &contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()},
		})
		return
	}
	snapCopy := snap
	sendFn(contracts.RpcDaemonToClient{
		Type:          "skill_settings_result",
		ID:            id,
		OK:            true,
		SkillSettings: &snapCopy,
	})
}

func (d *Daemon) handleSkillSettingsPatch(sendFn func(contracts.RpcDaemonToClient), skill, homeDir string, msg inboundClientFrame) {
	snap, err := d.UpdateSkillSettings(context.Background(), skill, contracts.ApiSkillSettingsPatchRequest{
		Layer:   msg.Layer,
		HomeDir: homeDir,
		Values:  msg.Values,
		Reset:   msg.Reset,
		Keys:    msg.Keys,
	})
	if err != nil {
		sendFn(contracts.RpcDaemonToClient{
			Type:  "skill_settings_result",
			ID:    msg.ID,
			OK:    false,
			Error: &contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()},
		})
		return
	}
	snapCopy := snap
	sendFn(contracts.RpcDaemonToClient{
		Type:          "skill_settings_result",
		ID:            msg.ID,
		OK:            true,
		SkillSettings: &snapCopy,
	})
}

func normalizeViewSnapshot(v *contracts.ViewSnapshot) {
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
