// What the voss asks of firmware and what the firmware asks of the voss, as messages through the VM's inbox.
package vm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// message is what bootstrap.js reads in handleMessage: a request ("describe", "boot", "view", "act", "dump",
// "birth"), a "call_result", or a "watch_event".
type message struct {
	Type    string                    `json:"type"`
	ID      string                    `json:"id,omitempty"`
	Route   string                    `json:"route"`
	Action  string                    `json:"action,omitempty"`
	Payload any                       `json:"payload,omitempty"` // the firmware gets undefined for none
	Found   *contracts.Found          `json:"found"`
	Input   *contracts.BirthInput     `json:"input,omitempty"`
	Cause   *contracts.CallCause      `json:"cause,omitempty"`
	OK      bool                      `json:"ok,omitempty"`
	Result  any                       `json:"result"`
	Error   *contracts.HostErrorShape `json:"error,omitempty"`
	Event   *contracts.FsWatchEvent   `json:"event,omitempty"`
}

type firmwareReply struct {
	at     time.Time // the time the firmware was given for the request
	result json.RawMessage
	err    error
}

func (inst *qjsInstance) Describe() contracts.Description {
	return inst.description
}

func (inst *qjsInstance) Boot(ctx context.Context, found *contracts.Found) error {
	_, _, err := ask[any](ctx, inst, message{Type: "boot", Found: found})
	return err
}

func (inst *qjsInstance) View(ctx context.Context, route string, cause *contracts.CallCause) (contracts.BabaView, time.Time, error) {
	return ask[contracts.BabaView](ctx, inst, message{Type: "view", Route: route, Cause: cause})
}

func (inst *qjsInstance) Act(ctx context.Context, action string, payload any, route string, cause *contracts.CallCause) (contracts.ActResult, time.Time, error) {
	return ask[contracts.ActResult](ctx, inst, message{Type: "act", Action: action, Payload: payload, Route: route, Cause: cause})
}

func (inst *qjsInstance) Dump(ctx context.Context) (any, error) {
	body, _, err := ask[any](ctx, inst, message{Type: "dump"})
	return body, err
}

func (inst *qjsInstance) Birth(ctx context.Context, input contracts.BirthInput) (contracts.Birth, bool, error) {
	born, _, err := ask[struct {
		contracts.Birth
		Rule bool `json:"rule"`
	}](ctx, inst, message{Type: "birth", Input: &input})
	return born.Birth, born.Rule, err
}

func (inst *qjsInstance) WatchEvent(event contracts.FsWatchEvent) {
	_ = inst.post(context.Background(), message{Type: "watch_event", Event: &event})
}

func (inst *qjsInstance) ended() error {
	return fmt.Errorf("the VM %s ended", inst.spec.ID)
}

// post puts a message into the VM's inbox. It waits while the inbox is full, so the actor itself must never call it.
func (inst *qjsInstance) post(ctx context.Context, msg message) error {
	raw, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("encode %s for the VM: %w", msg.Type, err)
	}
	if inst.ctx.Err() != nil {
		return inst.ended()
	}
	select {
	case inst.inbox <- actorEvent{kind: actorEventMessage, message: string(raw)}:
		return nil
	case <-inst.ctx.Done():
		return inst.ended()
	case <-ctx.Done():
		return ctx.Err()
	}
}

// ask sends one request to the firmware and waits for its answer, which comes with the time the firmware was given for the
// request. Firmware that answers null gives the zero value.
func ask[T any](ctx context.Context, inst *qjsInstance, msg message) (T, time.Time, error) {
	var out, zero T
	answered := make(chan firmwareReply, 1)
	inst.requestsMu.Lock()
	inst.requestSeq++
	msg.ID = strconv.Itoa(inst.requestSeq)
	inst.requests[msg.ID] = answered
	inst.requestsMu.Unlock()
	defer func() {
		inst.requestsMu.Lock()
		delete(inst.requests, msg.ID)
		inst.requestsMu.Unlock()
	}()

	if err := inst.post(ctx, msg); err != nil {
		return zero, time.Time{}, err
	}
	select {
	case reply := <-answered:
		if reply.err != nil {
			return zero, reply.at, reply.err
		}
		if len(reply.result) > 0 {
			if err := json.Unmarshal(reply.result, &out); err != nil {
				return zero, reply.at, fmt.Errorf("decode the VM's reply: %w", err)
			}
		}
		return out, reply.at, nil
	case <-inst.ctx.Done():
		return zero, time.Time{}, inst.ended()
	case <-ctx.Done():
		return zero, time.Time{}, ctx.Err()
	}
}

// takeReply hands the firmware's answer to whoever waits for it. The actor calls it, so it never blocks.
func (inst *qjsInstance) takeReply(id string, reply firmwareReply) {
	inst.requestsMu.Lock()
	answered := inst.requests[id]
	delete(inst.requests, id)
	inst.requestsMu.Unlock()
	if answered != nil {
		answered <- reply
	}
}

// runCall makes one host call for the firmware, away from the actor, and posts back how it ended.
func (inst *qjsInstance) runCall(id string, name contracts.HostCallName, params json.RawMessage, cause *contracts.CallCause) {
	result, err := inst.spec.Calls.Call(inst.ctx, inst, name, params, cause)
	if err == nil {
		err = inst.post(inst.ctx, message{Type: "call_result", ID: id, OK: true, Result: result})
	}
	if err != nil {
		var shape contracts.HostErrorShape
		if !errors.As(err, &shape) {
			shape = contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()}
		}
		_ = inst.post(inst.ctx, message{Type: "call_result", ID: id, Error: &shape})
	}
}
