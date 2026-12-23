// WebSocket frames between the voss and a baba's VM and screens, plus the HTTP API bodies.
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

// ScreenToVoss is a frame from a screen: "act", "view", "skill_settings_get", or "skill_settings_patch".
type ScreenToVoss struct {
	Type    string         `json:"type"`
	ID      string         `json:"id,omitempty"`
	Action  string         `json:"action,omitempty"`
	Payload any            `json:"payload,omitempty"`
	Route   string         `json:"route,omitempty"`
	Layer   ConfigLayer    `json:"layer,omitempty"`
	Values  map[string]any `json:"values,omitempty"`
	Reset   bool           `json:"reset,omitempty"`
	Keys    []string       `json:"keys,omitempty"`
}

// VossToScreen is a frame to a screen: "screen", "act_result", "view_result", "view_push", "reload", "appearance_push",
// "skill_settings_push", "skill_settings_result", or "error".
type VossToScreen struct {
	Type          string                        `json:"type"`
	ID            string                        `json:"id,omitempty"`
	Gen           int                           `json:"gen,omitempty"`
	OK            bool                          `json:"ok,omitempty"`
	Result        *ActResult                    `json:"result,omitempty"`
	View          *BabaView                     `json:"view,omitempty"`
	Settings      *StudioSettings               `json:"settings,omitempty"`
	SkillSettings *LayeredSkillSettingsSnapshot `json:"skillSettings,omitempty"`
	Error         *HostErrorShape               `json:"error,omitempty"`
}

