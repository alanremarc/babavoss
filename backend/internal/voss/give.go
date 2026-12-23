// Giving: a firmware file makes a new baba, or becomes the firmware of one there is.
package voss

import (
	"context"
	"net/http"
	"path/filepath"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// give hands a firmware file to the baba named by To, or to nothing, which makes a new baba in the home.
func (v *Voss) give(ctx context.Context, req contracts.ApiGiveRequest) (contracts.ApiGiveResponse, error) {
	if !filepath.IsAbs(req.File) {
		return contracts.ApiGiveResponse{}, refuse(http.StatusBadRequest, contracts.E_INVALID_REQUEST, "give the absolute path of a firmware file, not %q", req.File)
	}
	v.skills.Refresh()
	if req.To != "" {
		return v.giveTo(ctx, req.File, req.To, req.HomeDir)
	}
	return v.giveToNothing(ctx, req.File, v.homeOrDefault(req.HomeDir))
}

// readGiven describes the file that was given, and fails when it cannot be used.
func (v *Voss) readGiven(ctx context.Context, homeDir, file string) (*contracts.DiscoveredSkill, error) {
	skill, err := v.skills.Read(ctx, homeDir, file)
	if err != nil {
		return nil, err
	}
	if skill == nil {
		return nil, notFound("no file at %s", file)
	}
	if skill.Broken != "" {
		return nil, cannotUse(skill)
	}
	return skill, nil
}

func (v *Voss) giveToNothing(ctx context.Context, file, homeDir string) (contracts.ApiGiveResponse, error) {
	skill, err := v.readGiven(ctx, homeDir, file)
	if err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	v.touchHomeIfDir(ctx, homeDir)
	if err := v.given.Give(homeDir, skill.File); err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	v.tell(contracts.StudioEventSkillsChanged, map[string]any{"skill": skill.Name})
	opened, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: skill.Name, HomeDir: homeDir})
	return contracts.ApiGiveResponse{ApiOpenBabaResponse: opened, Version: skill.Version}, err
}

// giveTo tries a firmware on a baba's state. The baba takes it, or stays as it was. An awake baba is started again on it,
// and a sleeping one stays asleep.
func (v *Voss) giveTo(ctx context.Context, file, target, homeDir string) (contracts.ApiGiveResponse, error) {
	baba, err := v.findBaba(ctx, target, homeDir)
	if err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	skill, err := v.readGiven(ctx, baba.facts().homeDir, file)
	if err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	saved, err := v.takeTurn(ctx, baba)
	if err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	defer baba.release()

	if saved, err = v.goCold(ctx, baba, saved); err != nil { // the new firmware goes on from the folder
		return contracts.ApiGiveResponse{}, err
	}
	if problem := v.tryCode(ctx, baba, skill, foundIn(saved)); problem != "" {
		if err := ctx.Err(); err != nil {
			return contracts.ApiGiveResponse{}, err
		}
		return contracts.ApiGiveResponse{}, refuse(http.StatusUnprocessableEntity, contracts.E_PROGRAM_FAILED,
			"%s stays on the firmware it has. The new code %s.", baba.id, problem)
	}

	status := v.status(baba.id)
	if err := v.takeCode(baba, skill); err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	baba, release, err := v.goOnAs(ctx, baba, skill.Name)
	defer release()
	if err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	v.watch(baba.skill, skill)
	if status != contracts.BabaAsleep {
		v.noteReloaded(ctx, baba, status)
	}
	v.tellStatusChanged(baba.id)
	return contracts.ApiGiveResponse{ApiOpenBabaResponse: v.openAnswer(ctx, baba, true), Version: skill.Version}, nil
}

// goOnAs has a baba go on from its folder with the code it holds there, whose name may be a new one. An awake baba is
// started again, and a sleeping one stays asleep. Under a new name the voss meets it as a new liveBaba, so the caller goes
// on with the one that is returned. release gives back the turn of that one, and is never nil.
func (v *Voss) goOnAs(ctx context.Context, baba *liveBaba, skill string) (now *liveBaba, release func(), err error) {
	awake, release := v.awake(baba.id), func() {}
	if skill == baba.skill {
		program := v.ownProgram(baba)
		baba.learn(func(known *facts) { known.program = program })
		if awake {
			return baba, release, v.restartVM(ctx, baba)
		}
		v.reloadScreens(baba) // they wait for a baba that could not wake
		return baba, release, nil
	}
	now, err = v.meetAs(ctx, baba, skill)
	if err != nil {
		return baba, release, err
	}
	if err := now.acquire(ctx); err != nil {
		return baba, release, err
	}
	if awake {
		_, err = v.wake(ctx, now)
	}
	return now, now.release, err
}

// meetAs ends a baba's run and meets it again under the name of its new firmware, since the voss knows every baba by that
// name. Caller has the turn of the baba as it was, and nobody gets that one again.
func (v *Voss) meetAs(ctx context.Context, baba *liveBaba, skill string) (*liveBaba, error) {
	v.endRun(ctx, baba, "baba has other firmware")
	saved, err := v.saves.Load(ctx, baba.id)
	if err != nil {
		return nil, err
	}
	if saved != nil {
		saved.Skill = skill
		if err := v.save(ctx, baba, *saved); err != nil {
			return nil, err
		}
	}
	if open, isOpen := v.open.get(baba.id); isOpen {
		open.Skill = skill
		v.open.put(open)
	}
	v.forget(baba.id)
	return v.knownBaba(ctx, baba.id)
}
