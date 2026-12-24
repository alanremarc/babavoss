// What the audit log keeps: one event per view, action, host call, and change of a baba's status.
package contracts

import "encoding/json"

// AuditActor identifies who initiated an audited action.
type AuditActor string

const (
	AuditActorAgent  AuditActor = "agent"
	AuditActorPerson AuditActor = "person"
	AuditActorSystem AuditActor = "system"
)

// AuditEventKind discriminates the four audit event shapes.
type AuditEventKind string

const (
	AuditKindView AuditEventKind = "view"
	AuditKindAct  AuditEventKind = "act"
	AuditKindCall AuditEventKind = "call"
	AuditKindBaba AuditEventKind = "baba"
)

// AuditEvent is the tagged union of view, act, call, and baba audit events.
type AuditEvent struct {
	// TS is when it happened. For a view, an action, and the start of a run, it is the very time the firmware was given.
	TS      string         `json:"ts"`
	BabaID  string         `json:"babaId"`
	Tool    string         `json:"tool"`
	Actor   AuditActor     `json:"actor"`
	Folder  string         `json:"folder,omitempty"`
	Version string         `json:"version,omitempty"`
	Kind    AuditEventKind `json:"kind"`

	// View fields (Kind == AuditKindView; ViewBytes/DiffBytes/Route also optional on AuditKindAct)
	Route               string `json:"route,omitempty"`
	Gen                 int    `json:"gen,omitempty"`
	ViewBytes           int    `json:"viewBytes,omitempty"`
	DiffBytes           int    `json:"diffBytes,omitempty"`
	MaxFactBytes        int    `json:"maxFactBytes,omitempty"`
	MaxFactDepth        int    `json:"maxFactDepth,omitempty"`
	FactsHash           string `json:"factsHash,omitempty"`
	UndocumentedActions int    `json:"undocumentedActions,omitempty"`
	FullRead            bool   `json:"fullRead,omitempty"`

	// Act fields (Kind == AuditKindAct)
	Action          string `json:"action,omitempty"`
	GenBefore       int    `json:"genBefore,omitempty"`
	GenAfter        int    `json:"genAfter,omitempty"`
	Status          int    `json:"status,omitempty"`
	Quiet           bool   `json:"quiet,omitempty"`
	Offered         *bool  `json:"offered,omitempty"`
	ActionHasParams *bool  `json:"actionHasParams,omitempty"`
	EmptySummary    bool   `json:"emptySummary,omitempty"`
	EmptyDiff       bool   `json:"emptyDiff,omitempty"`

	// Host call fields (Kind == AuditKindCall). Action and Route name the act or view that caused the call.
	Call        HostCallName `json:"call,omitempty"`
	Label       string       `json:"label,omitempty"`
	CallKind    CallKind     `json:"callKind,omitempty"`
	Unnamed     bool         `json:"unnamed,omitempty"` // the firmware does not name this call
	Target      string       `json:"target,omitempty"`
	Outcome     CallOutcome  `json:"outcome,omitempty"`
	Code        ErrorCode    `json:"code,omitempty"`
	ExitCode    *int         `json:"exitCode,omitempty"`
	HTTPStatus  int          `json:"httpStatus,omitempty"`
	ResultBytes int          `json:"resultBytes,omitempty"`
	WaitMs      float64      `json:"waitMs,omitempty"`

	// Baba fields (Kind == AuditKindBaba)
	From BabaStatus `json:"from,omitempty"`
	To   BabaStatus `json:"to,omitempty"`
	Seed string     `json:"seed,omitempty"` // of the run that starts here
	// Other is the baba at the other end of a fork.
	Other *ForkedBaba `json:"other,omitempty"`

	// Shared fields (act, call, and baba: Reason; view, act, and call: LatencyMs)
	Reason    string  `json:"reason,omitempty"`
	LatencyMs float64 `json:"latencyMs,omitempty"`
}

// ForkedBaba names one of the two babas of a fork, and the gen of the state both have.
type ForkedBaba struct {
	BabaID string `json:"babaId"`
	Name   string `json:"name"`
	Gen    int    `json:"gen"`
}

// auditHead is what every kind of event starts with.
type auditHead struct {
	TS      string         `json:"ts"`
	BabaID  string         `json:"babaId"`
	Tool    string         `json:"tool"`
	Actor   AuditActor     `json:"actor"`
	Folder  string         `json:"folder,omitempty"`
	Version string         `json:"version,omitempty"`
	Kind    AuditEventKind `json:"kind"`
}

