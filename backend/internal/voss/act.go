// Actions: what an operator does to a baba. Whoever acts, the same path runs it, saves it, records it, and shows it.
package voss

import (
	"cmp"
	"context"
	"fmt"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// actRequest is an action somebody takes on a baba. route is where they are, or "".
type actRequest struct {
	action  string
	payload any
	route   string
}

// actOutcome is how an action ended. view and read are only set when it was accepted.
type actOutcome struct {
	gen    int
	result contracts.ActResult
	view   contracts.BabaView
	read   contracts.ViewReadResult // what is new to the agent that acted
	invite bool                     // the refusal is one too many: time to ask the agent why
}

// unsavedError is a change that was accepted and could not be saved.
type unsavedError struct{ error }

func (e unsavedError) Unwrap() error { return e.error }

// act runs an action, saves what it changed, records it, and shows it on every screen except the one that acted.
func (v *Voss) act(ctx context.Context, op *operation, vm contracts.VM, req actRequest, from *screen) (actOutcome, error) {
	baba, byAgent := op.baba, op.actor == contracts.AuditActorAgent
	line := contracts.AuditEvent{Actor: op.actor, Kind: contracts.AuditKindAct, Action: req.action}
	if byAgent {
		line.Route = req.route
		if line.Route == "" {
			info, _ := v.babas.Get(baba.id)
			line.Route = cmp.Or(info.Route, "/")
		}
		line.Offered, line.ActionHasParams = v.offered(baba.id, line.Route, req.action)
	}

	gen := v.gen(baba.id)
	result, at, err := v.askAct(ctx, op, vm, req)
	if err != nil {
		return actOutcome{}, err
	}
	if op.held() { // the baba may have moved on while the person decided
		gen = v.gen(baba.id)
	}
	line.TS, line.GenBefore, line.GenAfter = iso(at), gen, gen

	if !result.OK {
		line.Status, line.Reason, line.LatencyMs = 422, result.Reason, op.latencyMs()
		v.record(ctx, baba, line)
		out := actOutcome{gen: gen, result: result}
		if byAgent {
			out.invite = v.observeAgentAct(ctx, baba, req.action, 422)
		}
		return out, nil
	}

	baba.learn(func(known *facts) { known.onlyHot = true })
	if !result.Quiet {
		change := contracts.BabaChange{By: op.actor, Action: req.action, Summary: result.Summary, At: nowISO()}
		if gen, err = v.saveChange(ctx, baba, vm, change); err != nil {
			return actOutcome{}, unsavedError{err}
		}
		v.tellBabaChanged(baba.id)
	}

	route := cmp.Or(result.Route, req.route, "/")
	v.babas.SetRoute(baba.id, route)
	view, _, err := v.view(ctx, op, vm, route)
	if err != nil {
		return actOutcome{}, err
	}
	out := actOutcome{gen: gen, result: result, view: view}

	line.GenAfter, line.Status, line.Quiet = gen, 200, result.Quiet
	if byAgent {
		if !op.held() { // an agent that was told to come back has not seen this view
			out.read = v.cursors.Read(baba.id, view, gen, false)
		}
		line.Route = route
		line.EmptySummary = strings.TrimSpace(result.Summary) == ""
		line.EmptyDiff = !result.Quiet && out.read.Kind == contracts.ViewReadKindUnchanged
		line.ViewBytes = jsonByteLength(view)
		if out.read.Kind == contracts.ViewReadKindDiff {
			line.DiffBytes = jsonByteLength(out.read)
		}
		v.observeAgentAct(ctx, baba, req.action, 200)
	}
	line.LatencyMs = op.latencyMs()
	v.record(ctx, baba, line)
	v.showOnScreens(baba, gen, view, from)
	return out, nil
}

// offered says whether the view an agent last read at route offered an action, and with parameters. It says nothing
// when the agent read none.
func (v *Voss) offered(babaID, route, action string) (offered, hasParams *bool) {
	cursor, ok := v.cursors.Get(babaID, route)
	if !ok {
		return nil, nil
	}
	found := false
	for _, one := range cursor.LastView.Actions {
		if one.Name == action {
			found = true
			params := len(one.Params) > 0
			hasParams = &params
			break
		}
	}
	return &found, hasParams
}

// actForAgent runs an action for an agent, which names the gen it knows. When a host call waits for the person, it
// answers 202 and the action goes on.
func (v *Voss) actForAgent(ctx context.Context, req contracts.ApiActRequest) (contracts.ApiActResponse, error) {
	baba, err := v.findBaba(ctx, req.BabaID, req.HomeDir)
	if err != nil {
		return contracts.ApiActResponse{}, err
	}
	notices := v.babas.DrainNotices()
	res, held, err := operate(ctx, baba, contracts.AuditActorAgent, func(ctx context.Context, op *operation) (contracts.ApiActResponse, error) {
		return v.actAtGen(ctx, op, req)
	}, func(res contracts.ApiActResponse, err error) {
		v.babas.NoteAnswered(baba.id, baba.skill, describeLateAct(req.Action, res, err))
	})
	if held != nil {
		gen := req.Gen
		if info, ok := v.babas.Get(baba.id); ok {
			gen = info.Gen
		}
		res = contracts.ApiActResponse{Status: 202, BabaID: baba.id, Skill: baba.skill, Gen: gen, Waiting: held}
	}
	res.Notices = notices
	return res, err
}

// actAtGen runs an agent's action if the baba is still at the gen the agent knows. Otherwise it answers 409 with what
// changed, and the action never runs.
func (v *Voss) actAtGen(ctx context.Context, op *operation, req contracts.ApiActRequest) (contracts.ApiActResponse, error) {
	baba := op.baba
	vm, err := v.wake(ctx, baba)
	if err != nil {
		return contracts.ApiActResponse{}, err
	}
	res := contracts.ApiActResponse{BabaID: baba.id, Skill: baba.skill}

	if check := core.CheckGen(req.Gen, v.gen(baba.id)); !check.OK {
		view, at, err := v.askView(ctx, op, vm, req.Route)
		if err != nil {
			return contracts.ApiActResponse{}, err
		}
		v.record(ctx, baba, contracts.AuditEvent{
			TS:        iso(at), // the program was only asked for its view
			Actor:     op.actor,
			Kind:      contracts.AuditKindAct,
			Action:    req.Action,
			Route:     cmp.Or(req.Route, "/"),
			GenBefore: check.ExpectedGen,
			GenAfter:  check.CurrentGen,
			Status:    409,
			LatencyMs: op.latencyMs(),
		})
		res.Status, res.ExpectedGen, res.CurrentGen = 409, check.ExpectedGen, check.CurrentGen
		res.Diff, _ = v.cursors.DiffAgainstCursor(baba.id, view)
		res.ConflictView = &view
		res.JournalInvite = v.observeAgentAct(ctx, baba, req.Action, 409)
		return res, nil
	}

	out, err := v.act(ctx, op, vm, actRequest{action: req.Action, payload: req.Payload, route: req.Route}, nil)
	if err != nil {
		return contracts.ApiActResponse{}, err
	}
	res.Gen = out.gen
	if !out.result.OK {
		res.Status, res.Reason, res.JournalInvite = 422, out.result.Reason, out.invite
		return res, nil
	}
	res.OK, res.Status, res.Quiet = true, 200, out.result.Quiet
	res.Route, res.Summary, res.View = out.result.Route, out.result.Summary, &out.read
	return res, nil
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

// actForScreen runs an action for a person. Their screen always shows the newest view, so they name no gen.
func (v *Voss) actForScreen(ctx context.Context, op *operation, s *screen, msg contracts.ScreenToVoss) {
	vm, err := v.wake(ctx, op.baba)
	var out actOutcome
	if err == nil {
		out, err = v.act(ctx, op, vm, actRequest{action: msg.Action, payload: msg.Payload, route: msg.Route}, s)
	}
	if err != nil {
		v.logf("the person's action %s on %s failed: %v", msg.Action, op.baba.id, err)
		s.refuse(msg.ID, actFailure(err))
		return
	}
	frame := contracts.VossToScreen{Type: "act_result", ID: msg.ID, Gen: out.gen, Result: &out.result}
	if out.result.OK {
		frame.View = &out.view
	}
	s.send(frame)
}
