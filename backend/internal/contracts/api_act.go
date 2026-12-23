// HTTP bodies to view a baba and to act on it, one step or several at once.
package contracts

import "encoding/json"

// ApiViewRequest is sent to POST /__api/view.
type ApiViewRequest struct {
	BabaID  string `json:"babaId"`
	Route   string `json:"route"`
	Full    bool   `json:"full,omitempty"`
	Home    string `json:"home,omitempty"`
	HomeDir string `json:"homeDir,omitempty"`
}

// ApiViewResponse is returned by POST /__api/view.
type ApiViewResponse struct {
	BabaID  string         `json:"babaId"`
	Skill   string         `json:"skill"`
	Notices []BabaNotice   `json:"notices"`
	Result  ViewReadResult `json:"result"`
	// Waiting lists this baba's host calls that still need the person's answer.
	Waiting []HeldCall `json:"waiting,omitempty"`
}

// ApiActRequest is sent to POST /__api/act.
type ApiActRequest struct {
	BabaID  string `json:"babaId"`
	Action  string `json:"action"`
	Payload any    `json:"payload,omitempty"`
	Gen     int    `json:"gen"`
	Route   string `json:"route,omitempty"`
	Home    string `json:"home,omitempty"`
	HomeDir string `json:"homeDir,omitempty"`
}

// ApiActResponse represents 200 OK, 202 Waiting (a host call needs the person's answer), 422 Refusal, or 409 Conflict responses from POST /__api/act.
type ApiActResponse struct {
	OK           bool            `json:"ok"`
	Status       int             `json:"status"`
	BabaID       string          `json:"babaId"`
	Skill        string          `json:"skill"`
	Gen          int             `json:"gen,omitempty"`
	Quiet        bool            `json:"quiet,omitempty"`
	Route        string          `json:"route,omitempty"`
	Summary      string          `json:"summary,omitempty"`
	Reason       string          `json:"reason,omitempty"`
	ExpectedGen  int             `json:"expectedGen,omitempty"`
	CurrentGen   int             `json:"currentGen,omitempty"`
	Diff         *ViewDiff       `json:"diff,omitempty"`
	View         *ViewReadResult `json:"view,omitempty"`
	ConflictView *BabaView       `json:"-"`
	Notices      []BabaNotice    `json:"notices"`
	// JournalInvite is set on the refusal or conflict that completes a friction streak: the moment to ask why.
	JournalInvite bool `json:"journalInvite,omitempty"`
	// Waiting is set on 202: the act has not finished, and continues once the person answers this call.
	Waiting *HeldCall `json:"waiting,omitempty"`
}

