// Following the blueprint: a baba runs its own copy of the code, and takes new code only after a trial on its state.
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

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// trialTimeout bounds how long new code may take to start, boot on the state, and show it.
const trialTimeout = 10 * time.Second

var errNotBuilt = errors.New("has not built dist/blueprint.js yet")

// findSkill finds a skill a home can use, or nil, and watches its files from then on.
func (v *Voss) findSkill(ctx context.Context, homeDir, name string) (*contracts.DiscoveredSkill, error) {
	skill, err := v.skills.Find(ctx, homeDir, name)
	if err != nil || skill == nil {
		return nil, err
	}
	v.runMu.RLock()
	watcher := v.watcher
	v.runMu.RUnlock()
	if watcher != nil {
		// Two homes can hold a skill of the same name, so the folder is part of the key.
		_ = watcher.WatchSkill(skill.Name+"\x00"+skill.Dir, skill.Dir, skill.DistDir)
	}
	return skill, nil
}

// codeChanged hears that a skill's dist/ changed.
func (v *Voss) codeChanged(key string) {
	if v.isStopped() {
		return
	}
	skill, _, _ := strings.Cut(key, "\x00")
	v.reloadSettingsPages(skill)
	v.updateAwakeBabas(skill)
	v.tell(contracts.StudioEventSkillsChanged, map[string]any{"skill": skill})
}

// promptwareChanged hears that what agents read of a skill changed. blueprint.json lies beside it, and says what the code
// may reach.
func (v *Voss) promptwareChanged(key string) {
	if v.isStopped() {
		return
	}
	skill, _, _ := strings.Cut(key, "\x00")
	v.tell(contracts.StudioEventSkillsChanged, map[string]any{"skill": skill})
	v.updateAwakeBabas(skill)
}

// updateAwakeBabas lets every awake baba of a skill take its new code. A sleeping one takes it when it wakes.
func (v *Voss) updateAwakeBabas(skill string) {
	v.skills.Refresh()
	for _, info := range v.babas.FindBySkill(skill, false) {
		baba := v.liveBaba(info.BabaID)
		if baba == nil {
			continue
		}
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		if _, err := v.reload(ctx, baba, false); err != nil {
			v.logf("live reload %s (%s) failed: %v", baba.id, skill, err)
		}
		cancel()
	}
}

// ownProgram describes the code in a baba's folder, or returns nil when it has none yet.
func (v *Voss) ownProgram(baba *liveBaba) *contracts.DiscoveredSkill {
	code, dir := v.saves.Code(baba.facts().homeDir, baba.id)
	if code == nil {
		return nil
	}
	program := programIn(baba, dir, code.BundleSha256, code.Manifest)
	program.Avatar = code.Avatar
	return program
}

func programIn(baba *liveBaba, dir, sha string, manifest contracts.BlueprintManifest) *contracts.DiscoveredSkill {
	return &contracts.DiscoveredSkill{
		Name:         baba.skill,
		Dir:          dir,
		DistDir:      dir,
		EntryPath:    filepath.Join(dir, contracts.BlueprintBundleName),
		Manifest:     manifest,
		Source:       baba.facts().source,
		BundleSha256: sha,
	}
}

// followBlueprint brings a baba's own code up to its blueprint's, and notes the program to run. New code is first tried
// on the baba's state. When it fails, the baba keeps its old code and the reason is returned. Code that failed before is
// tried again only when asked. Caller has the turn.
func (v *Voss) followBlueprint(ctx context.Context, baba *liveBaba, found func() (*contracts.Found, error), asked bool) (failed string, err error) {
	home := baba.facts().homeDir
	skill, err := v.findSkill(ctx, home, baba.skill)
	if skill != nil {
		baba.learn(func(known *facts) { known.source = skill.Source })
	}
	current := v.ownProgram(baba)
	defer func() {
		if program := v.ownProgram(baba); program != nil {
			baba.learn(func(known *facts) { known.program = program })
		}
	}()

	if skill == nil || !skill.Built() {
		switch {
		case current != nil:
			return "", nil // its blueprint is gone or not built now, and the baba does not need it
		case err != nil:
			return "", err
		case skill == nil:
			return "", fmt.Errorf(`Skill "%s" for baba "%s" not found`, baba.skill, baba.id)
		default:
			return "", fmt.Errorf("skill %q %w; build dist/ with your skill toolchain first", baba.skill, errNotBuilt)
		}
	}

	sameCode := current != nil && current.BundleSha256 == skill.BundleSha256
	if sameCode && current.Avatar == skill.Avatar && reflect.DeepEqual(current.Manifest, skill.Manifest) {
		return "", v.saves.SetFailedUpdate(home, baba.id, nil)
	}
	if refused := v.saves.FailedUpdate(home, baba.id); refused != nil && refused.BundleSha256 == skill.BundleSha256 && !asked {
		return refused.Reason, nil
	}

	staged, err := v.saves.StageCode(home, baba.id, *skill)
	if err != nil {
		return "", err
	}
	if current != nil && !sameCode {
		held, err := found()
		if err != nil {
			_ = v.saves.DropStagedCode(home, baba.id)
			return "", err
		}
		if problem := v.tryCode(ctx, baba, programIn(baba, staged, skill.BundleSha256, skill.Manifest), held); problem != "" {
			_ = v.saves.DropStagedCode(home, baba.id)
			if err := ctx.Err(); err != nil {
				return "", err // nobody waited for the answer, so it says nothing about the code
			}
			reason := fmt.Sprintf("The new code %s.", strings.TrimRight(problem, ". \n"))
			v.logf("%s (%s): %s", baba.id, baba.skill, reason)
			return reason, v.saves.SetFailedUpdate(home, baba.id, &contracts.FailedUpdate{BundleSha256: skill.BundleSha256, Reason: reason})
		}
	}
	if err := v.saves.AdoptCode(home, baba.id); err != nil {
		return "", err
	}
	return "", v.saves.SetFailedUpdate(home, baba.id, nil)
}

