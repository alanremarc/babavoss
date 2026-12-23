// The API routes about babas: to list, open, give firmware to, change, view, and act on them, and to answer the calls they wait on.
package voss

import (
	"context"
	"net/http"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// babaRoute is a change of one baba that needs to know nothing but which one.
func babaRoute[T any](v *Voss, change func(ctx context.Context, target, homeDir string) (T, error)) func(*http.Request) (any, error) {
	return func(r *http.Request) (any, error) {
		_, homeDir, err := decode[contracts.ApiHomeRequest](v, r)
		if err != nil {
			return nil, err
		}
		return change(r.Context(), r.PathValue("babaId"), homeDir)
	}
}

func (v *Voss) apiListBabas(r *http.Request) (any, error) {
	query := r.URL.Query()
	homeDir, err := v.onlyHome(r)
	if err != nil {
		return nil, err
	}
	v.meetHome(r.Context(), query.Get("homeDir"))
	res, err := v.listBabas(r.Context(), query.Get("all") == "1", query.Get("peek") != "1")
	res.Babas = v.babasIn(res.Babas, homeDir)
	return res, err
}

func (v *Voss) apiOpenBaba(r *http.Request) (any, error) {
	body, homeDir, err := decode[contracts.ApiOpenBabaRequest](v, r)
	if err != nil {
		return nil, err
	}
	if homeDir != "" {
		v.touchHomeIfDir(r.Context(), homeDir)
		body.HomeDir = homeDir
	}
	return v.openBaba(r.Context(), body)
}

func (v *Voss) apiGive(r *http.Request) (any, error) {
	body, homeDir, err := decode[contracts.ApiGiveRequest](v, r)
	if err != nil {
		return nil, err
	}
	body.HomeDir = homeDir
	return v.give(r.Context(), body)
}

func (v *Voss) apiUndo(r *http.Request) (any, error) {
	body, homeDir, err := decode[contracts.ApiUndoRequest](v, r)
	if err != nil {
		return nil, err
	}
	return v.undo(r.Context(), r.PathValue("babaId"), homeDir, body.Gen)
}

func (v *Voss) apiSnapshots(r *http.Request) (any, error) {
	return v.listSnapshots(r.Context(), r.PathValue("babaId"), v.homeFromQuery(r))
}

func (v *Voss) apiDeleteBaba(r *http.Request) (any, error) {
	return v.deleteBaba(r.Context(), r.PathValue("babaId"))
}

func (v *Voss) apiRenameBaba(r *http.Request) (any, error) {
	body, homeDir, err := decode[contracts.ApiRenameBabaRequest](v, r)
	if err != nil {
		return nil, err
	}
	return v.renameBaba(r.Context(), r.PathValue("babaId"), homeDir, body.Name)
}

func (v *Voss) apiChangeAvatar(r *http.Request) (any, error) {
	body, homeDir, err := decode[contracts.ApiAvatarBabaRequest](v, r)
	if err != nil {
		return nil, err
	}
	return v.changeAvatar(r.Context(), r.PathValue("babaId"), homeDir, body.SVG)
}

func (v *Voss) apiAddress(r *http.Request) (any, error) {
	babaID, err := v.babaAt(r.Context(), r.URL.Query().Get("target"), r.URL.Query().Get("homeDir"))
	if err != nil {
		return nil, notFound("%v", err)
	}
	return contracts.ApiAddressResponse{BabaID: babaID}, nil
}

func (v *Voss) apiView(r *http.Request) (any, error) {
	body, homeDir, err := decode[contracts.ApiViewRequest](v, r)
	if err != nil {
		return nil, err
	}
	body.HomeDir = homeDir
	return v.viewForAgent(r.Context(), body)
}

func (v *Voss) apiAct(r *http.Request) (any, error) {
	body, homeDir, err := decode[contracts.ApiActRequest](v, r)
	if err != nil {
		return nil, err
	}
	body.HomeDir = homeDir
	return v.actForAgent(r.Context(), body)
}

func (v *Voss) apiBatch(r *http.Request) (any, error) {
	body, homeDir, err := decode[contracts.ApiBatchRequest](v, r)
	if err != nil {
		return nil, err
	}
	body.HomeDir = homeDir
	return v.batch(r.Context(), body), nil
}

func (v *Voss) apiHeldCalls(*http.Request) (any, error) {
	return contracts.ApiHeldCallsResponse{Calls: v.held.all()}, nil
}

func (v *Voss) apiAnswerCall(r *http.Request) (any, error) {
	body, _, err := decode[contracts.ApiAnswerCallRequest](v, r)
	if err != nil {
		return nil, err
	}
	if !v.held.answer(r.PathValue("id"), body.Approve) {
		return nil, notFound("this call is no longer waiting")
	}
	return v.apiHeldCalls(r)
}
