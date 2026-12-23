// Finding the baba an agent or a person means.
package voss

import (
	"cmp"
	"context"
	"fmt"
	"sort"
	"strings"
)

// knownBaba finds a baba by its id: met before, in a home, or open but never changed. It returns nil when there is none.
func (v *Voss) knownBaba(ctx context.Context, babaID string) (*liveBaba, error) {
	if baba := v.liveBaba(babaID); baba != nil {
		return baba, nil
	}
	open, isOpen := v.open.get(babaID)
	if home := v.saves.Find(ctx, babaID); home != "" {
		saved, err := v.saves.Load(ctx, babaID)
		if err != nil {
			return nil, err
		}
		skill := open.Skill
		if saved != nil {
			skill = saved.Skill
		} else if code, _ := v.saves.Code(home, babaID); code != nil {
			skill = code.Manifest.Name
		}
		if skill != "" {
			baba := v.meet(babaID, skill, home)
			if saved != nil {
				baba.take(saved)
				v.babas.SetGen(babaID, saved.Gen)
			}
			return baba, nil
		}
	}
	if !isOpen {
		return nil, nil
	}
	baba := v.meet(babaID, open.Skill, cmp.Or(open.HomeDir, v.defaultHomeDir))
	baba.setTitle(open.Title)
	baba.setBirth(open.Birth)
	return baba, nil
}

// findBaba finds the baba an agent or a person names. A bare skill name is refused with the babas it could mean.
func (v *Voss) findBaba(ctx context.Context, target, homeDir string) (*liveBaba, error) {
	if baba, err := v.knownBaba(ctx, target); baba != nil || err != nil {
		return baba, err
	}
	v.meetHome(ctx, homeDir)
	if baba, err := v.knownBaba(ctx, target); baba != nil || err != nil {
		return baba, err
	}

	dir := v.homeOrDefault(homeDir)
	skill, err := v.findSkill(ctx, dir, target)
	if err != nil || skill == nil {
		return nil, fmt.Errorf(`Baba %q not found (run "baba list" or "baba open <skill>")`, target)
	}
	var labels []string
	if all, err := v.listBabas(ctx, true, false); err == nil {
		for _, row := range v.babasIn(all.Babas, dir) {
			if row.Skill != skill.Name {
				continue
			}
			label := row.BabaID
			if name := displayName(row.Name, row.Title); name != "" {
				label = fmt.Sprintf(`%s ("%s")`, label, name)
			}
			labels = append(labels, label)
		}
	}
	if len(labels) == 0 {
		return nil, fmt.Errorf(`%q is a skill name, not a babaId. Run "baba open %s" to create a baba first`, target, skill.Name)
	}
	sort.Strings(labels)
	return nil, fmt.Errorf(`%q is a skill name, not a babaId. Its babas here: %s — pass an explicit babaId or run "baba open %s"`, target, strings.Join(labels, ", "), skill.Name)
}

// displayName is what a list calls a baba: its name, and what it is about now.
func displayName(name, title string) string {
	return strings.Trim(strings.TrimSpace(name)+" · "+strings.TrimSpace(title), " ·")
}
