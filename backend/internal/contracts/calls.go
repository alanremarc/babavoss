// What a person sees and decides of a host call: its name, its cause, the control over it, and the check before it runs.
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

// NamedCall is one host call a firmware says it can make. The label tells it from the others.
type NamedCall struct {
	Call  HostCallName `json:"call"`
	Label string       `json:"label"`
	Kind  CallKind     `json:"kind"`
	// Sensitive keeps the call's arguments, path, and URL query out of the log.
	Sensitive bool `json:"sensitive,omitempty"`
}

// NameableCalls lists the host calls a firmware names. Those on blueprint state need no name.
var NameableCalls = []HostCallName{CallFsRead, CallFsWrite, CallFsWatch, CallExec, CallNet}

// CallLabel is the part of every host.* params object that says which named call this is.
type CallLabel struct {
	Label string `json:"label,omitempty"`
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

// CallCause names the view or act a host call descends from. The voss sends it with every view and act
// it asks of a VM, and the VM bootstrap returns it with each host call it can tie to that request.
type CallCause struct {
	ID     string     `json:"id,omitempty"`
	Actor  AuditActor `json:"actor"`
	Action string     `json:"action,omitempty"`
	Route  string     `json:"route,omitempty"`
}

// HostCall is one host.* call as the person sees it.
type HostCall struct {
	BabaID  string       `json:"babaId"`
	Skill   string       `json:"skill"`
	HomeDir string       `json:"homeDir,omitempty"`
	Call    HostCallName `json:"call"`
	Label   string       `json:"label,omitempty"`
	Kind    CallKind     `json:"kind,omitempty"`
	Target  string       `json:"target"`
	Cause   CallCause    `json:"cause"`
}

// HeldCall is a call waiting for the person's answer. It lives only in the voss's memory.
type HeldCall struct {
	ID string `json:"id"`
	HostCall
	HeldAt    string `json:"heldAt"`
	StudioURL string `json:"studioUrl"`
}

// CallGate applies the person's control before a call runs. It returns how long the call waited,
// and an error when the call must not run.
type CallGate func(ctx context.Context, call HostCall) (time.Duration, error)

// ApiHeldCallsResponse is returned by GET /__api/calls and carried by the calls_changed event:
// every call that waits, whichever home its baba lives in.
type ApiHeldCallsResponse struct {
	Calls []HeldCall `json:"calls"`
}

// ApiAnswerCallRequest is sent to POST /__api/calls/<id>.
type ApiAnswerCallRequest struct {
	Approve bool `json:"approve"`
}

// CallCheck carries all inputs needed to check a host call before it runs.
type CallCheck struct {
	Skill               string
	Call                HostCallName
	HomeDir             string
	Declared            *DeclaredPaths
	TargetPath          string
	CanonicalTargetPath string
	Command             string
	NetURL              string
}

// CallVerdict is the verdict returned by CheckCall.
type CallVerdict struct {
	Allowed bool
	Code    ErrorCode
	Reason  string
}
