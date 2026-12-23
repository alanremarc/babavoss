// Views: what a baba shows, to whoever asks.
package voss

import (
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// view asks a baba for its view at route. Its title is what the baba is about from now on.
func (v *Voss) view(ctx context.Context, op *operation, vm contracts.VM, route string) (contracts.BabaView, time.Time, error) {
	view, at, err := v.askView(ctx, op, vm, route)
	if err == nil {
		op.baba.setTitle(view.Title)
	}
	return view, at, err
}

// viewForAgent answers an agent with a view, or with what changed in it since the agent's last read.
func (v *Voss) viewForAgent(ctx context.Context, req contracts.ApiViewRequest) (contracts.ApiViewResponse, error) {
	baba, err := v.findBaba(ctx, req.BabaID, req.HomeDir)
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}
	res, held, err := operate(ctx, baba, contracts.AuditActorAgent, func(ctx context.Context, op *operation) (contracts.ApiViewResponse, error) {
		return v.readForAgent(ctx, op, req)
	}, func(_ contracts.ApiViewResponse, err error) {
		text := "the view that waited on the person can be read now"
		if err != nil {
			text = "the view that waited on the person failed: " + err.Error()
		}
		v.babas.NoteAnswered(baba.id, baba.skill, text)
	})
	if held != nil {
		return contracts.ApiViewResponse{}, contracts.HostErrorShape{
			Code:    contracts.E_WAITING,
			Message: fmt.Sprintf("view of %s: %s", baba.id, core.FormatHeldCall(*held)),
		}
	}
	return res, err
}

func (v *Voss) readForAgent(ctx context.Context, op *operation, req contracts.ApiViewRequest) (contracts.ApiViewResponse, error) {
	baba := op.baba
	vm, err := v.wake(ctx, baba)
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}
	view, at, err := v.view(ctx, op, vm, req.Route)
	if err != nil {
		return contracts.ApiViewResponse{}, err
	}
	gen := v.gen(baba.id)
	v.babas.SetRoute(baba.id, view.Route)
	if op.held() { // the agent was already told to come back, so this view does not count as read
		return contracts.ApiViewResponse{}, nil
	}

	read := v.cursors.Read(baba.id, view, gen, req.Full)
	metrics := core.InspectViewMetrics(view)
	v.record(ctx, baba, contracts.AuditEvent{
		TS:                  iso(at),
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
		LatencyMs:           op.latencyMs(),
	})
	return contracts.ApiViewResponse{
		BabaID:  baba.id,
		Skill:   baba.skill,
		Notices: v.babas.DrainNotices(),
		Result:  read,
		Waiting: v.held.of(baba.id),
	}, nil
}

// viewForScreen answers a screen with a view.
func (v *Voss) viewForScreen(ctx context.Context, op *operation, s *screen, msg contracts.ScreenToVoss) {
	baba := op.baba
	fail := func(err error) {
		v.logf("the person's view of %s failed: %v", baba.id, err)
		s.refuse(msg.ID, programFailure(err))
	}
	vm, err := v.wake(ctx, baba)
	if err != nil {
		fail(err)
		return
	}
	gen, route := v.gen(baba.id), cmp.Or(msg.Route, "/")
	v.babas.SetRoute(baba.id, route)
	view, _, err := v.view(ctx, op, vm, route)
	if err != nil {
		fail(err)
		return
	}
	s.send(contracts.VossToScreen{Type: "view_result", ID: msg.ID, Gen: gen, View: &view})
}

// showBlueprintChange shows a baba again on its screens after its program heard that blueprint state changed. The change
// reached the program first, so the view already knows it.
func (v *Voss) showBlueprintChange(ctx context.Context, vm contracts.VM, babaID string) {
	baba := v.liveBaba(babaID)
	if baba == nil || len(baba.openScreens()) == 0 {
		return
	}
	op, err := baba.begin(ctx, contracts.AuditActorSystem, func(contracts.HeldCall) {})
	if err != nil {
		return
	}
	defer op.end()
	info, _ := v.babas.Get(babaID)
	if v.vmOf(baba) != vm {
		return
	}
	if view, _, err := v.view(ctx, op, vm, info.Route); err == nil {
		v.showOnScreens(baba, info.Gen, view, nil)
	}
}

func jsonByteLength(value any) int {
	raw, err := json.Marshal(value)
	if err != nil {
		return 0
	}
	return len(raw)
}