// MarshalJSON emits exact 200/202/422/409 response shapes matching TypeScript ApiActResponse.
func (r ApiActResponse) MarshalJSON() ([]byte, error) {
	notices := r.Notices
	if notices == nil {
		notices = []BabaNotice{}
	}
	switch r.Status {
	case 200:
		return json.Marshal(struct {
			OK      bool            `json:"ok"`
			Status  int             `json:"status"`
			BabaID  string          `json:"babaId"`
			Skill   string          `json:"skill"`
			Gen     int             `json:"gen"`
			Quiet   bool            `json:"quiet"`
			Route   string          `json:"route,omitempty"`
			Summary string          `json:"summary,omitempty"`
			Notices []BabaNotice    `json:"notices"`
			View    *ViewReadResult `json:"view,omitempty"`
		}{
			OK: true, Status: 200, BabaID: r.BabaID, Skill: r.Skill,
			Gen: r.Gen, Quiet: r.Quiet, Route: r.Route, Summary: r.Summary,
			Notices: notices, View: r.View,
		})
	case 202:
		return json.Marshal(struct {
			OK      bool         `json:"ok"`
			Status  int          `json:"status"`
			BabaID  string       `json:"babaId"`
			Skill   string       `json:"skill"`
			Gen     int          `json:"gen"`
			Waiting *HeldCall    `json:"waiting"`
			Notices []BabaNotice `json:"notices"`
		}{
			OK: false, Status: 202, BabaID: r.BabaID, Skill: r.Skill,
			Gen: r.Gen, Waiting: r.Waiting, Notices: notices,
		})
	case 422:
		return json.Marshal(struct {
			OK      bool         `json:"ok"`
			Status  int          `json:"status"`
			BabaID  string       `json:"babaId"`
			Skill   string       `json:"skill"`
			Gen     int          `json:"gen"`
			Reason  string       `json:"reason"`
			Notices []BabaNotice `json:"notices"`
			Invite  bool         `json:"journalInvite,omitempty"`
		}{
			OK: false, Status: 422, BabaID: r.BabaID, Skill: r.Skill,
			Gen: r.Gen, Reason: r.Reason, Notices: notices, Invite: r.JournalInvite,
		})
	case 409:
		return json.Marshal(struct {
			OK          bool         `json:"ok"`
			Status      int          `json:"status"`
			BabaID      string       `json:"babaId"`
			Skill       string       `json:"skill"`
			ExpectedGen int          `json:"expectedGen"`
			CurrentGen  int          `json:"currentGen"`
			Diff        *ViewDiff    `json:"diff,omitempty"`
			View        *BabaView    `json:"view,omitempty"`
			Notices     []BabaNotice `json:"notices"`
			Invite      bool         `json:"journalInvite,omitempty"`
		}{
			OK: false, Status: 409, BabaID: r.BabaID, Skill: r.Skill,
			ExpectedGen: r.ExpectedGen, CurrentGen: r.CurrentGen,
			Diff: r.Diff, View: r.ConflictView, Notices: notices, Invite: r.JournalInvite,
		})
	default:
		type alias ApiActResponse
		cp := r
		cp.Notices = notices
		return json.Marshal(alias(cp))
	}
}

// UnmarshalJSON reads what MarshalJSON writes: on 409 the "view" is the whole current view, on 200 it is a read result.
func (r *ApiActResponse) UnmarshalJSON(raw []byte) error {
	type alias ApiActResponse
	in := struct {
		*alias
		View json.RawMessage `json:"view"`
	}{alias: (*alias)(r)}
	if err := json.Unmarshal(raw, &in); err != nil || in.View == nil {
		return err
	}
	if r.Status == 409 {
		return json.Unmarshal(in.View, &r.ConflictView)
	}
	return json.Unmarshal(in.View, &r.View)
}

// ApiBatchStep is a single view or act step inside ApiBatchRequest.
type ApiBatchStep struct {
	Kind    string `json:"kind"`
	BabaID  string `json:"babaId"`
	Route   string `json:"route,omitempty"`
	Full    bool   `json:"full,omitempty"`
	Action  string `json:"action,omitempty"`
	Payload any    `json:"payload,omitempty"`
}

// ApiBatchRequest is sent to POST /__api/batch.
type ApiBatchRequest struct {
	StartGen *int           `json:"startGen,omitempty"`
	Home     string         `json:"home,omitempty"`
	HomeDir  string         `json:"homeDir,omitempty"`
	Steps    []ApiBatchStep `json:"steps"`
}

// ApiBatchStepResult is the outcome of one step in ApiBatchResponse.
type ApiBatchStepResult struct {
	Index  int             `json:"index"`
	Step   ApiBatchStep    `json:"step"`
	OK     bool            `json:"ok"`
	Status int             `json:"status"`
	Gen    *int            `json:"gen,omitempty"`
	View   *ViewReadResult `json:"view,omitempty"`
	Act    *ApiActResponse `json:"act,omitempty"`
	Error  *HostErrorShape `json:"error,omitempty"`
}

// ApiBatchResponse is returned by POST /__api/batch.
type ApiBatchResponse struct {
	OK      bool                 `json:"ok"`
	Notices []BabaNotice         `json:"notices"`
	Results []ApiBatchStepResult `json:"results"`
}
