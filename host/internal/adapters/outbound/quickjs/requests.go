// What the daemon asks of a program, and how its answers are read.
package quickjs

import (
	"bytes"
	"context"
	"encoding/json"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

func (v *vm) Describe() domain.ProgramDescription { return v.description }

func (v *vm) Boot(ctx context.Context, turn ports.VMTurn, found *domain.BootFound) error {
	msg := inTurn("boot", turn)
	msg.Found = found
	_, err := v.ask(ctx, "boot()", msg)
	return err
}

func (v *vm) View(ctx context.Context, turn ports.VMTurn, route string) (domain.SessionView, error) {
	msg := inTurn("view", turn)
	msg.Route = route
	raw, err := v.ask(ctx, "view()", msg)
	if err != nil {
		return domain.SessionView{}, err
	}
	var view domain.SessionView
	if !isJSON(raw, '{') {
		return view, domain.NewError(domain.E_PROGRAM, "view() must return { route, title, facts, actions }")
	}
	if err := json.Unmarshal(raw, &view); err != nil {
		return domain.SessionView{}, malformed("view()", err)
	}
	view.Text = nil
	return view, nil
}

func (v *vm) Text(ctx context.Context, view domain.SessionView) ([]domain.TextPart, error) {
	raw, err := v.ask(ctx, "text()", message{Type: "text", View: &view})
	if err != nil {
		return nil, err
	}
	if string(raw) == "null" { // the program has no text()
		return nil, nil
	}
	var told struct {
		Parts json.RawMessage `json:"parts"`
	}
	if err := json.Unmarshal(raw, &told); err != nil {
		return nil, malformed("text()", err)
	}
	if !isJSON(told.Parts, '[') {
		return nil, domain.NewError(domain.E_PROGRAM, "text() must return a list of { key, text, actions? }")
	}
	var parts []domain.TextPart
	if err := json.Unmarshal(told.Parts, &parts); err != nil {
		return nil, malformed("text()", err)
	}
	return parts, nil
}

func (v *vm) Act(ctx context.Context, turn ports.VMTurn, action string, payload any, route string) (domain.ActResult, error) {
	msg := inTurn("act", turn)
	msg.Action, msg.Payload, msg.Route = action, payload, route
	raw, err := v.ask(ctx, "act()", msg)
	if err != nil {
		return domain.ActResult{}, err
	}
	var answer struct {
		OK *bool `json:"ok"`
		domain.ActResult
	}
	if isJSON(raw, '{') {
		if err := json.Unmarshal(raw, &answer); err != nil {
			return domain.ActResult{}, malformed("act()", err)
		}
	}
	if answer.OK == nil {
		return domain.ActResult{}, domain.NewError(domain.E_PROGRAM, "act() must return { ok: true } or { ok: false, status: 422, reason }")
	}
	result := answer.ActResult
	if result.OK = *answer.OK; result.OK {
		result.Status = 200
	} else {
		result.Status = 422
	}
	return result, nil
}

func (v *vm) Dump(ctx context.Context) (json.RawMessage, error) {
	raw, err := v.ask(ctx, "dump()", message{Type: "dump"})
	if err == nil && len(raw) == 0 {
		return nil, domain.NewError(domain.E_PROGRAM, "dump() must return the state as JSON")
	}
	return raw, err
}

func (v *vm) NotifyWatch(event domain.FsWatchEvent) {
	raw, _ := json.Marshal(message{Type: "watch", Event: &event}) // never fails
	v.mu.Lock()
	defer v.mu.Unlock()
	v.post(string(raw))
}

func inTurn(request string, turn ports.VMTurn) message {
	at := turn.At.UnixMilli()
	return message{Type: request, At: &at, Cause: &turn.Cause}
}

func isJSON(raw json.RawMessage, opening byte) bool {
	return bytes.HasPrefix(raw, []byte{opening})
}

func malformed(what string, err error) error {
	return domain.NewError(domain.E_PROGRAM, "%s returned something else than its type says: %v", what, err)
}
