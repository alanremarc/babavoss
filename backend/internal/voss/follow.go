// Firmware: the file at a baba's path, what happens when it changes, and why it may not run the baba.
package voss

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// findSkill finds the firmware a folder knows by a name, or nil, and watches it from then on.
func (v *Voss) findSkill(ctx context.Context, homeDir, name string) (*contracts.DiscoveredSkill, error) {
	skill, err := v.skills.Find(ctx, homeDir, name)
	if err != nil || skill == nil {
		return nil, err
	}
	v.watch(skill.File)
	return skill, nil
}

// watch has the voss hear when a firmware file, or what lies beside it, changes.
func (v *Voss) watch(file string) {
	v.runMu.RLock()
	watcher := v.watcher
	v.runMu.RUnlock()
	if watcher != nil {
		_ = watcher.WatchSkill(file)
	}
}

// cannotRun is why a firmware does not run a baba, in whole sentences. version names the firmware, and is empty when none
// could be read.
type cannotRun struct{ version, reason string }

func (c cannotRun) Error() string { return c.reason }

// cannotUse says that a firmware file is broken.
func cannotUse(skill *contracts.DiscoveredSkill) error {
	return refuse(http.StatusUnprocessableEntity, contracts.E_PROGRAM_FAILED, "The firmware at %s cannot be used: %s", skill.File, skill.Broken)
}

// firmwareAt reads the firmware at a baba's path as it is now. It fails with cannotRun when there is none that can be used.
func (v *Voss) firmwareAt(ctx context.Context, homeDir, file string) (*contracts.DiscoveredSkill, error) {
	if file == "" {
		return nil, cannotRun{reason: "It names no firmware file."}
	}
	skill, err := v.skills.Read(ctx, homeDir, file)
	switch {
	case ctx.Err() != nil:
		return nil, ctx.Err()
	case err != nil:
		return nil, cannotRun{reason: fmt.Sprintf("The firmware at %s cannot be read: %v.", file, err)}
	case skill == nil:
		return nil, cannotRun{reason: fmt.Sprintf("There is no firmware at %s.", file)}
	case skill.Broken != "":
		return nil, cannotRun{skill.Version, sentence(cannotUse(skill))}
	}
	return skill, nil
}

func (v *Voss) firmwareOf(ctx context.Context, baba *liveBaba) (*contracts.DiscoveredSkill, error) {
	known := baba.facts()
	return v.firmwareAt(ctx, known.homeDir, known.firmware)
}

// waitsError is what somebody gets who asks something of a baba that waits.
type waitsError struct {
	reason string
	refusal
}

func (w waitsError) Unwrap() error { return w.refusal }

// noteWaits has a baba wait for a firmware that can run it, when that is why it did not wake. It returns what to answer.
func (v *Voss) noteWaits(baba *liveBaba, err error) error {
	var cannot cannotRun
	if !errors.As(err, &cannot) {
		return err
	}
	baba.learn(func(known *facts) {
		known.waits = &waiting{reason: cannot.reason, version: cannot.version, wanted: true}
	})
	v.tellBabaChanged(baba.id)
	return waitsError{cannot.reason, refusal{http.StatusServiceUnavailable, contracts.HostErrorShape{
		Code: contracts.E_PROGRAM_FAILED,
		Message: fmt.Sprintf(
			"%s waits. %s Its state is untouched. It runs again when the file at its path can read the state, or when it gets another file: baba give <file> --to %s",
			baba.id, cannot.reason, baba.id,
		),
	}}}
}

// waitsIn takes the reason out of an error that only says that the baba waits.
func waitsIn(err error) (waits string, other error) {
	var waiting waitsError
	if errors.As(err, &waiting) {
		return waiting.reason, nil
	}
	return "", err
}

// waitsNow says why a sleeping baba could not wake now, or "". skill and err are what firmwareAt says of its path. A refusal
// counts only for the version that refused.
func waitsNow(baba *liveBaba, skill *contracts.DiscoveredSkill, err error) string {
	var cannot cannotRun
	if errors.As(err, &cannot) {
		return cannot.reason
	}
	if baba != nil && skill != nil {
		if waits := baba.facts().waits; waits != nil && waits.version == skill.Version {
			return waits.reason
		}
	}
	return ""
}

