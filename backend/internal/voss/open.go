// Opening: a new baba of a tool, or the way back to one there is.
package voss

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// openBaba makes a new baba of a tool, or returns to the one named by BabaID, and wakes it.
func (v *Voss) openBaba(ctx context.Context, req contracts.ApiOpenBabaRequest) (contracts.ApiOpenBabaResponse, error) {
	folder := v.folderOrDefault(req.Folder)

	babaID := strings.TrimSpace(req.BabaID)
	var baba *liveBaba
	if babaID != "" {
		if !core.IsValidSlug(babaID) {
			return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`Invalid babaId %q: expected lowercase alphanumeric slug with hyphens`, babaID)
		}
		known, err := v.knownBaba(ctx, babaID)
		if err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		if known != nil && known.tool() != req.Tool {
			return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`babaId %q belongs to tool %q, not %q`, babaID, known.tool(), req.Tool)
		}
		baba = known
	}
	resumed := baba != nil
	if !resumed {
		tool, err := v.findTool(ctx, folder, req.Tool)
		if err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		if tool == nil {
			return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`Tool "%s" not found in %s`, req.Tool, folder)
		}
		if tool.Broken != "" {
			return contracts.ApiOpenBabaResponse{}, cannotUse(tool)
		}
		if babaID == "" {
			babaID = v.newBabaID(tool.Name)
		}
		baba = v.meet(babaID, tool.Name, folder, tool.File)
	}

	return v.wakeOpen(ctx, baba, resumed)
}

// wakeOpen wakes a baba and remembers it as open, also when it waits, for its page says why. Nothing is left of a new one
// that its firmware cannot run.
func (v *Voss) wakeOpen(ctx context.Context, baba *liveBaba, resumed bool) (contracts.ApiOpenBabaResponse, error) {
	var waits string
	if !v.awake(baba.id) {
		if err := baba.acquire(ctx); err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		_, err := v.wake(ctx, baba)
		if waits, err = waitsIn(err); waits != "" && !resumed {
			v.forget(baba.id)
			err = refuse(http.StatusUnprocessableEntity, contracts.E_FIRMWARE_FAILED, "No baba was made. %s", waits)
		}
		baba.release()
		if err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
	}
	v.noteOpen(baba)
	v.tellBabaChanged(baba.id)
	opened := v.openAnswer(baba, resumed)
	opened.Waits = waits
	return opened, nil
}

// openAnswer says how a baba stands and where to reach it.
func (v *Voss) openAnswer(baba *liveBaba, resumed bool) contracts.ApiOpenBabaResponse {
	name := baba.facts().name
	return contracts.ApiOpenBabaResponse{
		BabaID:    baba.id,
		Tool:      baba.tool(),
		Name:      name,
		Status:    v.status(baba.id),
		Gen:       v.gen(baba.id),
		URL:       v.babaURL(baba.tool(), baba.id),
		StudioURL: v.studioURL(baba.id, name),
		Resumed:   resumed,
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
