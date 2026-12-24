// Starting and opening: a new baba of a tool or a firmware file, and the way back to one there is.
package voss

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// newBaba starts a baba from a tool that its folder knows by name, or from the firmware at a path.
func (v *Voss) newBaba(ctx context.Context, req contracts.ApiNewBabaRequest) (contracts.ApiOpenBabaResponse, error) {
	folder := v.folderOrDefault(req.Folder)
	var tool *contracts.DiscoveredTool
	var err error
	if req.File != "" {
		tool, err = v.takeFile(ctx, folder, req.File)
	} else {
		tool, err = v.toolNamed(ctx, folder, req.Tool)
	}
	if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	return v.startBaba(ctx, v.meet(v.newBabaID(tool.Name), tool.Name, folder, tool.File))
}

// toolNamed finds a tool that can start a baba. When the folder has none of that name, the error lists those it has.
func (v *Voss) toolNamed(ctx context.Context, folder, name string) (*contracts.DiscoveredTool, error) {
	tool, err := v.findTool(ctx, folder, name)
	if err != nil {
		return nil, err
	}
	if tool != nil && tool.Broken != "" {
		return nil, cannotUse(tool)
	}
	if tool != nil {
		return tool, nil
	}
	known, err := v.tools.Discover(ctx, folder)
	if err != nil {
		return nil, err
	}
	var names []string
	for _, one := range known {
		if one.Broken == "" {
			names = append(names, one.Name)
		}
	}
	if len(names) == 0 {
		return nil, notFound(`There is no tool %q in %s, and no other tool. Start a baba from a firmware file: baba new <file>`, name, folder)
	}
	return nil, notFound(`There is no tool %q in %s. Start a baba from one of these: %s`, name, folder, strings.Join(names, ", "))
}

// takeFile reads the firmware at a path for a new baba, also where the folder has a tool of the same name. The voss remembers
// a file that is in no skill the folder knows.
func (v *Voss) takeFile(ctx context.Context, folder, file string) (*contracts.DiscoveredTool, error) {
	tool, err := v.readGiven(ctx, folder, file)
	if err != nil {
		return nil, err
	}
	known, err := v.tools.All(ctx, folder)
	if err != nil {
		return nil, err
	}
	if !slices.ContainsFunc(known, func(one contracts.DiscoveredTool) bool { return one.File == tool.File }) {
		if err := v.given.Give(tool.File); err != nil {
			return nil, err
		}
		v.tell(contracts.StudioEventToolsChanged, map[string]any{"tool": tool.Name})
	}
	return tool, nil
}

// startBaba wakes a new baba for the first time. Nothing is left of one that does not wake.
func (v *Voss) startBaba(ctx context.Context, baba *liveBaba) (contracts.ApiOpenBabaResponse, error) {
	if err := baba.acquire(ctx); err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	_, err := v.wake(ctx, baba)
	if waits, other := waitsIn(err); waits != "" {
		err = refuse(http.StatusUnprocessableEntity, contracts.E_FIRMWARE_FAILED, "No baba was made. %s", waits)
	} else {
		err = other
	}
	if err != nil {
		_ = v.saves.Remove(context.WithoutCancel(ctx), baba.id)
		v.forget(baba.id)
		v.tellBabaChanged(baba.id)
	}
	baba.release()
	if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	return v.keepOpen(baba), nil
}

// openBaba wakes a baba there is. One that waits is open too, for its page says why.
func (v *Voss) openBaba(ctx context.Context, target string) (contracts.ApiOpenBabaResponse, error) {
	baba, err := v.findBaba(ctx, target)
	if err != nil {
		return contracts.ApiOpenBabaResponse{}, err
	}
	waits := ""
	if !v.awake(baba.id) {
		if err := baba.acquire(ctx); err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		_, err := v.wake(ctx, baba)
		baba.release()
		if waits, err = waitsIn(err); err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
	}
	opened := v.keepOpen(baba)
	opened.Waits = waits
	return opened, nil
}

// keepOpen remembers a baba as open, and answers for it.
func (v *Voss) keepOpen(baba *liveBaba) contracts.ApiOpenBabaResponse {
	v.noteOpen(baba)
	v.tellBabaChanged(baba.id)
	return v.openAnswer(baba)
}

// openAnswer says how a baba stands and where to reach it.
func (v *Voss) openAnswer(baba *liveBaba) contracts.ApiOpenBabaResponse {
	known := baba.facts()
	return contracts.ApiOpenBabaResponse{
		BabaID:    baba.id,
		Tool:      known.tool,
		Name:      known.name,
		Status:    v.status(baba.id),
		Gen:       v.gen(baba.id),
		URL:       v.babaURL(known.tool, baba.id),
		StudioURL: v.studioURL(baba.id, known.name),
		Version:   known.version(),
	}
}

// newBabaID makes an id no baba has: the tool's name and a few random letters.
func (v *Voss) newBabaID(tool string) string {
	base := strings.ToLower(strings.TrimSpace(tool))
	base = strings.TrimRight(base[:min(len(base), 54)], "-")
	if !core.IsValidSlug(base) {
		base = "p"
	}
	for range 16 {
		id := base + "-" + randomHex(4)
		_, open := v.open.get(id)
		if !open && v.liveBaba(id) == nil && !v.saves.Has(id) {
			return id
		}
	}
	return fmt.Sprintf("%s-%d", base, time.Now().UnixNano())
}
