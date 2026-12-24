// The API routes about babas: to list, start, open, fork, give firmware to, change, view, and act on them, and to answer the calls they wait on.
package voss

import (
	"cmp"
	"context"
	"net/http"
	"slices"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// babaRoute is a change of one baba that needs to know nothing but which one.
func babaRoute[T any](change func(ctx context.Context, target string) (T, error)) func(*http.Request) (any, error) {
	return func(r *http.Request) (any, error) {
		return change(r.Context(), r.PathValue("babaId"))
	}
}

// bodyRoute is a request whose JSON body says all there is to know.
func bodyRoute[B, T any](answer func(ctx context.Context, body B) (T, error)) func(*http.Request) (any, error) {
	return func(r *http.Request) (any, error) {
		body, err := decode[B](r)
		if err != nil {
			return nil, err
		}
		return answer(r.Context(), body)
	}
}

// apiListBabas lists the babas of the folder asked from first.
func (v *Voss) apiListBabas(r *http.Request) (any, error) {
	query := r.URL.Query()
	res, err := v.listBabas(r.Context(), query.Get("all") == "1", query.Get("peek") != "1")
	if here := v.folderFromQuery(r); here != "" {
		distance := func(baba contracts.ApiBabaSummary) int {
			if v.abs(baba.Folder) == here {
				return 0
			}
			return 1
		}
		slices.SortStableFunc(res.Babas, func(a, b contracts.ApiBabaSummary) int { return cmp.Compare(distance(a), distance(b)) })
	}
	return res, err
}

func (v *Voss) apiForkBaba(r *http.Request) (any, error) {
	body, err := decode[contracts.ApiForkBabaRequest](r)
	if err != nil {
		return nil, err
	}
	return v.forkBaba(r.Context(), r.PathValue("babaId"), body.Gen)
}

func (v *Voss) apiGive(r *http.Request) (any, error) {
	body, err := decode[contracts.ApiGiveRequest](r)
	if err != nil {
		return nil, err
	}
	return v.give(r.Context(), r.PathValue("babaId"), body.File)
}

func (v *Voss) apiUndo(r *http.Request) (any, error) {
	body, err := decode[contracts.ApiUndoRequest](r)
	if err != nil {
		return nil, err
	}
	return v.undo(r.Context(), r.PathValue("babaId"), body.Gen)
}

func (v *Voss) apiRenameBaba(r *http.Request) (any, error) {
	body, err := decode[contracts.ApiRenameBabaRequest](r)
	if err != nil {
		return nil, err
	}
	return v.renameBaba(r.Context(), r.PathValue("babaId"), body.Name)
}

func (v *Voss) apiChangeAvatar(r *http.Request) (any, error) {
	body, err := decode[contracts.ApiAvatarBabaRequest](r)
	if err != nil {
		return nil, err
	}
	return v.changeAvatar(r.Context(), r.PathValue("babaId"), body.SVG)
}

func (v *Voss) apiAddress(r *http.Request) (any, error) {
	babaID, err := v.babaAt(r.Context(), r.URL.Query().Get("target"))
	if err != nil {
		return nil, notFound("%v", err)
	}
	return contracts.ApiAddressResponse{BabaID: babaID}, nil
}

func (v *Voss) apiHeldCalls(*http.Request) (any, error) {
	return contracts.ApiHeldCallsResponse{Calls: v.held.all()}, nil
}

func (v *Voss) apiAnswerCall(r *http.Request) (any, error) {
	body, err := decode[contracts.ApiAnswerCallRequest](r)
	if err != nil {
		return nil, err
	}
	if !v.held.answer(r.PathValue("id"), body.Approve) {
		return nil, notFound("this call is no longer waiting")
	}
	return v.apiHeldCalls(r)
}
