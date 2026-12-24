// Giving: a baba there is gets another firmware file.
package voss

import (
	"context"
	"errors"
	"net/http"
	"path/filepath"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// readGiven describes the firmware file somebody names, and fails when it cannot be used.
func (v *Voss) readGiven(ctx context.Context, folder, file string) (*contracts.DiscoveredTool, error) {
	if !filepath.IsAbs(file) {
		return nil, refuse(http.StatusBadRequest, contracts.E_INVALID_REQUEST, "name a firmware file by its absolute path, not %q", file)
	}
	tool, err := v.tools.Read(ctx, folder, file)
	if err != nil {
		return nil, err
	}
	if tool == nil {
		return nil, notFound("no file at %s", file)
	}
	if tool.Broken != "" {
		return nil, cannotUse(tool)
	}
	return tool, nil
}

// give tries a firmware on a baba's state. The baba takes it, or stays as it was. An awake baba starts its next run on it,
// one that waits wakes, and a sleeping one stays asleep.
func (v *Voss) give(ctx context.Context, target, file string) (contracts.ApiOpenBabaResponse, error) {
	baba, err := v.findBaba(ctx, target)
	if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	tool, err := v.readGiven(ctx, baba.facts().folder, file)
	if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	saved, err := v.takeTurn(ctx, baba)
	if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	defer baba.release()

	if saved, err = v.goCold(ctx, baba, saved); err != nil { // the new firmware goes on from the folder
		return contracts.ApiOpenBabaResponse{}, err
	}
	var cannot cannotRun
	if err := v.tryFirmware(ctx, baba, tool, foundIn(saved)); errors.As(err, &cannot) {
		return contracts.ApiOpenBabaResponse{}, refuse(http.StatusUnprocessableEntity, contracts.E_FIRMWARE_FAILED,
			"%s keeps the firmware it has. %s", baba.id, cannot.reason)
	} else if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}

	ctx = context.WithoutCancel(ctx) // from here on the baba has the firmware, also when nobody waits for the answer any more
	status, before := v.status(baba.id), baba.facts()
	baba.learn(func(known *facts) { known.firmware, known.tool, known.loaded = tool.File, tool.Name, tool })
	if saved != nil {
		state := baba.envelope(v.gen(baba.id), foundIn(saved))
		state.SavedAt = saved.SavedAt // its work did not change
		if err := v.save(ctx, baba, state); err != nil {
			baba.learn(func(known *facts) {
				known.firmware, known.tool, known.loaded = before.firmware, before.tool, before.loaded
			})
			return contracts.ApiOpenBabaResponse{}, err
		}
	}
	v.babas.SetTool(baba.id, tool.Name)
	if _, isOpen := v.open.get(baba.id); isOpen {
		v.noteOpen(baba)
	}
	v.watch(tool.File)
	if err := v.nextRun(ctx, baba); err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	if v.awake(baba.id) {
		v.noteReloaded(ctx, baba, status)
	}
	v.tellBabaChanged(baba.id)
	return v.openAnswer(baba), nil
}
