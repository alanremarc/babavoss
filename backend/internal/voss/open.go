// Opening: a new baba of a skill, or the way back to one there is.
package voss

import (
	"context"
	"fmt"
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
		if known != nil && known.skill != req.Skill {
			return contracts.ApiOpenBabaResponse{}, fmt.Errorf(`babaId %q belongs to skill %q, not %q`, babaID, known.skill, req.Skill)
		}
		baba = known
	}
	resumed := baba != nil
	if baba == nil || v.ownProgram(baba) == nil { // a baba with its own code opens even when its skill is gone
		if baba != nil {
			homeDir = baba.facts().homeDir
		}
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
		if baba == nil {
			if babaID == "" {
				babaID = v.newBabaID(skill.Name)
			}
			baba = v.meet(babaID, skill.Name, homeDir)
		}
		baba.learn(func(known *facts) { known.source = skill.Source })
	}

	return v.wakeOpen(ctx, baba, resumed)
}

// wakeOpen wakes a baba and remembers it as open.
func (v *Voss) wakeOpen(ctx context.Context, baba *liveBaba, resumed bool) (contracts.ApiOpenBabaResponse, error) {
	if !v.awake(baba.id) {
		if err := baba.acquire(ctx); err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
		_, err := v.wake(ctx, baba)
		baba.release()
		if err != nil {
			return contracts.ApiOpenBabaResponse{}, err
		}
	}
	v.noteOpen(baba)
	v.tellBabaChanged(baba.id)
	return v.openAnswer(baba, resumed), nil
}

// openAnswer says how a baba stands and where to reach it.
func (v *Voss) openAnswer(baba *liveBaba, resumed bool) contracts.ApiOpenBabaResponse {
	name := baba.facts().name
	return contracts.ApiOpenBabaResponse{
		BabaID:    baba.id,
		Skill:     baba.skill,
		Name:      name,
		Status:    v.status(baba.id),
		Gen:       v.gen(baba.id),
		URL:       v.babaURL(baba.skill, baba.id),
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
