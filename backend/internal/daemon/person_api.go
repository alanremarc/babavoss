// Person-side HTTP endpoints (/__api/person/*) giving out-of-browser followers, such as the MCP adapter, the same view/act/push semantics as a browser tab.
package daemon

import (
	"context"
	"fmt"
	"math"
	"net/http"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const (
	personWaitDefault = 20 * time.Second
	personWaitMax     = 25 * time.Second
	// Restores, resets and reloads move gen without a follower push, so waits also recheck gen on a slow tick.
	personWaitRecheck = time.Second
	auditViaMCP       = "mcp"
)

func (d *Daemon) handlePersonAPI(w http.ResponseWriter, r *http.Request, op string) {
	switch op {
	case "view":
		servePersonOp(d, w, r, d.PerformPersonView)
	case "act":
		servePersonOp(d, w, r, d.PerformPersonAct)
	case "wait":
		servePersonOp(d, w, r, d.PerformPersonWait)
	default:
		writeJSON(w, http.StatusNotFound, apiErrorBody(contracts.E_NOT_FOUND, fmt.Sprintf("unknown api route %s", r.URL.Path)))
	}
}

func servePersonOp[Req, Res any](d *Daemon, w http.ResponseWriter, r *http.Request, op func(context.Context, Req) (Res, error)) {
	var body Req
	if err := decodeJSONBody(r, &body); err != nil {
		d.writeInternalError(w, r, err)
		return
	}
	res, err := op(r.Context(), body)
	if err != nil {
		d.writeInternalError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, res)
}

func (d *Daemon) currentGen(pageID string) int {
	if snap, ok := d.pages.Get(pageID); ok {
		return snap.Gen
	}
	return 0
}

// readPersonViewLocked reads a full view from the leader. The caller holds the slot, so gen and seq match the view.
func (d *Daemon) readPersonViewLocked(ctx context.Context, slot *pageRuntimeSlot, leader *connectedClient, route string) (contracts.ViewSnapshot, error) {
	if route == "" {
		route = "/"
	}
	view, err := callClient[contracts.ViewSnapshot](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{Type: "vm_view", ID: id, Route: route}
	})
	if err != nil {
		return contracts.ViewSnapshot{}, err
	}
	normalizeViewSnapshot(&view)
	slot.setTitle(view.Title)
	if view.Route == "" {
		view.Route = route
	}
	return view, nil
}

// PerformPersonView reads a page as a person would, leaving the agent's diff cursors and pending notices untouched.
func (d *Daemon) PerformPersonView(ctx context.Context, req contracts.ApiPersonViewRequest) (contracts.ApiPersonViewResponse, error) {
	slot, skill, err := d.resolveSlotForExistingOrSaved(ctx, req.PageID, req.ProjectDir)
	if err != nil {
		return contracts.ApiPersonViewResponse{}, err
	}
	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiPersonViewResponse{}, err
	}
	defer slot.release()

	leader, err := d.ensureLeaderForOp(ctx, slot, skill)
	if err != nil {
		return contracts.ApiPersonViewResponse{}, err
	}
	view, err := d.readPersonViewLocked(ctx, slot, leader, req.Route)
	if err != nil {
		return contracts.ApiPersonViewResponse{}, err
	}
	seq, _ := slot.viewPosition()

	return contracts.ApiPersonViewResponse{
		PageID: slot.pageID,
		Skill:  slot.skill,
		Gen:    d.currentGen(slot.pageID),
		Seq:    seq,
		View:   view,
	}, nil
}