// MarshalJSON emits exactly the fields of each frame type.
func (m VossToScreen) MarshalJSON() ([]byte, error) {
	switch m.Type {
	case "screen":
		return json.Marshal(struct {
			Type string `json:"type"`
			Gen  int    `json:"gen"`
		}{Type: m.Type, Gen: m.Gen})
	case "act_result":
		return json.Marshal(struct {
			Type   string     `json:"type"`
			ID     string     `json:"id"`
			Gen    int        `json:"gen"`
			Result *ActResult `json:"result"`
			View   *BabaView  `json:"view,omitempty"`
		}{Type: m.Type, ID: m.ID, Gen: m.Gen, Result: m.Result, View: m.View})
	case "view_result":
		return json.Marshal(struct {
			Type string    `json:"type"`
			ID   string    `json:"id"`
			Gen  int       `json:"gen"`
			View *BabaView `json:"view"`
		}{Type: m.Type, ID: m.ID, Gen: m.Gen, View: m.View})
	case "view_push":
		return json.Marshal(struct {
			Type string    `json:"type"`
			Gen  int       `json:"gen"`
			View *BabaView `json:"view"`
		}{Type: m.Type, Gen: m.Gen, View: m.View})
	case "reload":
		return json.Marshal(struct {
			Type string `json:"type"`
		}{Type: m.Type})
	case "appearance_push":
		return json.Marshal(struct {
			Type     string          `json:"type"`
			Settings *StudioSettings `json:"settings"`
		}{Type: m.Type, Settings: m.Settings})
	case "skill_settings_push":
		return json.Marshal(struct {
			Type          string                        `json:"type"`
			SkillSettings *LayeredSkillSettingsSnapshot `json:"skillSettings"`
		}{Type: m.Type, SkillSettings: m.SkillSettings})
	case "skill_settings_result":
		if m.OK {
			return json.Marshal(struct {
				Type          string                        `json:"type"`
				ID            string                        `json:"id"`
				OK            bool                          `json:"ok"`
				SkillSettings *LayeredSkillSettingsSnapshot `json:"skillSettings"`
			}{Type: m.Type, ID: m.ID, OK: true, SkillSettings: m.SkillSettings})
		}

		return marshalAnswer(m.Type, m.ID, false, nil, m.Error)
	case "error":
		return json.Marshal(struct {
			Type  string          `json:"type"`
			ID    string          `json:"id,omitempty"`
			Error *HostErrorShape `json:"error"`
		}{Type: m.Type, ID: m.ID, Error: m.Error})
	default:
		type alias VossToScreen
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

// ApiSkillSummary is a skill entry returned by /__api/skills.
type ApiSkillSummary struct {
	Name         string          `json:"name"`
	Description  string          `json:"description"`
	Version      string          `json:"version"`
	Source       SkillSourceKind `json:"source,omitempty"`
	HasUI        bool            `json:"hasUi"`
	Avatar       string          `json:"avatar"`
	HasSettings  bool            `json:"hasSettings,omitempty"`
	BundleSha256 string          `json:"bundleSha256"`
	Paths        DeclaredPaths   `json:"paths"`
}

// HomeRecord is a registered home entry persisted by Baba Studio.
type HomeRecord struct {
	Slug       string `json:"slug"`
	Name       string `json:"name"`
	Path       string `json:"path"`
	AddedAt    string `json:"addedAt"`
	LastSeenAt string `json:"lastSeenAt"`
}

// ApiHomeSummary enriches HomeRecord with live counts for /__api/homes.
type ApiHomeSummary struct {
	HomeRecord
	DisplayPath string `json:"displayPath,omitempty"`
	IsGit       bool   `json:"isGit,omitempty"`
	IsWorktree  bool   `json:"isWorktree,omitempty"`
	Branch      string `json:"branch,omitempty"`
	RepoRoot    string `json:"repoRoot,omitempty"`
	Exists      bool   `json:"exists"`
	// Address names the home from the outside in: "voss/home", where a git worktree is "repository@branch".
	Address    string `json:"address,omitempty"`
	SkillCount int    `json:"skillCount"`
	OpenBabas  int    `json:"openBabas"`
	SavedBabas int    `json:"savedBabas"`
}

// ApiHomesResponse is returned by GET /__api/homes.
type ApiHomesResponse struct {
	Homes []ApiHomeSummary `json:"homes"`
}

// ApiAddHomeRequest is sent to POST /__api/homes.
type ApiAddHomeRequest struct {
	Path string `json:"path"`
	Name string `json:"name,omitempty"`
}

// ApiSkillsResponse is returned by GET /__api/skills.
type ApiSkillsResponse struct {
	Skills []ApiSkillSummary `json:"skills"`
}

// OpenBabaRecord persists a baba that was open, so that it is open again after the voss restarts.
type OpenBabaRecord struct {
	BabaID   string `json:"babaId"`
	Skill    string `json:"skill"`
	HomeDir  string `json:"homeDir"`
	Title    string `json:"title,omitempty"`
	OpenedAt string `json:"openedAt"`
	// Birth is kept here for a baba in which nothing changed yet, since it has no save.
	Birth
}

// ApiBabaSummary is a baba row returned by GET /__api/babas.
type ApiBabaSummary struct {
	BabaID    string     `json:"babaId"`
	Skill     string     `json:"skill"`
	Title     string     `json:"title,omitempty"`
	HomeDir   string     `json:"homeDir"`
	Status    BabaStatus `json:"status"`
	Open      bool       `json:"open,omitempty"`
	Gen       int        `json:"gen"`
	Route     string     `json:"route"`
	URL       string     `json:"url"`
	StudioURL string     `json:"studioUrl"`
	UpdatedAt string     `json:"updatedAt"`
	Saved     bool       `json:"saved"`
	// CanUndo says the state cleared by the last reset is still kept.
	CanUndo bool `json:"canUndo,omitempty"`
	// Name is who the baba is, from its birth. Title is what it is about now.
	Name string `json:"name,omitempty"`
	// Avatar and BlueprintAvatar are the addresses of the two images that make up its pill.
	Avatar          string `json:"avatar"`
	BlueprintAvatar string `json:"blueprintAvatar"`

	Change *BabaChange `json:"change,omitempty"`
	// UpdateFailed says why this baba stays on its old code: its blueprint's new code did not start or did not accept its state.
	UpdateFailed string `json:"updateFailed,omitempty"`
	// RunsElsewhere is set while another voss runs this baba.
	RunsElsewhere bool `json:"runsElsewhere,omitempty"`
	// Address names the baba from the outside in: "voss/home/baba". Empty while its home is not known to the voss.
	Address string `json:"address,omitempty"`
}

// ApiAddressResponse is returned by GET /__api/address?target=<address>&homeDir=<dir>. BabaID is empty when a single
// word names no baba, for it may be a skill.
type ApiAddressResponse struct {
	BabaID string `json:"babaId"`
}

// ApiRenameBabaRequest is the body of POST /__api/babas/<babaId>/rename. An empty name brings back the one from birth.
type ApiRenameBabaRequest struct {
	Name    string `json:"name"`
	Home    string `json:"home,omitempty"`
	HomeDir string `json:"homeDir,omitempty"`
}

// ApiRenameBabaResponse is returned by POST /__api/babas/<babaId>/rename.
type ApiRenameBabaResponse struct {
	OK     bool   `json:"ok"`
	BabaID string `json:"babaId"`
	Name   string `json:"name,omitempty"`
}

// ApiAvatarBabaRequest is the body of POST /__api/babas/<babaId>/avatar. Without an SVG the baba gets a newly drawn avatar.
type ApiAvatarBabaRequest struct {
	SVG     string `json:"svg,omitempty"`
	Home    string `json:"home,omitempty"`
	HomeDir string `json:"homeDir,omitempty"`
}

// ApiAvatarBabaResponse is returned by POST /__api/babas/<babaId>/avatar.
type ApiAvatarBabaResponse struct {
	OK     bool   `json:"ok"`
	BabaID string `json:"babaId"`
	Name   string `json:"name,omitempty"`
	// Problem says why the blueprint's own rule was not used.
	Problem string `json:"problem,omitempty"`
}

// ApiBabasResponse is returned by GET /__api/babas.
type ApiBabasResponse struct {
	Notices []BabaNotice     `json:"notices"`
	Babas   []ApiBabaSummary `json:"babas"`
}

// ApiOpenBabaRequest is sent to POST /__api/babas.
type ApiOpenBabaRequest struct {
	Skill   string `json:"skill"`
	BabaID  string `json:"babaId,omitempty"`
	Home    string `json:"home,omitempty"`
	HomeDir string `json:"homeDir,omitempty"`
}

// ApiOpenBabaResponse is returned by POST /__api/babas.
type ApiOpenBabaResponse struct {
	BabaID    string     `json:"babaId"`
	Skill     string     `json:"skill"`
	Name      string     `json:"name,omitempty"`
	Status    BabaStatus `json:"status"`
	Gen       int        `json:"gen"`
	URL       string     `json:"url"`
	StudioURL string     `json:"studioUrl"`
	Resumed   bool       `json:"resumed"`
}

// ApiHomeRequest names the home a request is about: its slug or its folder. The routes about one baba take it as
// their body when they need nothing else.
type ApiHomeRequest struct {
	Home    string `json:"home,omitempty"`
	HomeDir string `json:"homeDir,omitempty"`
}

// ApiCloseBabaResponse is returned by POST /__api/babas/<babaId>/close.
type ApiCloseBabaResponse struct {
	OK     bool   `json:"ok"`
	BabaID string `json:"babaId"`
	Gen    int    `json:"gen"`
	Saved  bool   `json:"saved"`
}

// ApiReloadBabaResponse is returned by POST /__api/babas/<babaId>/reload.
type ApiReloadBabaResponse struct {
	OK           bool   `json:"ok"`
	BabaID       string `json:"babaId"`
	Skill        string `json:"skill"`
	Gen          int    `json:"gen"`
	BundleSha256 string `json:"bundleSha256"`
	// UpdateFailed says why the baba was reloaded on its old code.
	UpdateFailed string `json:"updateFailed,omitempty"`
}

// ApiResetBabaResponse is returned by POST /__api/babas/<babaId>/reset.
type ApiResetBabaResponse struct {
	OK      bool   `json:"ok"`
	BabaID  string `json:"babaId"`
	Skill   string `json:"skill"`
	Gen     int    `json:"gen"`
	CanUndo bool   `json:"canUndo"`
}

// ApiUndoResetResponse is returned by POST /__api/babas/<babaId>/undo.
type ApiUndoResetResponse struct {
	OK     bool   `json:"ok"`
	BabaID string `json:"babaId"`
	Skill  string `json:"skill"`
	Gen    int    `json:"gen"`
	// CanUndo says the undo replaced newer work, which another undo brings back.
	CanUndo bool `json:"canUndo"`
}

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

// ApiAuditResponse is returned by GET /__api/audit.
type ApiAuditResponse struct {
	BabaID   string                `json:"babaId,omitempty"`
	Skill    string                `json:"skill,omitempty"`
	Scope    string                `json:"scope,omitempty"`
	HomeSlug string                `json:"homeSlug,omitempty"`
	Events   []AuditEvent          `json:"events"`
	Journal  []JournalEntry        `json:"journal"`
	Report   DiagnosticReport      `json:"report"`
	Settings *LayeredAuditSettings `json:"settings,omitempty"`
}

// ApiAuditSettingsPatchRequest is sent to PATCH /__api/audit/settings.
type ApiAuditSettingsPatchRequest struct {
	AuditSettingsPatch
	Layer   ConfigLayer `json:"layer,omitempty"`
	Home    string      `json:"home,omitempty"`
	HomeDir string      `json:"homeDir,omitempty"`
	Reset   bool        `json:"reset,omitempty"`
}

// ApiDiagnoseResponse is returned by GET /__api/diagnose.
type ApiDiagnoseResponse struct {
	BabaID string           `json:"babaId,omitempty"`
	Report DiagnosticReport `json:"report"`
}

// VossRunMode reports whether the voss runs only until it is stopped, or as an installed service.
type VossRunMode string

const (
	VossRunModeTemporary VossRunMode = "temporary"
	VossRunModeService   VossRunMode = "service"
)

// ServiceManagerKind identifies the OS background service manager.
type ServiceManagerKind string

const (
	ServiceManagerSystemd ServiceManagerKind = "systemd"
	ServiceManagerLaunchd ServiceManagerKind = "launchd"
	ServiceManagerNone    ServiceManagerKind = "none"
)

// ServiceStatus describes the background service installation and runtime status.
type ServiceStatus struct {
	Supported      bool               `json:"supported"`
	Platform       string             `json:"platform"`
	Manager        ServiceManagerKind `json:"manager"`
	Installed      bool               `json:"installed"`
	Active         bool               `json:"active"`
	UnitFile       string             `json:"unitFile,omitempty"`
	InstallCommand string             `json:"installCommand"`
	RemoveCommand  string             `json:"removeCommand"`
}

// VossHealth reports what the voss uses and runs now.
type VossHealth struct {
	Status         string  `json:"status"`
	RSSBytes       int64   `json:"rssBytes"`
	HeapUsedBytes  int64   `json:"heapUsedBytes"`
	HeapTotalBytes int64   `json:"heapTotalBytes"`
	CPUPercent     float64 `json:"cpuPercent"`
	AwakeBabas     int     `json:"awakeBabas"`
	ShownBabas     int     `json:"shownBabas"`
	SSEClients     int     `json:"sseClients"`
	HeldCalls      int     `json:"heldCalls"`
}

// ApiStatusResponse is returned by GET /__api/status.
type ApiStatusResponse struct {
	PID      int           `json:"pid"`
	Port     int           `json:"port"`
	Version  string        `json:"version"`
	DataDir  string        `json:"dataDir"`
	UptimeMs int64         `json:"uptimeMs"`
	VM       string        `json:"vm"`
	Mode     VossRunMode   `json:"mode"`
	Service  ServiceStatus `json:"service"`
	Health   VossHealth    `json:"health"`
}

// ApiServiceActionResponse is returned by POST /__api/service/install and /__api/service/remove.
type ApiServiceActionResponse struct {
	OK         bool          `json:"ok"`
	Action     string        `json:"action"`
	UnitFile   string        `json:"unitFile,omitempty"`
	HandingOff bool          `json:"handingOff,omitempty"`
	Service    ServiceStatus `json:"service"`
	Message    string        `json:"message,omitempty"`
}

// ApiRestartResponse is returned by POST /__api/restart.
type ApiRestartResponse struct {
	OK      bool        `json:"ok"`
	Mode    VossRunMode `json:"mode"`
	Message string      `json:"message"`
}

// StudioEventKind categorizes server-sent events broadcast to Baba Studio UI clients.
type StudioEventKind string

const (
	StudioEventBabasChanged    StudioEventKind = "babas_changed"
	StudioEventHomesChanged    StudioEventKind = "homes_changed"
	StudioEventSkillsChanged   StudioEventKind = "skills_changed"
	StudioEventSettingsChanged StudioEventKind = "settings_changed"
	StudioEventAuditEvent      StudioEventKind = "audit_event"
	StudioEventBabaReloaded    StudioEventKind = "baba_reloaded"
	StudioEventCallsChanged    StudioEventKind = "calls_changed"
)

// StudioEvent is an SSE event envelope pushed by /__api/events.
type StudioEvent struct {
	Type    StudioEventKind `json:"type"`
	At      string          `json:"at"`
	Payload any             `json:"payload,omitempty"`
}

// FsDirectoryEntry describes a candidate home directory shown in the voss's sheet.
type FsDirectoryEntry struct {
	Name        string `json:"name"`
	Path        string `json:"path"`
	DisplayPath string `json:"displayPath"`
	IsGit       bool   `json:"isGit"`
	IsWorktree  bool   `json:"isWorktree"`
	Branch      string `json:"branch,omitempty"`
	RepoRoot    string `json:"repoRoot,omitempty"`
	SkillCount  int    `json:"skillCount"`
	BabaCount   int    `json:"babaCount"`
	UpdatedAt   string `json:"updatedAt,omitempty"`
}

// ApiFsDiscoverResponse is returned by GET /__api/fs/discover.
type ApiFsDiscoverResponse struct {
	UserHomeDir           string             `json:"userHomeDir"`
	NativePickerSupported bool               `json:"nativePickerSupported"`
	Homes                 []FsDirectoryEntry `json:"homes"`
}

// ApiFsBrowseResponse is returned by GET /__api/fs/browse.
type ApiFsBrowseResponse struct {
	UserHomeDir string             `json:"userHomeDir"`
	Dir         string             `json:"dir"`
	DisplayDir  string             `json:"displayDir"`
	ParentDir   *string            `json:"parentDir"`
	Prefix      string             `json:"prefix"`
	Exists      bool               `json:"exists"`
	Current     *FsDirectoryEntry  `json:"current,omitempty"`
	Entries     []FsDirectoryEntry `json:"entries"`
}

// ApiFsPickResponse is returned by POST /__api/fs/pick.
type ApiFsPickResponse struct {
	OK        bool   `json:"ok"`
	Supported bool   `json:"supported"`
	Cancelled bool   `json:"cancelled,omitempty"`
	Path      string `json:"path,omitempty"`
	Message   string `json:"message,omitempty"`
}
