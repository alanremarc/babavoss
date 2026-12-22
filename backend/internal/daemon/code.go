// What code a baba runs: its own copy, and how it follows its blueprint's new code.
package daemon

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/adapters/headless"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// trialTimeout bounds how long new code may take to start, take the state, and show it.
const trialTimeout = 10 * time.Second

// watchKey tells apart two homes that hold a skill of the same name.
func watchKey(skill contracts.DiscoveredSkill) string {
	return skill.Name + "\x00" + skill.Dir
}

func (d *Daemon) watchSkillIfEnabled(skill contracts.DiscoveredSkill) {
	if !d.watchEnabled {
		return
	}
	d.watcherMu.Lock()
	w := d.watcher
	d.watcherMu.Unlock()
	if w != nil {
		_ = w.WatchSkill(watchKey(skill), skill.Dir, skill.DistDir)
	}
}

func (d *Daemon) resolveSkillForRuntime(ctx context.Context, homeDir, skillName string) (*contracts.DiscoveredSkill, error) {
	discovered, err := d.registry.Find(ctx, homeDir, skillName)
	if err != nil || discovered == nil {
		return nil, err
	}
	d.watchSkillIfEnabled(*discovered)
	return discovered, nil
}

func (d *Daemon) handleWatchedDistChange(key string) {
	if d.isStopped() {
		return
	}
	skillName, _, _ := strings.Cut(key, "\x00")
	d.reloadSettingsClients(skillName)
	d.updateAwakeBabas(skillName)
	d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": skillName})
}

func (d *Daemon) handleWatchedPromptwareChange(key string) {
	if d.isStopped() {
		return
	}
	skillName, _, _ := strings.Cut(key, "\x00")
	d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": skillName})
	d.updateAwakeBabas(skillName) // blueprint.json lies beside the promptware, and says what the code may reach
}

// updateAwakeBabas lets every awake baba of a skill take its new code. A sleeping one takes it when it wakes.
func (d *Daemon) updateAwakeBabas(skillName string) {
	d.invalidateSkillRegistryCache()
	for _, baba := range d.babas.FindBySkill(skillName, false) {
		slot := d.getSlot(baba.BabaID)
		if slot == nil {
			continue
		}
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		if _, err := d.reload(ctx, slot, false); err != nil {
			d.logf("live reload %s (%s) failed: %v", baba.BabaID, skillName, err)
		}
		cancel()
	}
}

// ownProgram describes the code in a baba's folder, or returns nil when it has none yet.
func (d *Daemon) ownProgram(slot *babaRuntimeSlot) *contracts.DiscoveredSkill {
	code, dir := d.saves.Code(slot.getHomeDir(), slot.babaID)
	if code == nil {
		return nil
	}
	program := programIn(slot, dir, code.BundleSha256, code.Manifest)
	program.Avatar = code.Avatar
	return program
}

func programIn(slot *babaRuntimeSlot, dir, sha string, manifest contracts.BlueprintManifest) *contracts.DiscoveredSkill {
	return &contracts.DiscoveredSkill{
		Name:         slot.skill,
		Dir:          dir,
		DistDir:      dir,
		EntryPath:    contracts.BlueprintBundleFile(dir),
		Manifest:     manifest,
		Source:       slot.getSkillSource(),
		Mode:         contracts.SkillBundlePacked,
		BundleSha256: sha,
	}
}

// followBlueprint brings a baba's own code up to its blueprint's, and leaves the program to run in slot.program. New code
// is first tried on the baba's state. When it fails, the baba keeps its old code and the reason is returned. Code that
// failed before is tried again only when asked. Caller holds the slot.
func (d *Daemon) followBlueprint(ctx context.Context, slot *babaRuntimeSlot, state func() (any, error), asked bool) (failed string, err error) {
	home, id := slot.getHomeDir(), slot.babaID
	skill, err := d.resolveSkillForRuntime(ctx, home, slot.skill)
	if skill != nil {
		slot.setSkillSource(skill.Source)
	}
	current := d.ownProgram(slot)
	defer func() {
		if program := d.ownProgram(slot); program != nil {
			slot.setProgram(program)
		}
	}()

	if skill == nil || skill.Mode == contracts.SkillBundleDev {
		switch {
		case current != nil:
			return "", nil // its blueprint is gone or not built now, and the baba does not need it
		case err != nil:
			return "", err
		case skill == nil:
			return "", fmt.Errorf(`Skill "%s" for baba "%s" not found`, slot.skill, id)
		default:
			return "", fmt.Errorf("skill %q %w; build dist/ with your skill toolchain first", slot.skill, errNotBuilt)
		}
	}

	sameCode := current != nil && current.BundleSha256 == skill.BundleSha256
	if sameCode && current.Avatar == skill.Avatar && reflect.DeepEqual(current.Manifest, skill.Manifest) {
		return "", d.saves.SetFailedUpdate(home, id, nil)
	}
	if refused := d.saves.FailedUpdate(home, id); refused != nil && refused.BundleSha256 == skill.BundleSha256 && !asked {
		return refused.Reason, nil
	}

	staged, err := d.saves.StageCode(home, id, *skill)
	if err != nil {
		return "", err
	}
	if current != nil && !sameCode {
		held, err := state()
		if err != nil {
			_ = d.saves.DropStagedCode(home, id)
			return "", err
		}
		if problem := d.tryCode(ctx, slot, programIn(slot, staged, skill.BundleSha256, skill.Manifest), held); problem != "" {
			_ = d.saves.DropStagedCode(home, id)
			if err := ctx.Err(); err != nil {
				return "", err // nobody waited for the answer, so it says nothing about the code
			}
			reason := fmt.Sprintf("The new code %s.", strings.TrimRight(problem, ". \n"))
			d.logf("%s (%s): %s", id, slot.skill, reason)
			return reason, d.saves.SetFailedUpdate(home, id, &contracts.FailedUpdate{BundleSha256: skill.BundleSha256, Reason: reason})
		}
	}
	if err := d.saves.AdoptCode(home, id); err != nil {
		return "", err
	}
	return "", d.saves.SetFailedUpdate(home, id, nil)
}

