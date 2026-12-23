// View, act, and batch: what an agent asks of a baba.
package voss

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// PerformView runs view(route) in the baba's VM and returns a full/diff/unchanged ViewReadResult.
func (d *Voss) PerformView(ctx context.Context, req contracts.ApiViewRequest) (contracts.ApiViewResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	slot, err := d.resolveBaba(ctx, req.BabaID, req.HomeDir)
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}

	res, held, err := untilHeld(ctx, func(ctx context.Context, onHold func(contracts.HeldCall)) (contracts.ApiViewResponse, error) {
		op, err := slot.beginOp(ctx, contracts.AuditActorAgent, onHold)
		if err != nil {
			return contracts.ApiViewResponse{}, err
		}
		defer op.end()
		return d.performView(ctx, op, req)
	}, func(_ contracts.ApiViewResponse, err error) {
		text := "the view that waited on the person can be read now"
		if err != nil {
			text = "the view that waited on the person failed: " + err.Error()
		}
		d.babas.NoteAnswered(slot.babaID, slot.skill, text)
	})
	if held != nil {
		return contracts.ApiViewResponse{}, contracts.HostErrorShape{
			Code:    contracts.E_WAITING,
			Message: fmt.Sprintf("view of %s: %s", slot.babaID, core.FormatHeldCall(*held)),
		}
	}
	return res, err
}

func (d *Voss) performView(ctx context.Context, op *babaOp, req contracts.ApiViewRequest) (contracts.ApiViewResponse, error) {
	slot := op.slot

	start := time.Now()
	vm, err := d.wakeLocked(ctx, slot)
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}

	route := req.Route
	if route == "" {
		route = "/"
	}

	view, err := askVMFor[contracts.BabaView](ctx, d, op, vm, func(id string) contracts.VossToVM {
		return contracts.VossToVM{
			Type:  "view",
			ID:    id,
			Route: route,
		}
	})
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}
	normalizeView(&view)
	slot.setTitle(view.Title)
	if view.Route == "" {
		view.Route = route
	}

	gen := 0
	if info, ok := d.babas.Get(slot.babaID); ok {
		gen = info.Gen
	}
	d.babas.SetRoute(slot.babaID, view.Route)
	if op.held() { // the agent was already told to come back, so this view does not count as read
		return contracts.ApiViewResponse{}, nil
	}

	read := d.cursors.Read(slot.babaID, view, gen, req.Full)
	notices := d.babas.DrainNotices()
	metrics := core.InspectViewMetrics(view)

	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:                  nowISO(),
		BabaID:              slot.babaID,
		Skill:               slot.skill,
		Actor:               contracts.AuditActorAgent,
		Kind:                contracts.AuditKindView,
		Route:               view.Route,
		Gen:                 gen,
		ViewBytes:           jsonByteLength(view),
		DiffBytes:           jsonByteLength(read),
		MaxFactBytes:        metrics.MaxFactBytes,
		MaxFactDepth:        metrics.MaxFactDepth,
		FactsHash:           metrics.FactsHash,
		UndocumentedActions: metrics.UndocumentedActions,
		FullRead:            req.Full,
		LatencyMs:           op.latencyMs(start),
	})

	return contracts.ApiViewResponse{
		BabaID:  slot.babaID,
		Skill:   slot.skill,
		Notices: notices,
		Result:  read,
		Waiting: d.heldFor(slot.babaID),
	}, nil
}

// PerformAct enforces --gen optimistic concurrency, runs act(action, payload), saves what changed, and shows it on every screen.
func (d *Voss) PerformAct(ctx context.Context, req contracts.ApiActRequest) (contracts.ApiActResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	slot, err := d.resolveBaba(ctx, req.BabaID, req.HomeDir)
	if err != nil {
		return contracts.ApiActResponse{}, err
	}

	notices := d.babas.DrainNotices()
	res, held, err := untilHeld(ctx, func(ctx context.Context, onHold func(contracts.HeldCall)) (contracts.ApiActResponse, error) {
		op, err := slot.beginOp(ctx, contracts.AuditActorAgent, onHold)
		if err != nil {
			return contracts.ApiActResponse{}, err
		}
		defer op.end()
		return d.performAct(ctx, op, req)
	}, func(res contracts.ApiActResponse, err error) {
		d.babas.NoteAnswered(slot.babaID, slot.skill, describeLateAct(req.Action, res, err))
	})
	if held == nil {
		res.Notices = notices
		return res, err
	}
	gen := req.Gen
	if info, ok := d.babas.Get(slot.babaID); ok {
		gen = info.Gen
	}
	return contracts.ApiActResponse{
		Status:  202,
		BabaID:  slot.babaID,
		Skill:   slot.skill,
		Gen:     gen,
		Waiting: held,
		Notices: notices,
	}, nil
}

