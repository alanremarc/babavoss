// Following the firmware: a baba runs its own copy of a file, and takes a new version only after a trial on its state.
package voss

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"sync/atomic"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// trialTimeout bounds how long new code may take to start, boot on the state, and show it.
const trialTimeout = 10 * time.Second

// findSkill finds the firmware a home knows by a name, or nil, and watches its files from then on.
func (v *Voss) findSkill(ctx context.Context, homeDir, name string) (*contracts.DiscoveredSkill, error) {
	skill, err := v.skills.Find(ctx, homeDir, name)
	if err != nil || skill == nil {
		return nil, err
	}
	v.watch(name, skill)
	return skill, nil
}

// watch has the babas of a name hear when the files around a firmware change.
func (v *Voss) watch(name string, skill *contracts.DiscoveredSkill) {
	v.runMu.RLock()
	watcher := v.watcher
	v.runMu.RUnlock()
	if watcher != nil {
		// Several files can go by one name, so the file is part of the key.
		_ = watcher.WatchSkill(name+"\x00"+skill.File, skill.Dir, filepath.Dir(skill.File))
	}
}

// firmwareFor finds the firmware a baba follows: the file its code came from, or known firmware of the same name when
// nothing is there any more. It returns nil when there is neither.
func (v *Voss) firmwareFor(ctx context.Context, baba *liveBaba) (*contracts.DiscoveredSkill, error) {
	return v.firmwareAt(ctx, baba, baba.skill)
}