var errNotBuilt = errors.New("has not built dist/blueprint.js yet")

// codeTrial is one run of a program beside the baba it is meant for. It cannot reach the host, so nothing outside its VM changes.
type codeTrial struct {
	connected  chan *connectedClient
	client     *connectedClient
	calledHost atomic.Bool
	stop       func()
}

// startTrial runs a program in a VM of its own, until stop.
func (d *Daemon) startTrial(ctx context.Context, slot *babaRuntimeSlot, program *contracts.DiscoveredSkill) (*codeTrial, error) {
	trial := &codeTrial{connected: make(chan *connectedClient, 1)}
	token := d.mintLaunchToken(launchTokenRecord{BabaID: slot.babaID, Skill: slot.skill, HomeDir: slot.getHomeDir(), Headless: true, trial: trial})
	instance, err := d.launchHeadless(ctx, slot, program, token)
	if err != nil {
		d.dropLaunchToken(token)
		return nil, err
	}
	trial.stop = func() {
		d.dropLaunchToken(token)
		d.stopInstance(instance)
	}
	select {
	case trial.client = <-trial.connected:
		err = trial.client.waitReady(ctx)
	case <-ctx.Done():
		err = ctx.Err()
	}
	if err != nil {
		trial.stop()
		return nil, err
	}
	return trial, nil
}

// tryCode runs new code in a VM of its own, gives it the baba's state, and looks at its first view. It returns what went
// wrong, or "".
func (d *Daemon) tryCode(ctx context.Context, slot *babaRuntimeSlot, program *contracts.DiscoveredSkill, state any) string {
	ctx, cancel := context.WithTimeout(ctx, trialTimeout)
	defer cancel()
	explain := func(what string, err error) string {
		if errors.Is(err, context.DeadlineExceeded) {
			err = fmt.Errorf("it took longer than %s", trialTimeout)
		}
		return what + ": " + err.Error()
	}

	trial, err := d.startTrial(ctx, slot, program)
	if err != nil {
		return explain("did not start", err)
	}
	defer trial.stop()

	if state != nil {
		if _, err := callClient[any](ctx, d, trial.client, func(id string) contracts.RpcDaemonToClient {
			return contracts.RpcDaemonToClient{Type: "vm_load", ID: id, Snapshot: state}
		}); err != nil {
			return explain("did not accept the baba's state", err)
		}
	}
	_, err = callClient[contracts.ViewSnapshot](ctx, d, trial.client, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{Type: "vm_view", ID: id, Route: "/"}
	})
	if err != nil && !trial.calledHost.Load() { // a view that needs the host cannot be judged without it
		return explain("could not show the baba", err)
	}
	return ""
}

// serveTrialWS answers the VM of a code trial. It takes no part in the baba and gets nothing from the host.
func (d *Daemon) serveTrialWS(conn *websocket.Conn, trial *codeTrial) {
	client := newConnectedClient("tr-"+randomHex(4), contracts.ClientRoleHeadless, conn)
	defer client.failAllPending(fmt.Errorf("the program stopped"))
	defer client.close(websocket.StatusNormalClosure, "trial ended")
	select {
	case trial.connected <- client:
	default:
		return
	}
	for {
		_, raw, err := conn.Read(client.ctx)
		if err != nil {
			return
		}
		var msg inboundClientFrame
		if json.Unmarshal(raw, &msg) != nil {
			continue
		}
		switch msg.Type {
		case "ready":
			client.markReady()
		case "reply":
			client.takeReply(msg)
		case "syscall":
			trial.calledHost.Store(true)
			client.send(contracts.RpcDaemonToClient{
				Type:  "syscall_result",
				ID:    msg.ID,
				Error: &contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: "this is a trial run, so host calls do not run"},
			})
		}
	}
}