// describeLateAct tells an agent how an act ended after it was told the act was waiting on the person.
func describeLateAct(action string, res contracts.ApiActResponse, err error) string {
	switch {
	case err != nil:
		return fmt.Sprintf("act %q did not finish: %v", action, err)
	case !res.OK:
		return fmt.Sprintf("act %q was refused: %s", action, res.Reason)
	case strings.TrimSpace(res.Summary) == "":
		return fmt.Sprintf("act %q finished (gen %d)", action, res.Gen)
	default:
		return fmt.Sprintf("act %q finished (gen %d): %s", action, res.Gen, res.Summary)
	}
}

func (d *Voss) performAct(ctx context.Context, op *babaOp, req contracts.ApiActRequest) (contracts.ApiActResponse, error) {
	slot := op.slot

	start := time.Now()
	vm, err := d.wakeLocked(ctx, slot)
	if err != nil {
		return contracts.ApiActResponse{}, err
	}

	currentGen := 0
	if info, ok := d.babas.Get(slot.babaID); ok {
		currentGen = info.Gen
	}

	genCheck := core.CheckGen(req.Gen, currentGen)

	if !genCheck.OK {
		route := req.Route
		if route == "" {
			route = "/"
		}
		latestView, viewErr := askVMFor[contracts.BabaView](ctx, d, op, vm, func(id string) contracts.VossToVM {
			return contracts.VossToVM{
				Type:  "view",
				ID:    id,
				Route: route,
			}
		})
		if viewErr != nil {
			return contracts.ApiActResponse{}, viewErr
		}
		normalizeView(&latestView)
		diff, _ := d.cursors.DiffAgainstCursor(slot.babaID, latestView)

		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:        nowISO(),
			BabaID:    slot.babaID,
			Skill:     slot.skill,
			Actor:     contracts.AuditActorAgent,
			Kind:      contracts.AuditKindAct,
			Action:    req.Action,
			Route:     route,
			GenBefore: req.Gen,
			GenAfter:  currentGen,
			Status:    409,
			Quiet:     false,
			LatencyMs: op.latencyMs(start),
		})

		viewCopy := latestView
		return contracts.ApiActResponse{
			OK:            false,
			Status:        409,
			BabaID:        slot.babaID,
			Skill:         slot.skill,
			ExpectedGen:   genCheck.ExpectedGen,
			CurrentGen:    genCheck.CurrentGen,
			Diff:          diff,
			ConflictView:  &viewCopy,
			JournalInvite: d.observeAgentAct(ctx, slot, req.Action, 409),
		}, nil
	}

	lookupRoute := req.Route
	if lookupRoute == "" {
		if info, ok := d.babas.Get(slot.babaID); ok && info.Route != "" {
			lookupRoute = info.Route
		} else {
			lookupRoute = "/"
		}
	}
	var offeredPtr *bool
	var actionHasParamsPtr *bool
	if cursor, ok := d.cursors.Get(slot.babaID, lookupRoute); ok {
		found := false
		hasParams := false
		for _, offered := range cursor.LastView.Actions {
			if offered.Name == req.Action {
				found = true
				hasParams = len(offered.Params) > 0
				break
			}
		}
		offeredPtr = &found
		if found {
			actionHasParamsPtr = &hasParams
		}
	}

	result, err := askVMFor[contracts.ActResult](ctx, d, op, vm, func(id string) contracts.VossToVM {
		return contracts.VossToVM{
			Type:    "act",
			ID:      id,
			Action:  req.Action,
			Payload: req.Payload,
			Route:   req.Route,
		}
	})
	if err != nil {
		return contracts.ApiActResponse{}, err
	}

	if op.held() { // the baba may have moved on while the person decided
		if info, ok := d.babas.Get(slot.babaID); ok {
			currentGen = info.Gen
		}
	}

	if !result.OK {
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:              nowISO(),
			BabaID:          slot.babaID,
			Skill:           slot.skill,
			Actor:           contracts.AuditActorAgent,
			Kind:            contracts.AuditKindAct,
			Action:          req.Action,
			Route:           lookupRoute,
			GenBefore:       currentGen,
			GenAfter:        currentGen,
			Status:          422,
			Quiet:           false,
			Offered:         offeredPtr,
			ActionHasParams: actionHasParamsPtr,
			Reason:          result.Reason,
			LatencyMs:       op.latencyMs(start),
		})

		return contracts.ApiActResponse{
			OK:            false,
			Status:        422,
			BabaID:        slot.babaID,
			Skill:         slot.skill,
			Gen:           currentGen,
			Reason:        result.Reason,
			JournalInvite: d.observeAgentAct(ctx, slot, req.Action, 422),
		}, nil
	}

	genAfter := currentGen
	if !result.Quiet {
		nextGen, advErr := d.babas.AdvanceGen(slot.babaID)
		if advErr != nil {
			return contracts.ApiActResponse{}, advErr
		}
		genAfter = nextGen
		slot.setChange(&contracts.BabaChange{By: contracts.AuditActorAgent, Action: req.Action, Summary: result.Summary, At: nowISO()})
		if saveErr := d.saveState(ctx, slot, vm, genAfter); saveErr != nil {
			return contracts.ApiActResponse{}, saveErr
		}
		d.emitStudioEvent(contracts.StudioEventBabasChanged, map[string]any{"babaId": slot.babaID})
	}

	targetRoute := result.Route
	if targetRoute == "" {
		targetRoute = req.Route
	}
	if targetRoute == "" {
		targetRoute = "/"
	}
	d.babas.SetRoute(slot.babaID, targetRoute)

	updatedView, err := askVMFor[contracts.BabaView](ctx, d, op, vm, func(id string) contracts.VossToVM {
		return contracts.VossToVM{
			Type:  "view",
			ID:    id,
			Route: targetRoute,
		}
	})
	if err != nil {
		return contracts.ApiActResponse{}, err
	}
	normalizeView(&updatedView)
	slot.setTitle(updatedView.Title)
	if updatedView.Route == "" {
		updatedView.Route = targetRoute
	}

	var read contracts.ViewReadResult
	if !op.held() { // an agent that was told to come back has not seen this view
		read = d.cursors.Read(slot.babaID, updatedView, genAfter, false)
	}
	updatedViewBytes := jsonByteLength(updatedView)
	updatedDiffBytes := 0
	if read.Kind == contracts.ViewReadKindDiff {
		updatedDiffBytes = jsonByteLength(read)
	}
	emptyDiff := !result.Quiet && read.Kind == contracts.ViewReadKindUnchanged
	emptySummary := strings.TrimSpace(result.Summary) == ""

	_ = d.appendAudit(ctx, contracts.AuditEvent{
		TS:              nowISO(),
		BabaID:          slot.babaID,
		Skill:           slot.skill,
		Actor:           contracts.AuditActorAgent,
		Kind:            contracts.AuditKindAct,
		Action:          req.Action,
		Route:           targetRoute,
		GenBefore:       currentGen,
		GenAfter:        genAfter,
		Status:          200,
		Quiet:           result.Quiet,
		Offered:         offeredPtr,
		ActionHasParams: actionHasParamsPtr,
		EmptySummary:    emptySummary,
		EmptyDiff:       emptyDiff,
		ViewBytes:       updatedViewBytes,
		DiffBytes:       updatedDiffBytes,
		LatencyMs:       op.latencyMs(start),
	})
	d.observeAgentAct(ctx, slot, req.Action, 200)

	d.showOnScreens(slot, genAfter, updatedView, nil)

	readCopy := read
	return contracts.ApiActResponse{
		OK:      true,
		Status:  200,
		BabaID:  slot.babaID,
		Skill:   slot.skill,
		Gen:     genAfter,
		Quiet:   result.Quiet,
		Route:   result.Route,
		Summary: result.Summary,
		View:    &readCopy,
	}, nil
}