// firmwareChanged hears that a firmware file, its screen, or its avatar changed, came, or went.
func (v *Voss) firmwareChanged(file string) {
	if v.isStopped() {
		return
	}
	name := ""
	if skill, err := v.skills.Read(context.Background(), "", file); err == nil && skill != nil {
		name = skill.Name
		v.reloadSettingsPages(name)
	}
	for _, baba := range v.liveBabas() {
		if baba.facts().firmware != file {
			continue
		}
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		if err := v.followFile(ctx, baba); err != nil {
			v.logf("%s does not follow %s: %v", baba.id, file, err)
		}
		cancel()
	}
	v.tell(contracts.StudioEventSkillsChanged, map[string]any{"skill": name})
}

// promptwareChanged hears that what agents read beside a firmware changed.
func (v *Voss) promptwareChanged(string) {
	if !v.isStopped() {
		v.tell(contracts.StudioEventSkillsChanged, nil)
	}
}

// followFile ends the run of a baba whose firmware changed, and starts the next one on what is there now. When only the
// screen or the avatar changed, the run goes on and the pages load again. A baba that waited tries again, and one that is
// asleep stays asleep.
func (v *Voss) followFile(ctx context.Context, baba *liveBaba) error {
	saved, err := v.takeTurn(ctx, baba)
	if err != nil {
		return err
	}
	defer baba.release()
	status := v.status(baba.id)
	if status == contracts.BabaAsleep && !baba.isWanted() {
		return nil
	}
	skill, err := v.firmwareOf(ctx, baba)
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if v.vmOf(baba) != nil {
		if skill != nil && baba.facts().version() == skill.Version {
			baba.learn(func(known *facts) { known.program = skill })
			v.reloadScreens(baba)
			return nil
		}
	} else if waits := baba.facts().waits; waits != nil && waits.reason == waitsNow(baba, skill, err) {
		return nil // nothing is new for it
	}
	if _, err := v.goCold(ctx, baba, saved); err != nil {
		return err
	}
	if _, err := waitsIn(v.nextRun(ctx, baba)); err != nil {
		return err
	}
	v.noteReloaded(ctx, baba, status)
	return nil
}

// reloadBaba ends the run of an awake baba and starts the next one, on the firmware at its path. A baba that waits tries
// again, and a sleeping one stays asleep.
func (v *Voss) reloadBaba(ctx context.Context, target string) (contracts.ApiReloadBabaResponse, error) {
	baba, err := v.findBaba(ctx, target)
	if err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	saved, err := v.takeTurn(ctx, baba)
	if err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	defer baba.release()
	status := v.status(baba.id)
	if _, err := v.goCold(ctx, baba, saved); err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	waits, err := waitsIn(v.nextRun(ctx, baba))
	if err != nil {
		return contracts.ApiReloadBabaResponse{}, err
	}
	version := ""
	if v.awake(baba.id) {
		version = baba.facts().version()
	} else {
		skill, err := v.firmwareOf(ctx, baba)
		if skill != nil {
			version = skill.Version
		}
		if waits == "" {
			waits = waitsNow(baba, skill, err)
		}
	}
	v.noteReloaded(ctx, baba, status)
	return contracts.ApiReloadBabaResponse{
		OK: true, BabaID: baba.id, Skill: baba.skill(), Gen: v.gen(baba.id), Version: version, Waits: waits,
	}, nil
}

// noteReloaded records and tells that the run of a baba ended for the sake of its firmware.
func (v *Voss) noteReloaded(ctx context.Context, baba *liveBaba, was contracts.BabaStatus) {
	v.babas.NoteReload(baba.id)
	v.recordStatus(ctx, baba, was, v.status(baba.id), contracts.BabaTransitionReload, contracts.AuditActorSystem)
	v.tell(contracts.StudioEventBabaReloaded, map[string]any{
		"babaId":  baba.id,
		"skill":   baba.skill(),
		"gen":     v.gen(baba.id),
		"version": baba.facts().version(),
	})
}
