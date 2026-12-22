// How a baba gets its name and its avatar: once, at birth, by its blueprint's rule or the default one.
package daemon

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// birthTimeout bounds how long a blueprint's own rule may hold up a birth.
const birthTimeout = 3 * time.Second

// bornLocked gives a baba its name and avatar, unless it has them. Caller holds the slot.
func (d *Daemon) bornLocked(ctx context.Context, slot *babaRuntimeSlot) {
	if slot.getAvatar() != "" {
		return
	}
	d.birthMu.Lock() // two babas born at once must not take the same name
	defer d.birthMu.Unlock()
	birth, problem := d.bear(ctx, slot, slot.babaID)
	if problem != "" {
		d.logf("%s (%s): %s", slot.babaID, slot.skill, problem)
	}
	slot.setBirth(birth)
}

// bear draws a name and an avatar from a seed. A rule that fails or answers with something unusable never stops a birth:
// the default takes its place, and problem says why. Caller holds birthMu.
func (d *Daemon) bear(ctx context.Context, slot *babaRuntimeSlot, seed string) (birth contracts.Birth, problem string) {
	taken := d.namesBeside(ctx, slot)
	own, err := d.askBirthRule(ctx, slot, contracts.BirthInput{Seed: seed, Taken: taken})
	problems := []error{err}
	if own.Name != "" {
		name, err := core.CleanName(own.Name)
		if err == nil && core.NameTaken(name, taken) {
			err = fmt.Errorf("the name %q is taken in this home", name)
		}
		if err == nil {
			birth.Name = name
		}
		problems = append(problems, err)
	}
	if own.Avatar != "" {
		birth.Avatar, err = core.CleanAvatar(own.Avatar)
		problems = append(problems, err)
	}
	if birth.Name == "" {
		birth.Name = core.DefaultName(seed, taken)
	}
	if birth.Avatar == "" {
		birth.Avatar = core.DefaultAvatar(seed)
	}
	if err := errors.Join(problems...); err != nil {
		problem = "the blueprint's birth rule was not used: " + strings.ReplaceAll(err.Error(), "\n", "; ")
	}
	return birth, problem
}

// namesBeside lists the names of the other babas in a baba's home.
func (d *Daemon) namesBeside(ctx context.Context, slot *babaRuntimeSlot) []string {
	taken := []string{}
	res, err := d.ListBabas(ctx, true, false)
	if err != nil {
		return taken
	}
	for _, baba := range babasIn(res.Babas, absCleanPath(slot.getHomeDir())) {
		if baba.BabaID != slot.babaID && baba.Name != "" {
			taken = append(taken, baba.Name)
		}
	}
	return taken
}

// askBirthRule runs the blueprint's birth rule in a VM of its own. It answers nothing when the program has no rule.
func (d *Daemon) askBirthRule(ctx context.Context, slot *babaRuntimeSlot, input contracts.BirthInput) (contracts.Birth, error) {
	program := d.ownProgram(slot)
	if skill, _ := d.resolveSkillForRuntime(ctx, slot.getHomeDir(), slot.skill); skill != nil && skill.Mode != contracts.SkillBundleDev {
		program = skill
	}
	if program == nil {
		return contracts.Birth{}, nil
	}
	if _, known := d.withoutBirthRule.Load(program.BundleSha256); known {
		return contracts.Birth{}, nil
	}
	ctx, cancel := context.WithTimeout(ctx, birthTimeout)
	defer cancel()
	trial, err := d.startTrial(ctx, slot, program)
	if err != nil {
		return contracts.Birth{}, err
	}
	defer trial.stop()
	type answer struct {
		contracts.Birth
		Rule bool `json:"rule"`
	}
	born, err := callClient[answer](ctx, d, trial.client, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{Type: "vm_birth", ID: id, Payload: input}
	})
	if err == nil && !born.Rule {
		d.withoutBirthRule.Store(program.BundleSha256, true)
	}
	return born.Birth, err
}

// bearUnborn gives a name and an avatar to every baba on disk that has none: one saved by an older babavoss, or a copy.
// Nothing else about the baba changes, so it keeps its place in every list.
func (d *Daemon) bearUnborn() {
	if !d.bearing.CompareAndSwap(false, true) {
		return
	}
	defer d.bearing.Store(false)
	ctx := context.Background()
	stored, err := d.saves.List(ctx)
	if err != nil {
		return
	}
	for _, baba := range stored {
		if d.isStopped() {
			return
		}
		if !d.unborn(baba) {
			continue
		}
		if err := d.bearSaved(ctx, baba.BabaID); err != nil {
			d.stillborn.Store(baba.BabaID, true)
			d.logf("%s has no name yet: %v", baba.BabaID, err)
			continue
		}
		d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": baba.BabaID})
	}
}

// unborn says whether bearUnborn has something to do for a baba. One that failed is left until the host starts again.
func (d *Daemon) unborn(baba contracts.StoredBaba) bool {
	if !baba.Save.Changed() || baba.Save.Avatar != "" || d.awake(baba.BabaID) {
		return false
	}
	_, failed := d.stillborn.Load(baba.BabaID)
	return !failed && d.claimElsewhere(baba.HomeDir, baba.BabaID) == nil
}

func (d *Daemon) bearSaved(ctx context.Context, babaID string) error {
	slot, err := d.knownBaba(ctx, babaID)
	if err != nil || slot == nil {
		return err
	}
	if err := slot.acquire(ctx); err != nil {
		return err
	}
	defer slot.release()
	saved, err := d.hydrate(ctx, slot)
	if err != nil {
		return err
	}
	d.bornLocked(ctx, slot)
	if saved == nil || d.awake(babaID) || d.checkHere(slot) != nil {
		return nil // whoever runs it saves it
	}
	saved.Name, saved.Avatar = slot.getName(), slot.getAvatar()
	return d.save(ctx, slot, *saved)
}
