// Birth: a baba gets its name and its avatar once, by its blueprint's rule or the default one.
package voss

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

// giveBirth gives a baba its name and avatar, unless it has them. Caller has the turn.
func (v *Voss) giveBirth(ctx context.Context, baba *liveBaba) {
	if baba.facts().avatar != "" {
		return
	}
	v.birthMu.Lock() // two babas born at once must not take the same name
	defer v.birthMu.Unlock()
	birth, problem := v.drawBirth(ctx, baba, baba.id)
	if problem != "" {
		v.logf("%s (%s): %s", baba.id, baba.skill, problem)
	}
	baba.setBirth(birth)
}

// drawBirth draws a name and an avatar from a seed. A rule that fails or answers with something unusable never stops a birth:
// the default takes its place, and problem says why. Caller holds birthMu.
func (v *Voss) drawBirth(ctx context.Context, baba *liveBaba, seed string) (birth contracts.Birth, problem string) {
	taken := v.namesBeside(ctx, baba.id)
	own, err := v.askBirthRule(ctx, baba, contracts.BirthInput{Seed: seed, Taken: taken})
	problems := []error{err}
	if own.Name != "" {
		name, err := core.CleanName(own.Name)
		if err == nil && core.NameTaken(name, taken) {
			err = fmt.Errorf("the name %q is taken in this voss", name)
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

// namesBeside lists the names of the other babas of this voss.
func (v *Voss) namesBeside(ctx context.Context, babaID string) []string {
	taken := []string{}
	res, err := v.listBabas(ctx, true, false)
	if err != nil {
		return taken
	}
	for _, other := range res.Babas {
		if other.BabaID != babaID && other.Name != "" {
			taken = append(taken, other.Name)
		}
	}
	return taken
}

// askBirthRule runs the blueprint's birth rule in a VM of its own. It answers nothing when the program has no rule.
func (v *Voss) askBirthRule(ctx context.Context, baba *liveBaba, input contracts.BirthInput) (contracts.Birth, error) {
	program := v.ownProgram(baba)
	if skill, _ := v.firmwareFor(ctx, baba); skill != nil && skill.Broken == "" {
		program = skill
	}
	if program == nil {
		return contracts.Birth{}, nil
	}
	if version, _ := v.withoutBirthRule.Load(baba.skill); version == program.Version {
		return contracts.Birth{}, nil
	}
	ctx, cancel := context.WithTimeout(ctx, birthTimeout)
	defer cancel()
	trial, err := v.startTrial(ctx, "trial", baba.id, program)
	if err != nil {
		return contracts.Birth{}, err
	}
	defer endVM(trial.vm)
	birth, rule, err := trial.vm.Birth(ctx, input)
	if err == nil && !rule {
		v.withoutBirthRule.Store(baba.skill, program.Version)
	}
	return birth, err
}
