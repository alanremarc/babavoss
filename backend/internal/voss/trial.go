// Trials: a program runs beside the voss's babas, to say what it is, to follow its birth rule, or to show that it can run a baba.
package voss

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync/atomic"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// trialTimeout bounds how long a program may take to start, boot on a state, and show it.
const trialTimeout = 10 * time.Second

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
	t := &trial{}
	var err error
	t.vm, err = v.vms.Launch(ctx, contracts.VMSpec{
		ID:     kind + "-" + randomHex(4),
		BabaID: babaID,
		Skill:  *program,
		Code:   program.Code,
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

// sentence ends what an error says with one full stop.
func sentence(err error) string {
	return strings.TrimRight(err.Error(), ". \n") + "."
}

// didNotStart and didNotBoot say what a firmware failed at, in one sentence.
func didNotStart(program *contracts.DiscoveredSkill, err error) cannotRun {
	return cannotRun{program.Version, sentence(fmt.Errorf("The firmware at %s did not start: %w", program.File, explain(err)))}
}

func didNotBoot(program *contracts.DiscoveredSkill, found *contracts.Found, err error) cannotRun {
	what := "refused the state"
	if found == nil {
		what = "did not make a first state"
	}
	return cannotRun{program.Version, sentence(fmt.Errorf("The firmware at %s %s: %w", program.File, what, explain(err)))}
}

// tryFirmware boots a firmware on a state in a VM of its own, and looks at its first view. It fails with cannotRun when
// that firmware cannot go on from the state.
func (v *Voss) tryFirmware(ctx context.Context, baba *liveBaba, program *contracts.DiscoveredSkill, found *contracts.Found) error {
	asked := ctx
	ctx, cancel := context.WithTimeout(ctx, trialTimeout)
	defer cancel()

	t, err := v.startTrial(ctx, "trial", baba.id, program)
	if err != nil {
		err = didNotStart(program, err)
	} else {
		defer endVM(t.vm)
		if refused := v.askBoot(ctx, t.vm, found); refused != nil {
			err = didNotBoot(program, found, refused)
		} else if _, _, failed := v.askView(ctx, nil, t.vm, "/"); failed != nil && !t.madeCall.Load() { // a view that needs a host call cannot be judged without it
			err = cannotRun{program.Version, sentence(fmt.Errorf("The firmware at %s could not show the baba: %w", program.File, explain(failed)))}
		}
	}
	if asked.Err() != nil {
		return asked.Err() // nobody waited for the answer, so it says nothing about the firmware
	}
	return err
}
