// Who a baba is after its birth: a person or an agent gives it another name or another avatar.
package voss

import (
	"context"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// renameBaba names a baba. An empty name brings back the one from birth. The state does not change, so gen stays.
func (v *Voss) renameBaba(ctx context.Context, target, homeDir, asked string) (contracts.ApiRenameBabaResponse, error) {
	name, err := core.CleanName(asked)
	if err != nil {
		return contracts.ApiRenameBabaResponse{}, err
	}
	babaID, now, err := v.identify(ctx, target, homeDir, func(ctx context.Context, baba *liveBaba, was identity) identity {
		if name != "" {
			return identity{name: name, avatar: was.avatar, chosen: true}
		}
		v.birthMu.Lock()
		defer v.birthMu.Unlock()
		birth, _ := v.drawBirth(ctx, baba, baba.id)
		return identity{name: birth.Name, avatar: was.avatar, chosen: was.avatar != birth.Avatar}
	})
	if err != nil {
		return contracts.ApiRenameBabaResponse{}, err
	}
	return contracts.ApiRenameBabaResponse{OK: true, BabaID: babaID, Name: now.name}, nil
}

// changeAvatar gives a baba another image: the one it is handed, or a newly drawn one. The state does not change, so gen
// stays.
func (v *Voss) changeAvatar(ctx context.Context, target, homeDir, drawn string) (contracts.ApiAvatarBabaResponse, error) {
	avatar := ""
	if strings.TrimSpace(drawn) != "" {
		svg, err := core.CleanAvatar(drawn)
		if err != nil {
			return contracts.ApiAvatarBabaResponse{}, err
		}
		avatar = svg
	}
	problem := ""
	babaID, now, err := v.identify(ctx, target, homeDir, func(ctx context.Context, baba *liveBaba, was identity) identity {
		if avatar == "" {
			v.birthMu.Lock()
			defer v.birthMu.Unlock()
			var birth contracts.Birth
			birth, problem = v.drawBirth(ctx, baba, baba.id+"-"+randomHex(4))
			avatar = birth.Avatar
		}
		return identity{name: was.name, avatar: avatar, chosen: true}
	})
	if err != nil {
		return contracts.ApiAvatarBabaResponse{}, err
	}
	return contracts.ApiAvatarBabaResponse{OK: true, BabaID: babaID, Name: now.name, Problem: problem}, nil
}

// identify changes who a baba is and saves it, wherever the baba is. A failed save changes nothing.
func (v *Voss) identify(
	ctx context.Context,
	target, homeDir string,
	change func(ctx context.Context, baba *liveBaba, was identity) identity,
) (babaID string, now identity, err error) {
	baba, err := v.findBaba(ctx, target, homeDir)
	if err != nil {
		return "", identity{}, err
	}
	saved, err := v.takeTurn(ctx, baba)
	if err != nil {
		return "", identity{}, err
	}
	defer baba.release()
	v.giveBirth(ctx, baba)

	was := baba.facts().identity
	now = change(ctx, baba, was)
	baba.learn(func(known *facts) { known.identity = now })
	if vm := v.vmOf(baba); vm != nil {
		err = v.saveRunning(ctx, baba, vm, v.gen(baba.id))
	} else if now != was {
		state := baba.envelope(v.gen(baba.id), foundIn(saved))
		if saved != nil { // its work did not change, so it keeps its place in every list
			state.SavedAt = saved.SavedAt
		}
		err = v.save(ctx, baba, state)
	}
	if err != nil {
		baba.learn(func(known *facts) { known.identity = was })
		return "", identity{}, err
	}
	v.settle(ctx, baba.id)
	v.tellBabaChanged(baba.id)
	return baba.id, now, nil
}