// trial is one run of a program beside the baba it is meant for. Its host calls do not run, so nothing outside its VM changes.
type trial struct {
	vm       contracts.VM
	madeCall atomic.Bool
}

// Call refuses every host call of the program on trial.
func (t *trial) Call(context.Context, contracts.VM, contracts.HostCallName, json.RawMessage, *contracts.CallCause) (any, error) {
	t.madeCall.Store(true)
	return nil, callRefused(contracts.E_INTERNAL, "this is a trial run, so host calls do not run")
}

// startTrial runs a program in a VM of its own. The caller ends it with endVM.
func (v *Voss) startTrial(ctx context.Context, babaID string, program *contracts.DiscoveredSkill) (*trial, error) {
	code, err := v.vms.ReadProgram(program.DistDir)
	if err != nil {
		return nil, err
	}
	t := &trial{}
	t.vm, err = v.vms.Launch(ctx, contracts.VMSpec{
		ID:     "trial-" + randomHex(4),
		BabaID: babaID,
		Skill:  *program,
		Code:   code,
		Calls:  t,
	})
	if err != nil {
		return nil, err
	}
	return t, nil
}

// tryCode runs new code in a VM of its own, boots it on what the baba holds, and looks at its first view. It returns what
// went wrong, or "".
func (v *Voss) tryCode(ctx context.Context, baba *liveBaba, program *contracts.DiscoveredSkill, found *contracts.Found) string {
	ctx, cancel := context.WithTimeout(ctx, trialTimeout)
	defer cancel()
	explain := func(what string, err error) string {
		if errors.Is(err, context.DeadlineExceeded) {
			err = fmt.Errorf("it took longer than %s", trialTimeout)
		}
		return what + ": " + err.Error()
	}

	t, err := v.startTrial(ctx, baba.id, program)
	if err != nil {
		return explain("did not start", err)
	}
	defer endVM(t.vm)

	if err := v.askBoot(ctx, t.vm, found); err != nil {
		if found == nil {
			return explain("did not make a first state", err)
		}
		return explain("did not accept the baba's state", err)
	}
	_, err = v.askView(ctx, nil, t.vm, "/")
	if err != nil && !t.madeCall.Load() { // a view that needs a host call cannot be judged without it
		return explain("could not show the baba", err)
	}
	return ""
}

// reloadBaba starts a baba again on its blueprint's newest code, keeping its state and gen. Code that failed before gets
// another try.
func (v *Voss) reloadBaba(ctx context.Context, target, homeDir string) (contracts.ApiReloadBabaResponse, error) {
	v.skills.Refresh()
	baba, err := v.findBaba(ctx, target, homeDir)
	if err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	return v.reload(ctx, baba, true)
}

// reload takes new code and restarts the VM on it. A person who asks gets a restart in any case.
func (v *Voss) reload(ctx context.Context, baba *liveBaba, asked bool) (contracts.ApiReloadBabaResponse, error) {
	if _, err := v.takeTurn(ctx, baba); err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	defer baba.release()

	info, _ := v.babas.Get(baba.id)
	awake := info.Status != contracts.BabaAsleep
	if !awake && !asked {
		return contracts.ApiReloadBabaResponse{}, nil
	}
	saved := false
	saveOnce := func() {
		if vm := v.vmOf(baba); vm != nil && !saved {
			_ = v.saveRunning(ctx, baba, vm, info.Gen)
			saved = true
		}
	}

	before, failed := baba.facts().bundleSha(), ""
	// A sleeping baba without code has nothing to reload, and takes the newest code when it wakes.
	if awake || v.ownProgram(baba) != nil {
		var err error
		failed, err = v.followBlueprint(ctx, baba, func() (*contracts.Found, error) {
			saveOnce()
			saved, err := v.saves.Load(ctx, baba.id)
			return foundIn(saved), err
		}, asked)
		if err != nil {
			return contracts.ApiReloadBabaResponse{}, err
		}
	}
	if !asked && baba.facts().bundleSha() == before {
		v.tellBabaChanged(baba.id)
		return contracts.ApiReloadBabaResponse{}, nil
	}

	saveOnce()
	if err := v.restartVM(ctx, baba); err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	v.settle(ctx, baba.id)

	v.babas.NoteReload(baba.id)
	v.recordStatus(ctx, baba, info.Status, info.Status, contracts.BabaTransitionReload, contracts.AuditActorSystem)
	sha := baba.facts().bundleSha()
	v.tell(contracts.StudioEventBabaReloaded, map[string]any{
		"babaId":       baba.id,
		"skill":        baba.skill,
		"gen":          info.Gen,
		"bundleSha256": sha,
	})
	return contracts.ApiReloadBabaResponse{
		OK:           true,
		BabaID:       baba.id,
		Skill:        baba.skill,
		Gen:          info.Gen,
		BundleSha256: sha,
		UpdateFailed: failed,
	}, nil
}
