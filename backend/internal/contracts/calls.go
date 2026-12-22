// Host call contracts: the label an author gives a call, what caused it, and the person's control over it.
package contracts

import (
	"context"
	"time"
)

// CallKind says what a host call does to the world, in the author's judgement.
type CallKind string

const (
	CallKindRead   CallKind = "read"
	CallKindChange CallKind = "change"
	CallKindSend   CallKind = "send"
	CallKindRun    CallKind = "run"
)

// CallKinds lists the four kinds in display order.
var CallKinds = []CallKind{CallKindRead, CallKindChange, CallKindSend, CallKindRun}

// CallLabel is the optional part of every host.* params object that a task author writes for the person.
type CallLabel struct {
	Label     string   `json:"label,omitempty"`
	Kind      CallKind `json:"kind,omitempty"`
	Sensitive bool     `json:"sensitive,omitempty"`
}

// CallOutcome is how a host call ended.
type CallOutcome string

const (
	CallOK       CallOutcome = "ok"
	CallFailed   CallOutcome = "failed"
	CallDeclined CallOutcome = "declined"
	CallOff      CallOutcome = "off"
)

// CallControl is what the person wants to happen before a call runs.
type CallControl string

const (
	CallAuto       CallControl = "auto"
	CallAsk        CallControl = "ask"
	CallControlOff CallControl = "off"
)

// CallRule holds the two independent values of one control. Agent governs calls an agent caused;
// Person governs every other call, including those whose cause is not known.
type CallRule struct {
	Person CallControl `json:"person,omitempty"`
	Agent  CallControl `json:"agent,omitempty"`
}

// CallControls is the `calls` key of settings*.json. A label rule beats a kind rule.
type CallControls struct {
	Kinds  map[CallKind]CallRule `json:"kinds,omitempty"`
	Labels map[string]CallRule   `json:"labels,omitempty"`
}

// CallCause names the view or act a host call descends from. The daemon sends it with vm_view and vm_act,
// and the VM bootstrap returns it with each host call it can tie to that request.
type CallCause struct {
	ID     string     `json:"id,omitempty"`
	Actor  AuditActor `json:"actor"`
	Handle string     `json:"handle,omitempty"`
	Route  string     `json:"route,omitempty"`
}

// HostCall is one host.* call as the person sees it.
type HostCall struct {
	TaskID     string         `json:"taskId"`
	Skill      string         `json:"skill"`
	ProjectDir string         `json:"projectDir,omitempty"`
	Capability CapabilityName `json:"capability"`
	Label      string         `json:"label,omitempty"`
	Kind       CallKind       `json:"kind,omitempty"`
	Target     string         `json:"target"`
	Cause      CallCause      `json:"cause"`
}

// HeldCall is a call waiting for the person's answer. It lives only in the daemon's memory.
type HeldCall struct {
	ID string `json:"id"`
	HostCall
	HeldAt    string `json:"heldAt"`
	StudioURL string `json:"studioUrl"`
}

// CallGate applies the person's control before a call runs. It returns how long the call waited,
// and an error when the call must not run.
type CallGate func(ctx context.Context, call HostCall) (time.Duration, error)

// ApiHeldCallsResponse is returned by GET /__api/calls and carried by the calls_changed event.
// For one workspace, Elsewhere counts the calls waiting in every other one.
type ApiHeldCallsResponse struct {
	Calls     []HeldCall `json:"calls"`
	Elsewhere int        `json:"elsewhere,omitempty"`
}

// ApiAnswerCallRequest is sent to POST /__api/calls/<id>.
type ApiAnswerCallRequest struct {
	Approve bool `json:"approve"`
}