// PerformBatch executes a sequence of view and act steps, halting on first refusal, conflict, or error.
func (d *Voss) PerformBatch(ctx context.Context, req contracts.ApiBatchRequest) contracts.ApiBatchResponse {
	if ctx == nil {
		ctx = context.Background()
	}

	results := make([]contracts.ApiBatchStepResult, 0, len(req.Steps))
	allNotices := make([]contracts.BabaNotice, 0)
	expectedGenByBaba := make(map[string]int)

	if req.StartGen != nil && len(req.Steps) > 0 {
		firstTarget := req.Steps[0].BabaID
		if slot, resolveErr := d.resolveBaba(ctx, firstTarget, req.HomeDir); resolveErr == nil {
			firstTarget = slot.babaID
		}
		expectedGenByBaba[firstTarget] = *req.StartGen
	}

	ok := true

	for i, step := range req.Steps {
		targetID := step.BabaID
		if slot, resolveErr := d.resolveBaba(ctx, step.BabaID, req.HomeDir); resolveErr == nil {
			targetID = slot.babaID
		}

		if step.Kind == "view" {
			res, err := d.PerformView(ctx, contracts.ApiViewRequest{
				BabaID:  targetID,
				Route:   step.Route,
				Full:    step.Full,
				HomeDir: req.HomeDir,
			})
			if err != nil {
				ok = false
				shape := errorShape(err)
				results = append(results, contracts.ApiBatchStepResult{
					Index:  i,
					Step:   step,
					OK:     false,
					Status: errorStatus(shape),
					Error:  &shape,
				})
				break
			}
			allNotices = append(allNotices, res.Notices...)
			expectedGenByBaba[res.BabaID] = res.Result.Gen
			genVal := res.Result.Gen
			viewVal := res.Result
			results = append(results, contracts.ApiBatchStepResult{
				Index:  i,
				Step:   step,
				OK:     true,
				Status: 200,
				Gen:    &genVal,
				View:   &viewVal,
			})
			continue
		}

		expectedGen, hasExpected := expectedGenByBaba[targetID]
		if !hasExpected {
			if req.StartGen != nil {
				expectedGen = *req.StartGen
			} else {
				expectedGen = d.genOf(ctx, targetID)
			}
		}

		res, err := d.PerformAct(ctx, contracts.ApiActRequest{
			BabaID:  targetID,
			Action:  step.Action,
			Payload: step.Payload,
			Gen:     expectedGen,
			Route:   step.Route,
			HomeDir: req.HomeDir,
		})
		if err != nil {
			ok = false
			shape := errorShape(err)
			results = append(results, contracts.ApiBatchStepResult{
				Index:  i,
				Step:   step,
				OK:     false,
				Status: errorStatus(shape),
				Error:  &shape,
			})
			break
		}
		allNotices = append(allNotices, res.Notices...)
		actCopy := res

		if res.OK {
			expectedGenByBaba[res.BabaID] = res.Gen
			genVal := res.Gen
			results = append(results, contracts.ApiBatchStepResult{
				Index:  i,
				Step:   step,
				OK:     true,
				Status: 200,
				Gen:    &genVal,
				Act:    &actCopy,
			})
		} else {
			ok = false
			genVal := res.Gen
			if res.Status == 409 {
				genVal = res.CurrentGen
			}
			results = append(results, contracts.ApiBatchStepResult{
				Index:  i,
				Step:   step,
				OK:     false,
				Status: res.Status,
				Gen:    &genVal,
				Act:    &actCopy,
			})
			break
		}
	}

	return contracts.ApiBatchResponse{
		OK:      ok,
		Notices: allNotices,
		Results: results,
	}
}

// genOf is a baba's current gen, from the voss or, while it sleeps, from its folder.
func (d *Voss) genOf(ctx context.Context, babaID string) int {
	if info, ok := d.babas.Get(babaID); ok && info.Status != contracts.BabaAsleep {
		return info.Gen
	}
	if saved, err := d.saves.Load(ctx, babaID); err == nil && saved != nil {
		return saved.Gen
	}
	return 0
}
