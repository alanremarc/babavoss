// What code a baba runs: its own copy, and how it follows its blueprint's new code.
package voss

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"reflect"
	"strings"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/alanremarc/babavoss/backend/internal/adapters/vm"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// trialTimeout bounds how long new code may take to start, take the state, and show it.
const trialTimeout = 10 * time.Second

// watchKey tells apart two homes that hold a skill of the same name.
func watchKey(skill contracts.DiscoveredSkill) string {
	return skill.Name + "\x00" + skill.Dir
}

func (d *Voss) watchSkillIfEnabled(skill contracts.DiscoveredSkill) {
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

func (d *Voss) resolveSkill(ctx context.Context, homeDir, skillName string) (*contracts.DiscoveredSkill, error) {
	discovered, err := d.registry.Find(ctx, homeDir, skillName)
	if err != nil || discovered == nil {
		return nil, err
	}
	d.watchSkillIfEnabled(*discovered)
	return discovered, nil
}

func (d *Voss) handleWatchedDistChange(key string) {
	if d.isStopped() {
		return
	}
	skillName, _, _ := strings.Cut(key, "\x00")
	d.reloadSettingsPages(skillName)
	d.updateAwakeBabas(skillName)
	d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": skillName})
}

func (d *Voss) handleWatchedPromptwareChange(key string) {
	if d.isStopped() {
		return
	}
	skillName, _, _ := strings.Cut(key, "\x00")
	d.emitStudioEvent(contracts.StudioEventSkillsChanged, map[string]any{"skill": skillName})
	d.updateAwakeBabas(skillName) // blueprint.json lies beside the promptware, and says what the code may reach
}

// updateAwakeBabas lets every awake baba of a skill take its new code. A sleeping one takes it when it wakes.
func (d *Voss) updateAwakeBabas(skillName string) {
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
func (d *Voss) ownProgram(slot *babaRuntimeSlot) *contracts.DiscoveredSkill {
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
		EntryPath:    filepath.Join(dir, contracts.BlueprintBundleName),
		Manifest:     manifest,
		Source:       slot.getSkillSource(),
		BundleSha256: sha,
	}
}

// followBlueprint brings a baba's own code up to its blueprint's, and leaves the program to run in slot.program. New code
// is first tried on the baba's state. When it fails, the baba keeps its old code and the reason is returned. Code that
// failed before is tried again only when asked. Caller holds the slot.
func (d *Voss) followBlueprint(ctx context.Context, slot *babaRuntimeSlot, state func() (any, error), asked bool) (failed string, err error) {
	home, id := slot.getHomeDir(), slot.babaID
	skill, err := d.resolveSkill(ctx, home, slot.skill)
	if skill != nil {
		slot.setSkillSource(skill.Source)
	}
	current := d.ownProgram(slot)
	defer func() {
		if program := d.ownProgram(slot); program != nil {
			slot.setProgram(program)
		}
	}()

	if skill == nil || !skill.Built() {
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

// codeTrial is one run of a program beside the baba it is meant for. It cannot reach the voss, so nothing outside its VM changes.
type codeTrial struct {
	connected chan *vmConnection
	vm        *vmConnection
	madeCall  atomic.Bool
	stop      func()
}

// startTrial runs a program in a VM of its own, until stop.
func (d *Voss) startTrial(ctx context.Context, slot *babaRuntimeSlot, program *contracts.DiscoveredSkill) (*codeTrial, error) {
	trial := &codeTrial{connected: make(chan *vmConnection, 1)}
	token := d.mintLaunchToken(launchTokenRecord{BabaID: slot.babaID, Skill: slot.skill, HomeDir: slot.getHomeDir(), ForVM: true, trial: trial})
	instance, err := d.launchVM(ctx, slot, program, token)
	if err != nil {
		d.dropLaunchToken(token)
		return nil, err
	}
	trial.stop = func() {
		d.dropLaunchToken(token)
		d.stopInstance(instance)
	}
	select {
	case trial.vm = <-trial.connected:
		err = trial.vm.waitReady(ctx)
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
func (d *Voss) tryCode(ctx context.Context, slot *babaRuntimeSlot, program *contracts.DiscoveredSkill, state any) string {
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
		if _, err := askVM[any](ctx, d, trial.vm, func(id string) contracts.VossToVM {
			return contracts.VossToVM{Type: "load", ID: id, State: state}
		}); err != nil {
			return explain("did not accept the baba's state", err)
		}
	}
	_, err = askVM[contracts.BabaView](ctx, d, trial.vm, func(id string) contracts.VossToVM {
		return contracts.VossToVM{Type: "view", ID: id, Route: "/"}
	})
	if err != nil && !trial.madeCall.Load() { // a view that needs a host call cannot be judged without it
		return explain("could not show the baba", err)
	}
	return ""
}

// serveTrialWS answers the VM of a code trial. It takes no part in the baba and gets nothing from the voss.
func (d *Voss) serveTrialWS(conn *websocket.Conn, trial *codeTrial) {
	vm := newVMConnection("trial-"+randomHex(4), conn)
	defer vm.failAllPending(fmt.Errorf("the program stopped"))
	defer vm.close(websocket.StatusNormalClosure, "trial ended")
	select {
	case trial.connected <- vm:
	default:
		return
	}
	for {
		_, raw, err := conn.Read(vm.ctx)
		if err != nil {
			return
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
			trial.madeCall.Store(true)
			vm.send(contracts.VossToVM{
				Type:  "call_result",
				ID:    msg.ID,
				Error: &contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: "this is a trial run, so host calls do not run"},
			})
		}
	}
}

func (d *Voss) launchVM(ctx context.Context, slot *babaRuntimeSlot, program *contracts.DiscoveredSkill, token string) (contracts.VM, error) {
	entry, err := vm.LoadBundle(program.DistDir)
	if err != nil {
		return nil, err
	}
	return d.vm.Launch(ctx, contracts.VMSpec{
		BabaID:          slot.babaID,
		Skill:           *program,
		RPCURL:          fmt.Sprintf("ws://127.0.0.1:%d/__baba/rpc?token=%s&skill=%s&babaId=%s", d.Port(), token, slot.skill, slot.babaID),
		LaunchToken:     token,
		EntryBundleCode: entry,
	})
}

func (d *Voss) stopInstance(instance contracts.VM) {
	if instance == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = instance.Stop(ctx)
}

// ReloadBaba starts a baba again on its blueprint's newest code, keeping its state and gen. Code that failed before gets another try.
func (d *Voss) ReloadBaba(ctx context.Context, target string, req contracts.ApiHomeRequest) (contracts.ApiReloadBabaResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	d.invalidateSkillRegistryCache()
	slot, err := d.resolveBaba(ctx, target, req.HomeDir)
	if err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	return d.reload(ctx, slot, true)
}

// reload takes new code and restarts the VM on it. A person who asks gets a restart in any case.
func (d *Voss) reload(ctx context.Context, slot *babaRuntimeSlot, asked bool) (contracts.ApiReloadBabaResponse, error) {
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

	info, _ := d.babas.Get(slot.babaID)
	awake := info.Status != contracts.BabaAsleep
	if !awake && !asked {
		return contracts.ApiReloadBabaResponse{}, nil
	}
	saved := false
	saveOnce := func() {
		if vm := d.vmOf(slot); vm != nil && !saved && vm.waitReady(ctx) == nil {
			_ = d.saveState(ctx, slot, vm, info.Gen)
			saved = true
		}
	}

	before := slot.bundleSha()
	failed := ""
	// A sleeping baba without code has nothing to reload, and takes the newest code when it wakes.
	if awake || d.ownProgram(slot) != nil {
		var err error
		failed, err = d.followBlueprint(ctx, slot, func() (any, error) {
			saveOnce()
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

	saveOnce()
	if err := d.restartLocked(ctx, slot, "live reload"); err != nil {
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
		From:   info.Status,
		To:     info.Status,
		Reason: string(contracts.BabaTransitionReload),
	})
	d.emitStudioEvent(contracts.StudioEventBabaReloaded, map[string]any{
		"babaId":       slot.babaID,
		"skill":        slot.skill,
		"gen":          info.Gen,
		"bundleSha256": slot.bundleSha(),
	})
	return contracts.ApiReloadBabaResponse{
		OK:           true,
		BabaID:       slot.babaID,
		Skill:        slot.skill,
		Gen:          info.Gen,
		BundleSha256: slot.bundleSha(),
		UpdateFailed: failed,
	}, nil
}

// restartLocked starts an awake baba again from its saved state, and has its pages load again. A sleeping one
// stays asleep.
func (d *Voss) restartLocked(ctx context.Context, slot *babaRuntimeSlot, reason string) error {
	if !d.awake(slot.babaID) {
		return nil
	}
	d.stopVM(ctx, slot, reason)
	d.babas.DropVM(slot.babaID, "", contracts.BabaTransitionReload)
	if _, err := d.wakeLocked(ctx, slot); err != nil {
		return err
	}
	screens := slot.openScreens()
	if len(screens) > 0 {
		slot.mu.Lock()
		slot.reloading = true
		slot.mu.Unlock()
	}
	for _, tab := range screens {
		tab.send(contracts.VossToScreen{Type: "reload"})
	}
	return nil
}
