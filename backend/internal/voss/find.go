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
	tool, folder, firmware := open.Tool, open.Folder, open.Firmware
	var saved *contracts.SavedBaba
	if v.saves.Has(babaID) {
		var err error
		if saved, err = v.saves.Load(ctx, babaID); err != nil {
			return nil, err
		}
		if saved != nil {
			tool, folder, firmware = saved.Tool, saved.Folder, saved.Firmware
		}
	}
	if tool == "" {
		return nil, nil
	}
	baba := v.meet(babaID, tool, cmp.Or(folder, v.defaultFolder), firmware)
	if saved != nil {
		baba.take(saved)
		v.babas.SetGen(babaID, saved.Gen)
	} else {
		baba.setTitle(open.Title)
		baba.setBirth(open.Birth)
	}
	return baba, nil
}

// findBaba finds the baba an agent or a person names. A bare tool name is refused with the babas it could mean.
func (v *Voss) findBaba(ctx context.Context, target string) (*liveBaba, error) {
	if baba, err := v.knownBaba(ctx, target); baba != nil || err != nil {
		return baba, err
	}
	var labels []string
	if all, err := v.listBabas(ctx, true, false); err == nil {
		for _, row := range all.Babas {
			if row.Tool != target {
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
		return nil, fmt.Errorf(`%q is a tool name, not a babaId. Its babas: %s — name one of them, or start another with "baba new %s"`, target, strings.Join(labels, ", "), target)
	}
	if tool, err := v.findTool(ctx, v.defaultFolder, target); err == nil && tool != nil {
		return nil, fmt.Errorf(`%q is a tool name, not a babaId. Start a baba of it with "baba new %s"`, target, tool.Name)
	}
	return nil, fmt.Errorf(`Baba %q not found. "baba list --all" shows every baba, and "baba new <tool>" starts one`, target)
}

// displayName is what a list calls a baba: its name, and what it is about now.
func displayName(name, title string) string {
	return strings.Trim(strings.TrimSpace(name)+" · "+strings.TrimSpace(title), " ·")
}
