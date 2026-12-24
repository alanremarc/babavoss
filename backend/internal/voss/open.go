// Opening: a new baba of a skill, or the way back to one there is.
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

// openBaba makes a new baba of a skill, or returns to the one named by BabaID, and wakes it.
func (v *Voss) openBaba(ctx context.Context, req contracts.ApiOpenBabaRequest) (contracts.ApiOpenBabaResponse, error) {
	homeDir := v.homeOrDefault(req.HomeDir)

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
		if known != nil && known.skill() != req.Skill {
			return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`babaId %q belongs to skill %q, not %q`, babaID, known.skill(), req.Skill)
		}
		baba = known
	}
	resumed := baba != nil
	if !resumed {
		skill, err := v.findSkill(ctx, homeDir, req.Skill)
		if err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		if skill == nil {
			return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`Skill "%s" not found in %s`, req.Skill, homeDir)
		}
		if skill.Broken != "" {
			return contracts.ApiOpenBabaResponse{}, cannotUse(skill)
		}
		if babaID == "" {
			babaID = v.newBabaID(skill.Name)
		}
		baba = v.meet(babaID, skill.Name, homeDir, skill.File)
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
			err = refuse(http.StatusUnprocessableEntity, contracts.E_PROGRAM_FAILED, "No baba was made. %s", waits)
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
		Skill:     baba.skill(),
		Name:      name,
		Status:    v.status(baba.id),
		Gen:       v.gen(baba.id),
		URL:       v.babaURL(baba.skill(), baba.id),
		StudioURL: v.studioURL(baba.id, name),
		Resumed:   resumed,
	}
}

// newBabaID makes an id no baba has: the skill's name and a few random letters.
func (v *Voss) newBabaID(skill string) string {
	base := strings.ToLower(strings.TrimSpace(skill))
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