// MarshalJSON emits the exact field set for each AuditEvent kind, preserving zero values.
func (e AuditEvent) MarshalJSON() ([]byte, error) {
	head := auditHead{
		TS: e.TS, BabaID: e.BabaID, Tool: e.Tool, Actor: e.Actor,
		Folder: e.Folder, Version: e.Version, Kind: e.Kind,
	}
	switch e.Kind {
	case AuditKindView:
		return json.Marshal(struct {
			auditHead
			Route               string  `json:"route"`
			Gen                 int     `json:"gen"`
			ViewBytes           int     `json:"viewBytes"`
			DiffBytes           int     `json:"diffBytes"`
			MaxFactBytes        int     `json:"maxFactBytes,omitempty"`
			MaxFactDepth        int     `json:"maxFactDepth,omitempty"`
			FactsHash           string  `json:"factsHash,omitempty"`
			UndocumentedActions int     `json:"undocumentedActions,omitempty"`
			FullRead            bool    `json:"fullRead,omitempty"`
			LatencyMs           float64 `json:"latencyMs"`
		}{
			auditHead: head,
			Route:     e.Route, Gen: e.Gen, ViewBytes: e.ViewBytes, DiffBytes: e.DiffBytes,
			MaxFactBytes: e.MaxFactBytes, MaxFactDepth: e.MaxFactDepth, FactsHash: e.FactsHash,
			UndocumentedActions: e.UndocumentedActions, FullRead: e.FullRead, LatencyMs: e.LatencyMs,
		})
	case AuditKindAct:
		return json.Marshal(struct {
			auditHead
			Action          string  `json:"action"`
			Route           string  `json:"route,omitempty"`
			GenBefore       int     `json:"genBefore"`
			GenAfter        int     `json:"genAfter"`
			Status          int     `json:"status"`
			Quiet           bool    `json:"quiet"`
			Offered         *bool   `json:"offered,omitempty"`
			ActionHasParams *bool   `json:"actionHasParams,omitempty"`
			EmptySummary    bool    `json:"emptySummary,omitempty"`
			EmptyDiff       bool    `json:"emptyDiff,omitempty"`
			ViewBytes       int     `json:"viewBytes,omitempty"`
			DiffBytes       int     `json:"diffBytes,omitempty"`
			Reason          string  `json:"reason,omitempty"`
			LatencyMs       float64 `json:"latencyMs"`
		}{
			auditHead: head,
			Action:    e.Action, Route: e.Route, GenBefore: e.GenBefore, GenAfter: e.GenAfter,
			Status: e.Status, Quiet: e.Quiet, Offered: e.Offered, ActionHasParams: e.ActionHasParams,
			EmptySummary: e.EmptySummary, EmptyDiff: e.EmptyDiff, ViewBytes: e.ViewBytes, DiffBytes: e.DiffBytes,
			Reason: e.Reason, LatencyMs: e.LatencyMs,
		})
	case AuditKindCall:
		return json.Marshal(struct {
			auditHead
			Call        HostCallName `json:"call"`
			Label       string       `json:"label,omitempty"`
			CallKind    CallKind     `json:"callKind,omitempty"`
			Unnamed     bool         `json:"unnamed,omitempty"`
			Target      string       `json:"target"`
			Action      string       `json:"action,omitempty"`
			Route       string       `json:"route,omitempty"`
			Outcome     CallOutcome  `json:"outcome"`
			Code        ErrorCode    `json:"code,omitempty"`
			ExitCode    *int         `json:"exitCode,omitempty"`
			HTTPStatus  int          `json:"httpStatus,omitempty"`
			ResultBytes int          `json:"resultBytes"`
			Reason      string       `json:"reason,omitempty"`
			WaitMs      float64      `json:"waitMs,omitempty"`
			LatencyMs   float64      `json:"latencyMs"`
		}{
			auditHead: head,
			Call:      e.Call, Label: e.Label, CallKind: e.CallKind, Unnamed: e.Unnamed, Target: e.Target,
			Action: e.Action, Route: e.Route, Outcome: e.Outcome, Code: e.Code, ExitCode: e.ExitCode,
			HTTPStatus: e.HTTPStatus, ResultBytes: e.ResultBytes, Reason: e.Reason,
			WaitMs: e.WaitMs, LatencyMs: e.LatencyMs,
		})
	case AuditKindBaba:
		return json.Marshal(struct {
			auditHead
			From   BabaStatus  `json:"from"`
			To     BabaStatus  `json:"to"`
			Reason string      `json:"reason"`
			Seed   string      `json:"seed,omitempty"`
			Other  *ForkedBaba `json:"other,omitempty"`
		}{
			auditHead: head,
			From:      e.From, To: e.To, Reason: e.Reason, Seed: e.Seed, Other: e.Other,
		})
	default:
		type alias AuditEvent
		return json.Marshal(alias(e))
	}
}