func (d *Daemon) launchHeadless(ctx context.Context, slot *babaRuntimeSlot, program *contracts.DiscoveredSkill, token string) (contracts.HeadlessInstance, error) {
	entry, err := headless.LoadHeadlessBundleFromDir(program.DistDir)
	if err != nil {
		return nil, err
	}
	return d.headless.Launch(ctx, contracts.HeadlessLaunchSpec{
		BabaID:          slot.babaID,
		Skill:           *program,
		BabaURL:         d.babaURL(slot.skill, slot.babaID),
		RPCURL:          fmt.Sprintf("ws://127.0.0.1:%d/__baba/rpc?token=%s&skill=%s&babaId=%s", d.Port(), token, slot.skill, slot.babaID),
		LaunchToken:     token,
		EntryBundleCode: entry,
	})
}

func (d *Daemon) stopInstance(instance contracts.HeadlessInstance) {
	if instance == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = instance.Stop(ctx)
}

// ReloadBaba starts a baba again on its blueprint's newest code, keeping its state and gen. Code that failed before gets another try.
func (d *Daemon) ReloadBaba(ctx context.Context, req contracts.ApiReloadBabaRequest) (contracts.ApiReloadBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	d.invalidateSkillRegistryCache()
	slot, err := d.resolveBaba(ctx, req.BabaID, req.HomeDir)
	if err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	return d.reload(ctx, slot, true)
}

// reload takes new code and restarts the runtime on it. A person who asks gets a restart in any case.
func (d *Daemon) reload(ctx context.Context, slot *babaRuntimeSlot, asked bool) (contracts.ApiReloadBabaResponse, error) {
	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	defer slot.release()
	if err := d.checkHere(slot); err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	if _, err := d.hydrate(ctx, slot); err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}

	snap, _ := d.babas.Get(slot.babaID)
	awake := snap.State != contracts.BabaStateClosed
	if !awake && !asked {
		return contracts.ApiReloadBabaResponse{}, nil
	}
	saved := false
	checkpoint := func() {
		if leader := d.getLeaderClient(slot); leader != nil && !saved && leader.waitReady(ctx) == nil {
			_ = d.persistCheckpoint(ctx, slot, leader, snap.Gen)
			saved = true
		}
	}

	before := slot.bundleSha()
	failed := ""
	// A sleeping baba without code has nothing to reload, and takes the newest code when it wakes.
	if awake || d.ownProgram(slot) != nil {
		var err error
		failed, err = d.followBlueprint(ctx, slot, func() (any, error) {
			checkpoint()
			env, err := d.saves.Load(ctx, slot.babaID)
			return stateOf(env), err
		}, asked)
		if err != nil {
			return contracts.ApiReloadBabaResponse{}, err
		}
	}
	if !asked && slot.bundleSha() == before {
		d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
		return contracts.ApiReloadBabaResponse{}, nil
	}

	checkpoint()
	if err := d.restartLocked(ctx, slot, snap.Gen, "live reload"); err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	d.settle(ctx, slot)

	d.babas.NoteReload(slot.babaID)
	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:     nowISO(),
		BabaID: slot.babaID,
		Skill:  slot.skill,
		Actor:  contracts.AuditActorSystem,
		Kind:   contracts.AuditKindBaba,
		From:   snap.State,
		To:     snap.State,
		Reason: string(contracts.BabaTransitionReload),
	})
	d.emitStudioEvent(contracts.StudioEventBabaReloaded, map[string]any{
		"babaId":       slot.babaID,
		"skill":        slot.skill,
		"gen":          snap.Gen,
		"bundleSha256": slot.bundleSha(),
	})
	return contracts.ApiReloadBabaResponse{
		OK:           true,
		BabaID:       slot.babaID,
		Skill:        slot.skill,
		Gen:          snap.Gen,
		BundleSha256: slot.bundleSha(),
		UpdateFailed: failed,
	}, nil
}

// restartLocked starts an awake baba again from its saved state, at gen. A sleeping one stays asleep.
func (d *Daemon) restartLocked(ctx context.Context, slot *babaRuntimeSlot, gen int, reason string) error {
	snap, _ := d.babas.Get(slot.babaID)
	switch snap.State {
	case contracts.BabaStateHeadless:
		d.stopSlotRuntimes(ctx, slot, reason)
		d.babas.CloseBaba(slot.babaID, contracts.BabaTransitionReload)
		_, err := d.ensureLeaderLocked(ctx, slot)
		return err

	case contracts.BabaStateBrowser:
		slot.mu.Lock()
		slot.reloading = true
		clients := make([]*connectedClient, 0, len(slot.clients))
		for _, c := range slot.clients {
			clients = append(clients, c)
		}
		slot.mu.Unlock()
		for _, c := range clients {
			c.send(contracts.RpcDaemonToClient{Type: "reload", BundleSha256: slot.bundleSha(), Gen: gen})
		}
	}
	return nil
}