// firmwareAt is firmwareFor under a name that the baba may only be about to get.
func (v *Voss) firmwareAt(ctx context.Context, baba *liveBaba, name string) (*contracts.DiscoveredSkill, error) {
	home := baba.facts().homeDir
	if code, _ := v.saves.Code(home, baba.id); code != nil && code.Path != "" {
		skill, err := v.skills.Read(ctx, home, code.Path)
		if err != nil {
			return nil, err
		}
		// A file that says it is something else now is no version of this firmware.
		if skill != nil && (skill.Broken != "" || skill.Name == name) {
			v.watch(name, skill)
			return skill, nil
		}
	}
	return v.findSkill(ctx, home, name)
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

// promptwareChanged hears that what agents read of a skill changed.
func (v *Voss) promptwareChanged(key string) {
	if v.isStopped() {
		return
	}
	skill, _, _ := strings.Cut(key, "\x00")
	v.tell(contracts.StudioEventSkillsChanged, map[string]any{"skill": skill})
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
	known := baba.facts()
	code, dir := v.saves.Code(known.homeDir, baba.id)
	if code == nil {
		return nil
	}
	return &contracts.DiscoveredSkill{
		Name:    baba.skill,
		File:    filepath.Join(dir, contracts.FirmwareFile),
		Folder:  dir,
		Dir:     dir,
		Source:  known.source,
		Form:    code.Form,
		About:   code.About,
		Version: code.Version,
		Files:   code.Files,
		Avatar:  code.Avatar,
	}
}

// cannotUse says that a firmware file is broken.
func cannotUse(skill *contracts.DiscoveredSkill) error {
	return refuse(http.StatusUnprocessableEntity, contracts.E_PROGRAM_FAILED, "The firmware %s cannot be used: %s", skill.File, skill.Broken)
}

// followFirmware brings a baba's own code up to its firmware, and notes the program to run. A new version is first tried
// on the baba's state. When it fails, the baba keeps its old code and the reason is returned. A version that failed before
// is tried again only when asked. Caller has the turn.
func (v *Voss) followFirmware(ctx context.Context, baba *liveBaba, found func() (*contracts.Found, error), asked bool) (failed string, err error) {
	home := baba.facts().homeDir
	skill, err := v.firmwareFor(ctx, baba)
	if skill != nil {
		baba.learn(func(known *facts) { known.source = skill.Source })
	}
	defer func() {
		if program := v.ownProgram(baba); program != nil {
			baba.learn(func(known *facts) { known.program = program })
		}
	}()

	code, _ := v.saves.Code(home, baba.id)
	switch {
	case skill == nil && code != nil:
		return "", nil // its firmware is gone, and the baba does not need it
	case err != nil:
		return "", err
	case skill == nil:
		return "", fmt.Errorf(`Skill "%s" for baba "%s" not found`, baba.skill, baba.id)
	case code == nil && skill.Broken != "":
		return "", cannotUse(skill)
	case code != nil && code.Version == skill.Version && code.Files == skill.Files && code.Path == skill.File:
		return "", v.saves.SetFailedUpdate(home, baba.id, nil)
	}

	if code != nil && code.Version != skill.Version {
		if refused := v.saves.FailedUpdate(home, baba.id); refused != nil && refused.Version == skill.Version && !asked {
			return refused.Reason, nil
		}
		held, err := found()
		if err != nil {
			return "", err
		}
		if problem := v.tryCode(ctx, baba, skill, held); problem != "" {
			if err := ctx.Err(); err != nil {
				return "", err // nobody waited for the answer, so it says nothing about the code
			}
			reason := fmt.Sprintf("The new code %s.", problem)
			v.logf("%s (%s): %s", baba.id, baba.skill, reason)
			return reason, v.saves.SetFailedUpdate(home, baba.id, &contracts.FailedUpdate{Version: skill.Version, Reason: reason})
		}
	}
	return "", v.takeCode(baba, skill)
}

// takeCode makes a firmware the baba's own code.
func (v *Voss) takeCode(baba *liveBaba, skill *contracts.DiscoveredSkill) error {
	home := baba.facts().homeDir
	if _, err := v.saves.StageCode(home, baba.id, *skill); err != nil {
		return err
	}
	if err := v.saves.AdoptCode(home, baba.id); err != nil {
		return err
	}
	return v.saves.SetFailedUpdate(home, baba.id, nil)
}

// codeOf reads the program of a firmware.
func (v *Voss) codeOf(program *contracts.DiscoveredSkill) (string, error) {
	if program.Code != "" {
		return program.Code, nil
	}
	code, err := v.files.ReadInside(filepath.Dir(program.File), filepath.Base(program.File))
	if err != nil {
		return "", fmt.Errorf("read %s: %w", program.File, err)
	}
	return string(code), nil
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
func (v *Voss) startTrial(ctx context.Context, kind, babaID string, program *contracts.DiscoveredSkill) (*trial, error) {
	code, err := v.codeOf(program)
	if err != nil {
		return nil, err
	}
	t := &trial{}
	t.vm, err = v.vms.Launch(ctx, contracts.VMSpec{
		ID:     kind + "-" + randomHex(4),
		BabaID: babaID,
		Skill:  *program,
		Code:   code,
		Calls:  t,

		Seed:      newSeed(),
		StartedAt: time.Now(),
	})
	if err != nil {
		return nil, err
	}
	return t, nil
}

// explain names the limit of a trial that ran into it.
func explain(err error) error {
	if errors.Is(err, context.DeadlineExceeded) {
		return fmt.Errorf("it took longer than %s", trialTimeout)
	}
	return err
}

// describe runs a program that belongs to no baba, and returns what it says of itself.
func (v *Voss) describe(ctx context.Context, name, code string) (contracts.Description, error) {
	ctx, cancel := context.WithTimeout(ctx, trialTimeout)
	defer cancel()
	t, err := v.startTrial(ctx, "describe", "", &contracts.DiscoveredSkill{Name: name, Code: code})
	if err != nil {
		return contracts.Description{}, explain(err)
	}
	defer endVM(t.vm)
	return t.vm.Describe(), nil
}

// tryCode runs new code in a VM of its own, boots it on what the baba holds, and looks at its first view. It returns what
// went wrong, to follow "The new code", or "".
func (v *Voss) tryCode(ctx context.Context, baba *liveBaba, program *contracts.DiscoveredSkill, found *contracts.Found) string {
	failed := func(what string, err error) string {
		return what + ": " + strings.TrimRight(explain(err).Error(), ". \n")
	}
	if program.Broken != "" {
		return failed("did not start", errors.New(program.Broken))
	}
	ctx, cancel := context.WithTimeout(ctx, trialTimeout)
	defer cancel()

	t, err := v.startTrial(ctx, "trial", baba.id, program)
	if err != nil {
		return failed("did not start", err)
	}
	defer endVM(t.vm)

	if err := v.askBoot(ctx, t.vm, found); err != nil {
		if found == nil {
			return failed("did not make a first state", err)
		}
		return failed("did not accept the baba's state", err)
	}
	_, _, err = v.askView(ctx, nil, t.vm, "/")
	if err != nil && !t.madeCall.Load() { // a view that needs a host call cannot be judged without it
		return failed("could not show the baba", err)
	}
	return ""
}

// reloadBaba starts a baba again on its firmware's newest version, keeping its state and gen. One that failed before gets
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
			_ = v.saveHot(ctx, baba, vm)
			saved = true
		}
	}

	before, failed := baba.facts().program, ""
	// A sleeping baba without code has nothing to reload, and takes the newest code when it wakes.
	if awake || v.ownProgram(baba) != nil {
		var err error
		failed, err = v.followFirmware(ctx, baba, func() (*contracts.Found, error) {
			saveOnce()
			saved, err := v.saves.Load(ctx, baba.id)
			return foundIn(saved), err
		}, asked)
		if err != nil {
			return contracts.ApiReloadBabaResponse{}, err
		}
	}
	now := baba.facts().program
	if !asked && before != nil && now != nil && before.Version == now.Version {
		if before.Files != now.Files {
			v.reloadScreens(baba)
		}
		v.tellBabaChanged(baba.id)
		return contracts.ApiReloadBabaResponse{}, nil
	}

	saveOnce()
	if err := v.restartVM(ctx, baba); err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	v.settle(ctx, baba.id)

	v.noteReloaded(ctx, baba, info.Status)
	return contracts.ApiReloadBabaResponse{
		OK:           true,
		BabaID:       baba.id,
		Skill:        baba.skill,
		Gen:          v.gen(baba.id),
		Version:      baba.facts().version(),
		UpdateFailed: failed,
	}, nil
}

// noteReloaded records and tells that a baba was started again on the code it has now.
func (v *Voss) noteReloaded(ctx context.Context, baba *liveBaba, status contracts.BabaStatus) {
	v.babas.NoteReload(baba.id)
	v.recordStatus(ctx, baba, status, status, contracts.BabaTransitionReload, contracts.AuditActorSystem)
	v.tell(contracts.StudioEventBabaReloaded, map[string]any{
		"babaId":  baba.id,
		"skill":   baba.skill,
		"gen":     v.gen(baba.id),
		"version": baba.facts().version(),
	})
}
