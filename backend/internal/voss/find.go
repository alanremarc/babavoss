// Finding the baba an agent or a person means.
package voss

import (
	"cmp"
	"context"
	"fmt"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// knownBaba finds a baba by its id: met before, kept, or open but never changed. It returns nil when there is none.
func (v *Voss) knownBaba(ctx context.Context, babaID string) (*liveBaba, error) {
	if baba := v.liveBaba(babaID); baba != nil {
		return baba, nil
	}
	open, _ := v.open.get(babaID)
	skill, homeDir := open.Skill, open.HomeDir
	var saved *contracts.SavedBaba
	if v.saves.Has(babaID) {
		var err error
		if saved, err = v.saves.Load(ctx, babaID); err != nil {
			return nil, err
		}
		if saved != nil {
			skill, homeDir = saved.Skill, saved.HomeDir
		} else if code, _ := v.saves.Code(babaID); code != nil {
			skill = code.About.Name
		}
	}
	if skill == "" {
		return nil, nil
	}
	baba := v.meet(babaID, skill, cmp.Or(homeDir, v.defaultHomeDir))
	if saved != nil {
		baba.take(saved)
		v.babas.SetGen(babaID, saved.Gen)
	} else {
		baba.setTitle(open.Title)
		baba.setBirth(open.Birth)
	}
	return baba, nil
}

// findBaba finds the baba an agent or a person names. A bare skill name is refused with the babas it could mean.
func (v *Voss) findBaba(ctx context.Context, target string) (*liveBaba, error) {
	if baba, err := v.knownBaba(ctx, target); baba != nil || err != nil {
		return baba, err
	}
	var labels []string
	if all, err := v.listBabas(ctx, true, false); err == nil {
		for _, row := range all.Babas {
			if row.Skill != target {
				continue
			}
			label := row.BabaID
			if name := displayName(row.Name, row.Title); name != "" {
				label = fmt.Sprintf(`%s ("%s")`, label, name)
			}
			labels = append(labels, label)
		}
	}
	if len(labels) > 0 {
		sort.Strings(labels)
		return nil, fmt.Errorf(`%q is a skill name, not a babaId. Its babas: %s — pass an explicit babaId or run "baba open %s"`, target, strings.Join(labels, ", "), target)
	}
	if skill, err := v.findSkill(ctx, v.defaultHomeDir, target); err == nil && skill != nil {
		return nil, fmt.Errorf(`%q is a skill name, not a babaId. Run "baba open %s" to create a baba first`, target, skill.Name)
	}
	return nil, fmt.Errorf(`Baba %q not found (run "baba list" or "baba open <skill>")`, target)
}

// displayName is what a list calls a baba: its name, and what it is about now.
func displayName(name, title string) string {
	return strings.Trim(strings.TrimSpace(name)+" · "+strings.TrimSpace(title), " ·")
}
