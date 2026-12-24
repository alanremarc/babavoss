// Giving: a firmware file makes a new baba, or becomes the firmware of one there is.
package voss

import (
	"context"
	"errors"
	"net/http"
	"path/filepath"
	"slices"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// give hands a firmware file to the baba named by To, or to nothing, which makes a new baba.
func (v *Voss) give(ctx context.Context, req contracts.ApiGiveRequest) (contracts.ApiGiveResponse, error) {
	if !filepath.IsAbs(req.File) {
		return contracts.ApiGiveResponse{}, refuse(http.StatusBadRequest, contracts.E_INVALID_REQUEST, "give the absolute path of a firmware file, not %q", req.File)
	}
	if req.To != "" {
		return v.giveTo(ctx, req.File, req.To)
	}
	return v.giveToNothing(ctx, req.File, v.folderOrDefault(req.Folder))
}

// readGiven describes the file that was given, and fails when it cannot be used.
func (v *Voss) readGiven(ctx context.Context, folder, file string) (*contracts.DiscoveredTool, error) {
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

// giveToNothing makes a new baba that runs the given file, also where the folder has a tool of the same name. The voss
// remembers a file that is in no skill the folder knows.
func (v *Voss) giveToNothing(ctx context.Context, file, folder string) (contracts.ApiGiveResponse, error) {
	tool, err := v.readGiven(ctx, folder, file)
	if err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	known, err := v.tools.All(ctx, folder)
	if err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	if !slices.ContainsFunc(known, func(one contracts.DiscoveredTool) bool { return one.File == tool.File }) {
		if err := v.given.Give(tool.File); err != nil {
			return contracts.ApiGiveResponse{}, err
		}
		v.tell(contracts.StudioEventToolsChanged, map[string]any{"tool": tool.Name})
	}

	baba := v.meet(v.newBabaID(tool.Name), tool.Name, folder, tool.File)
	opened, err := v.wakeOpen(ctx, baba, false)
	return contracts.ApiGiveResponse{ApiOpenBabaResponse: opened, Version: tool.Version}, err
}

// giveTo tries a firmware on a baba's state. The baba takes it, or stays as it was. An awake baba starts its next run on it,
// one that waits wakes, and a sleeping one stays asleep.
func (v *Voss) giveTo(ctx context.Context, file, target string) (contracts.ApiGiveResponse, error) {
	baba, err := v.findBaba(ctx, target)
	if err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	tool, err := v.readGiven(ctx, baba.facts().folder, file)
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
	var cannot cannotRun
	if err := v.tryFirmware(ctx, baba, tool, foundIn(saved)); errors.As(err, &cannot) {
		return contracts.ApiGiveResponse{}, refuse(http.StatusUnprocessableEntity, contracts.E_FIRMWARE_FAILED,
			"%s keeps the firmware it has. %s", baba.id, cannot.reason)
	} else if err != nil {
		return contracts.ApiGiveResponse{}, err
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
			return contracts.ApiGiveResponse{}, err
		}
	}
	v.babas.SetTool(baba.id, tool.Name)
	if _, isOpen := v.open.get(baba.id); isOpen {
		v.noteOpen(baba)
	}
	v.watch(tool.File)
	if err := v.nextRun(ctx, baba); err != nil {
		return contracts.ApiGiveResponse{}, err
	}
	if v.awake(baba.id) {
		v.noteReloaded(ctx, baba, status)
	}
	v.tellBabaChanged(baba.id)
	return contracts.ApiGiveResponse{ApiOpenBabaResponse: v.openAnswer(baba, true), Version: tool.Version}, nil
}
