// Batches: several views and actions of an agent in one request.
package voss

import (
	"context"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// batch runs steps one after another and ends at the first refusal, conflict, or error.
func (v *Voss) batch(ctx context.Context, req contracts.ApiBatchRequest) contracts.ApiBatchResponse {
	res := contracts.ApiBatchResponse{
		OK:      true,
		Notices: make([]contracts.BabaNotice, 0),
		Results: make([]contracts.ApiBatchStepResult, 0, len(req.Steps)),
	}
	idOf := func(target string) string {
		if baba, err := v.findBaba(ctx, target, req.HomeDir); err == nil {
			return baba.id
		}
		return target
	}
	expected := make(map[string]int) // the gen an action must find, by baba
	for i, step := range req.Steps {
		result, notices := v.batchStep(ctx, step, idOf(step.BabaID), req, expected)
		result.Index, result.Step = i, step
		res.Notices = append(res.Notices, notices...)
		res.Results = append(res.Results, result)
		if !result.OK {
			res.OK = false
			break
		}
	}
	return res
}

func (v *Voss) batchStep(ctx context.Context, step contracts.ApiBatchStep, babaID string, req contracts.ApiBatchRequest, expected map[string]int) (contracts.ApiBatchStepResult, []contracts.BabaNotice) {
	fail := func(status int, shape contracts.HostErrorShape) (contracts.ApiBatchStepResult, []contracts.BabaNotice) {
		return contracts.ApiBatchStepResult{Status: status, Error: &shape}, nil
	}
	if strings.TrimSpace(babaID) == "" {
		return fail(400, contracts.HostErrorShape{Code: contracts.E_INVALID_REQUEST, Message: "missing babaId"})
	}

	if step.Kind == "view" {
		res, err := v.viewForAgent(ctx, contracts.ApiViewRequest{BabaID: babaID, Route: step.Route, Full: step.Full, HomeDir: req.HomeDir})
		if err != nil {
			shape := errorShape(err)
			return fail(errorStatus(shape), shape)
		}
		expected[res.BabaID] = res.Result.Gen
		return contracts.ApiBatchStepResult{OK: true, Status: 200, Gen: &res.Result.Gen, View: &res.Result}, res.Notices
	}

	gen, known := expected[babaID]
	switch {
	case known:
	case req.StartGen != nil:
		gen = *req.StartGen
	default:
		gen = v.genNow(ctx, babaID)
	}
	res, err := v.actForAgent(ctx, contracts.ApiActRequest{
		BabaID: babaID, Action: step.Action, Payload: step.Payload, Gen: gen, Route: step.Route, HomeDir: req.HomeDir,
	})
	if err != nil {
		shape := errorShape(err)
		return fail(errorStatus(shape), shape)
	}
	now := res.Gen
	if res.Status == 409 {
		now = res.CurrentGen
	}
	expected[res.BabaID] = now
	return contracts.ApiBatchStepResult{OK: res.OK, Status: res.Status, Gen: &now, Act: &res}, res.Notices
}

// genNow is a baba's gen, from the voss or, while it sleeps, from its folder.
func (v *Voss) genNow(ctx context.Context, babaID string) int {
	if v.awake(babaID) {
		return v.gen(babaID)
	}
	if saved, err := v.saves.Load(ctx, babaID); err == nil && saved != nil {
		return saved.Gen
	}
	return 0
}
