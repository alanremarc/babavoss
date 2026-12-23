// WebSocket frames between the voss and the VM of a baba.
package contracts

import "encoding/json"

// VMToVoss is a frame from the VM that runs a baba: "ready", "reply", or "call".
type VMToVoss struct {
	Type   string          `json:"type"`
	ID     string          `json:"id,omitempty"`
	OK     bool            `json:"ok,omitempty"`
	Result any             `json:"result,omitempty"`
	Error  *HostErrorShape `json:"error,omitempty"`
	Method HostCallName    `json:"method,omitempty"`
	Params any             `json:"params,omitempty"`
	Cause  *CallCause      `json:"cause,omitempty"`
}

// MarshalJSON emits exactly the fields of each frame type.
func (m VMToVoss) MarshalJSON() ([]byte, error) {
	switch m.Type {
	case "ready":
		return json.Marshal(struct {
			Type string `json:"type"`
		}{Type: m.Type})
	case "reply":
		return marshalAnswer(m.Type, m.ID, m.OK, m.Result, m.Error)
	case "call":
		return json.Marshal(struct {
			Type   string       `json:"type"`
			ID     string       `json:"id"`
			Method HostCallName `json:"method"`
			Params any          `json:"params"`
			Cause  *CallCause   `json:"cause,omitempty"`
		}{Type: m.Type, ID: m.ID, Method: m.Method, Params: m.Params, Cause: m.Cause})
	default:
		type alias VMToVoss
		return json.Marshal(alias(m))
	}
}

// VossToVM is a frame to the VM that runs a baba: "view", "act", "dump", "load", "birth", "call_result", or "watch_event".
type VossToVM struct {
	Type    string          `json:"type"`
	ID      string          `json:"id,omitempty"`
	Route   string          `json:"route,omitempty"`
	Action  string          `json:"action,omitempty"`
	Payload any             `json:"payload,omitempty"`
	State   any             `json:"state,omitempty"`
	Input   any             `json:"input,omitempty"`
	Cause   *CallCause      `json:"cause,omitempty"`
	OK      bool            `json:"ok,omitempty"`
	Result  any             `json:"result,omitempty"`
	Error   *HostErrorShape `json:"error,omitempty"`
	Event   *FsWatchEvent   `json:"event,omitempty"`
}

// MarshalJSON emits exactly the fields of each frame type.
func (m VossToVM) MarshalJSON() ([]byte, error) {
	switch m.Type {
	case "view":
		return json.Marshal(struct {
			Type  string     `json:"type"`
			ID    string     `json:"id"`
			Route string     `json:"route"`
			Cause *CallCause `json:"cause,omitempty"`
		}{Type: m.Type, ID: m.ID, Route: m.Route, Cause: m.Cause})
	case "act":
		return json.Marshal(struct {
			Type    string     `json:"type"`
			ID      string     `json:"id"`
			Action  string     `json:"action"`
			Payload any        `json:"payload,omitempty"`
			Route   string     `json:"route,omitempty"`
			Cause   *CallCause `json:"cause,omitempty"`
		}{Type: m.Type, ID: m.ID, Action: m.Action, Payload: m.Payload, Route: m.Route, Cause: m.Cause})
	case "dump":
		return json.Marshal(struct {
			Type string `json:"type"`
			ID   string `json:"id"`
		}{Type: m.Type, ID: m.ID})
	case "load":
		return json.Marshal(struct {
			Type  string `json:"type"`
			ID    string `json:"id"`
			State any    `json:"state"`
		}{Type: m.Type, ID: m.ID, State: m.State})
	case "birth":
		return json.Marshal(struct {
			Type  string `json:"type"`
			ID    string `json:"id"`
			Input any    `json:"input"`
		}{Type: m.Type, ID: m.ID, Input: m.Input})
	case "call_result":
		return marshalAnswer(m.Type, m.ID, m.OK, m.Result, m.Error)
	case "watch_event":
		return json.Marshal(struct {
			Type  string        `json:"type"`
			Event *FsWatchEvent `json:"event"`
		}{Type: m.Type, Event: m.Event})
	default:
		type alias VossToVM
		return json.Marshal(alias(m))
	}
}

// marshalAnswer writes an answer that carries either a result or an error, never both.
func marshalAnswer(frameType, id string, ok bool, result any, failure *HostErrorShape) ([]byte, error) {
	if ok {
		return json.Marshal(struct {
			Type   string `json:"type"`
			ID     string `json:"id"`
			OK     bool   `json:"ok"`
			Result any    `json:"result"`
		}{Type: frameType, ID: id, OK: true, Result: result})
	}

	return json.Marshal(struct {
		Type  string          `json:"type"`
		ID    string          `json:"id"`
		OK    bool            `json:"ok"`
		Error *HostErrorShape `json:"error"`
	}{Type: frameType, ID: id, OK: false, Error: failure})
}