// PerformPersonAct runs a person's gesture: no gen check, audited as the person, checkpointed and pushed like a tab's.
func (d *Daemon) PerformPersonAct(ctx context.Context, req contracts.ApiPersonActRequest) (contracts.ApiPersonActResponse, error) {
	slot, skill, err := d.resolveSlotForExistingOrSaved(ctx, req.PageID, req.ProjectDir)
	if err != nil {
		return contracts.ApiPersonActResponse{}, err
	}
	if err := slot.acquire(ctx); err != nil {
		return contracts.ApiPersonActResponse{}, err
	}
	defer slot.release()

	// Once the act starts, a caller hanging up must not leave it applied but neither checkpointed nor audited.
	ctx = context.WithoutCancel(ctx)

	start := time.Now()
	leader, err := d.ensureLeaderForOp(ctx, slot, skill)
	if err != nil {
		return contracts.ApiPersonActResponse{}, err
	}

	genBefore := d.currentGen(slot.pageID)
	result, err := callClient[contracts.ActResult](ctx, d, leader, func(id string) contracts.RpcDaemonToClient {
		return contracts.RpcDaemonToClient{Type: "vm_act", ID: id, Handle: req.Handle, Payload: req.Payload}
	})
	if err != nil {
		return contracts.ApiPersonActResponse{}, err
	}

	audit := func(status, genAfter int) {
		_ = d.appendAudit(ctx, contracts.AuditEvent{
			TS:        nowISO(),
			PageID:    slot.pageID,
			Skill:     slot.skill,
			Actor:     contracts.AuditActorPerson,
			Kind:      contracts.AuditKindAct,
			Via:       auditViaMCP,
			Handle:    req.Handle,
			GenBefore: genBefore,
			GenAfter:  genAfter,
			Status:    status,
			Quiet:     result.Quiet,
			Reason:    result.Reason,
			LatencyMs: math.Round(float64(time.Since(start).Milliseconds())),
		})
	}
	response := contracts.ApiPersonActResponse{PageID: slot.pageID, Skill: slot.skill, Gen: genBefore, Result: result}

	if !result.OK {
		audit(http.StatusUnprocessableEntity, genBefore)
		response.Seq, _ = slot.viewPosition()
		return response, nil
	}

	if !result.Quiet {
		next, err := d.pages.AdvanceGen(slot.pageID)
		if err != nil {
			return contracts.ApiPersonActResponse{}, err
		}
		response.Gen = next
		audit(http.StatusOK, next)
		if err := d.persistCheckpoint(ctx, slot, leader, next); err != nil {
			return contracts.ApiPersonActResponse{}, err
		}
		d.emitStudioEvent(contracts.StudioEventPagesChanged, map[string]any{"pageId": slot.pageID})
	} else {
		audit(http.StatusOK, genBefore)
	}

	route := result.Route
	if route == "" {
		route = req.Route
	}
	view, err := d.readPersonViewLocked(ctx, slot, leader, route)
	if err != nil {
		return contracts.ApiPersonActResponse{}, err
	}
	d.pages.SetRoute(slot.pageID, view.Route)
	d.pushViewToFollowers(slot, response.Gen, view, "")
	response.Seq, _ = slot.viewPosition()
	response.View = &view
	return response, nil
}

// PerformPersonWait blocks until the page moves past (gen, seq), then returns its new view; it stands in for view_push.
func (d *Daemon) PerformPersonWait(ctx context.Context, req contracts.ApiPersonWaitRequest) (contracts.ApiPersonWaitResponse, error) {
	slot, _, err := d.resolveSlotForExistingOrSaved(ctx, req.PageID, req.ProjectDir)
	if err != nil {
		return contracts.ApiPersonWaitResponse{}, err
	}

	timeout := personWaitDefault
	if req.TimeoutMs > 0 {
		timeout = min(time.Duration(req.TimeoutMs)*time.Millisecond, personWaitMax)
	}
	deadline := time.NewTimer(timeout)
	defer deadline.Stop()
	recheck := time.NewTicker(personWaitRecheck)
	defer recheck.Stop()

	for {
		seq, changed := slot.viewPosition()
		gen := d.currentGen(slot.pageID)
		if seq != req.Seq || gen != req.Gen {
			res, err := d.PerformPersonView(ctx, contracts.ApiPersonViewRequest{
				PageID: req.PageID, Route: req.Route, ProjectDir: req.ProjectDir,
			})
			if err != nil {
				return contracts.ApiPersonWaitResponse{}, err
			}
			return contracts.ApiPersonWaitResponse{
				Changed: true, PageID: res.PageID, Skill: res.Skill, Gen: res.Gen, Seq: res.Seq, View: &res.View,
			}, nil
		}

		select {
		case <-changed:
		case <-recheck.C:
			// Deleting a page replaces its slot, so follow the current one.
			if current := d.getSlot(slot.pageID); current != nil {
				slot = current
			}
		case <-deadline.C:
			return contracts.ApiPersonWaitResponse{PageID: slot.pageID, Skill: slot.skill, Gen: gen, Seq: seq}, nil
		case <-d.closingCh:
			return contracts.ApiPersonWaitResponse{}, fmt.Errorf("babastudio is shutting down")
		case <-ctx.Done():
			return contracts.ApiPersonWaitResponse{}, ctx.Err()
		}
	}
}
