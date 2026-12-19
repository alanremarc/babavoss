// WebSocket RPC frames between Baba Studio Host and Page VMs plus CLI/Studio control API envelopes.
package contracts

import "encoding/json"

// ClientRole identifies whether a Page VM WebSocket client is a browser tab or headless runtime.
type ClientRole string

const (
	ClientRoleBrowser  ClientRole = "browser"
	ClientRoleHeadless ClientRole = "headless"
)

// RpcClientToDaemon is a WebSocket RPC message sent from a Page VM client to the daemon.
type RpcClientToDaemon struct {
	Type    string             `json:"type"`
	Role    ClientRole         `json:"role,omitempty"`
	Steal   bool               `json:"steal,omitempty"`
	ID      string             `json:"id,omitempty"`
	OK      bool               `json:"ok,omitempty"`
	Result  any                `json:"result,omitempty"`
	Error   *SurfaceErrorShape `json:"error,omitempty"`
	Method  CapabilityName     `json:"method,omitempty"`
	Params  any                `json:"params,omitempty"`
	Handle  string             `json:"handle,omitempty"`
	Payload any                `json:"payload,omitempty"`
	Route   string             `json:"route,omitempty"`
	State   any                `json:"state,omitempty"`
	Layer   ConfigLayer        `json:"layer,omitempty"`
	Values  map[string]any     `json:"values,omitempty"`
	Reset   bool               `json:"reset,omitempty"`
	Keys    []string           `json:"keys,omitempty"`
}

// MarshalJSON emits exact discriminated frame fields matching the TypeScript RPC protocol.
func (m RpcClientToDaemon) MarshalJSON() ([]byte, error) {
	switch m.Type {
	case "hello":
		return json.Marshal(struct {
			Type  string     `json:"type"`
			Role  ClientRole `json:"role"`
			Steal bool       `json:"steal,omitempty"`
		}{Type: m.Type, Role: m.Role, Steal: m.Steal})
	case "ready":
		return json.Marshal(struct {
			Type string `json:"type"`
		}{Type: m.Type})
	case "reply":
		if m.OK {
			return json.Marshal(struct {
				Type   string `json:"type"`
				ID     string `json:"id"`
				OK     bool   `json:"ok"`
				Result any    `json:"result"`
			}{Type: m.Type, ID: m.ID, OK: true, Result: m.Result})
		}
		return json.Marshal(struct {
			Type  string             `json:"type"`
			ID    string             `json:"id"`
			OK    bool               `json:"ok"`
			Error *SurfaceErrorShape `json:"error"`
		}{Type: m.Type, ID: m.ID, OK: false, Error: m.Error})
	case "syscall":
		return json.Marshal(struct {
			Type   string         `json:"type"`
			ID     string         `json:"id"`
			Method CapabilityName `json:"method"`
			Params any            `json:"params"`
		}{Type: m.Type, ID: m.ID, Method: m.Method, Params: m.Params})
	case "person_act":
		return json.Marshal(struct {
			Type    string `json:"type"`
			ID      string `json:"id"`
			Handle  string `json:"handle"`
			Payload any    `json:"payload,omitempty"`
			Route   string `json:"route,omitempty"`
		}{Type: m.Type, ID: m.ID, Handle: m.Handle, Payload: m.Payload, Route: m.Route})
	case "person_view":
		return json.Marshal(struct {
			Type  string `json:"type"`
			ID    string `json:"id"`
			Route string `json:"route"`
		}{Type: m.Type, ID: m.ID, Route: m.Route})
	case "state_flush":
		return json.Marshal(struct {
			Type  string `json:"type"`
			State any    `json:"state"`
		}{Type: m.Type, State: m.State})
	case "skill_settings_get":
		return json.Marshal(struct {
			Type string `json:"type"`
			ID   string `json:"id"`
		}{Type: m.Type, ID: m.ID})
	case "skill_settings_patch":
		return json.Marshal(struct {
			Type   string         `json:"type"`
			ID     string         `json:"id"`
			Layer  ConfigLayer    `json:"layer,omitempty"`
			Values map[string]any `json:"values,omitempty"`
			Reset  bool           `json:"reset,omitempty"`
			Keys   []string       `json:"keys,omitempty"`
		}{Type: m.Type, ID: m.ID, Layer: m.Layer, Values: m.Values, Reset: m.Reset, Keys: m.Keys})
	default:
		type alias RpcClientToDaemon
		return json.Marshal(alias(m))
	}
}

// RpcDaemonToClient is a WebSocket RPC message sent from the daemon to a Page VM client.
type RpcDaemonToClient struct {
	Type          string                        `json:"type"`
	Role          LeaseRole                     `json:"role,omitempty"`
	ClientID      string                        `json:"clientId,omitempty"`
	Gen           int                           `json:"gen,omitempty"`
	Snapshot      any                           `json:"snapshot,omitempty"`
	HasSnapshot   bool                          `json:"hasSnapshot,omitempty"`
	Reason        string                        `json:"reason,omitempty"`
	BundleSha256  string                        `json:"bundleSha256,omitempty"`
	Settings      *StudioSettings               `json:"settings,omitempty"`
	SkillSettings *LayeredSkillSettingsSnapshot `json:"skillSettings,omitempty"`
	ID            string                        `json:"id,omitempty"`
	Route         string                        `json:"route,omitempty"`
	Handle        string                        `json:"handle,omitempty"`
	Payload       any                           `json:"payload,omitempty"`
	OK            bool                          `json:"ok,omitempty"`
	Result        any                           `json:"result,omitempty"`
	ActResult     *ActResult                    `json:"-"`
	View          *ViewSnapshot                 `json:"view,omitempty"`
	Event         *FsWatchEvent                 `json:"event,omitempty"`
	Error         *SurfaceErrorShape            `json:"error,omitempty"`
}

// MarshalJSON emits exact discriminated frame fields matching the TypeScript RPC protocol.
func (m RpcDaemonToClient) MarshalJSON() ([]byte, error) {
	switch m.Type {
	case "lease_assigned":
		if m.HasSnapshot {
			return json.Marshal(struct {
				Type        string    `json:"type"`
				Role        LeaseRole `json:"role"`
				ClientID    string    `json:"clientId"`
				Gen         int       `json:"gen"`
				Snapshot    any       `json:"snapshot"`
				HasSnapshot bool      `json:"hasSnapshot"`
			}{Type: m.Type, Role: m.Role, ClientID: m.ClientID, Gen: m.Gen, Snapshot: m.Snapshot, HasSnapshot: true})
		}
		return json.Marshal(struct {
			Type        string    `json:"type"`
			Role        LeaseRole `json:"role"`
			ClientID    string    `json:"clientId"`
			Gen         int       `json:"gen"`
			HasSnapshot bool      `json:"hasSnapshot"`
		}{Type: m.Type, Role: m.Role, ClientID: m.ClientID, Gen: m.Gen, HasSnapshot: false})
	case "lease_demoted":
		return json.Marshal(struct {
			Type   string `json:"type"`
			Reason string `json:"reason"`
		}{Type: m.Type, Reason: m.Reason})
	case "lease_promoted":
		if m.HasSnapshot {
			return json.Marshal(struct {
				Type        string `json:"type"`
				Gen         int    `json:"gen"`
				Snapshot    any    `json:"snapshot"`
				HasSnapshot bool   `json:"hasSnapshot"`
			}{Type: m.Type, Gen: m.Gen, Snapshot: m.Snapshot, HasSnapshot: true})
		}
		return json.Marshal(struct {
			Type        string `json:"type"`
			Gen         int    `json:"gen"`
			HasSnapshot bool   `json:"hasSnapshot"`
		}{Type: m.Type, Gen: m.Gen, HasSnapshot: false})
	case "reload":
		return json.Marshal(struct {
			Type         string `json:"type"`
			BundleSha256 string `json:"bundleSha256"`
			Gen          int    `json:"gen"`
		}{Type: m.Type, BundleSha256: m.BundleSha256, Gen: m.Gen})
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
		return json.Marshal(struct {
			Type  string             `json:"type"`
			ID    string             `json:"id"`
			OK    bool               `json:"ok"`
			Error *SurfaceErrorShape `json:"error"`
		}{Type: m.Type, ID: m.ID, OK: false, Error: m.Error})
	case "vm_view":
		return json.Marshal(struct {
			Type  string `json:"type"`
			ID    string `json:"id"`
			Route string `json:"route"`
		}{Type: m.Type, ID: m.ID, Route: m.Route})
	case "vm_act":
		return json.Marshal(struct {
			Type    string `json:"type"`
			ID      string `json:"id"`
			Handle  string `json:"handle"`
			Payload any    `json:"payload,omitempty"`
		}{Type: m.Type, ID: m.ID, Handle: m.Handle, Payload: m.Payload})
	case "vm_dump":
		return json.Marshal(struct {
			Type string `json:"type"`
			ID   string `json:"id"`
		}{Type: m.Type, ID: m.ID})
	case "vm_load":
		return json.Marshal(struct {
			Type     string `json:"type"`
			ID       string `json:"id"`
			Snapshot any    `json:"snapshot"`
		}{Type: m.Type, ID: m.ID, Snapshot: m.Snapshot})
	case "syscall_result":
		if m.OK {
			return json.Marshal(struct {
				Type   string `json:"type"`
				ID     string `json:"id"`
				OK     bool   `json:"ok"`
				Result any    `json:"result"`
			}{Type: m.Type, ID: m.ID, OK: true, Result: m.Result})
		}
		return json.Marshal(struct {
			Type  string             `json:"type"`
			ID    string             `json:"id"`
			OK    bool               `json:"ok"`
			Error *SurfaceErrorShape `json:"error"`
		}{Type: m.Type, ID: m.ID, OK: false, Error: m.Error})
	case "person_act_result":
		res := m.Result
		if m.ActResult != nil {
			res = m.ActResult
		}
		return json.Marshal(struct {
			Type   string        `json:"type"`
			ID     string        `json:"id"`
			Gen    int           `json:"gen"`
			Result any           `json:"result"`
			View   *ViewSnapshot `json:"view,omitempty"`
		}{Type: m.Type, ID: m.ID, Gen: m.Gen, Result: res, View: m.View})
	case "person_view_result":
		return json.Marshal(struct {
			Type string        `json:"type"`
			ID   string        `json:"id"`
			Gen  int           `json:"gen"`
			View *ViewSnapshot `json:"view"`
		}{Type: m.Type, ID: m.ID, Gen: m.Gen, View: m.View})
	case "view_push":
		return json.Marshal(struct {
			Type string        `json:"type"`
			Gen  int           `json:"gen"`
			View *ViewSnapshot `json:"view"`
		}{Type: m.Type, Gen: m.Gen, View: m.View})
	case "fs_watch_event":
		return json.Marshal(struct {
			Type  string        `json:"type"`
			Event *FsWatchEvent `json:"event"`
		}{Type: m.Type, Event: m.Event})
	case "error":
		return json.Marshal(struct {
			Type  string             `json:"type"`
			Error *SurfaceErrorShape `json:"error"`
		}{Type: m.Type, Error: m.Error})
	default:
		type alias RpcDaemonToClient
		return json.Marshal(alias(m))
	}
}

// SkillGrantStatus summarizes whether a skill's current bundle hash has an active grant.
type SkillGrantStatus string

const (
	GrantStatusNone    SkillGrantStatus = "none"
	GrantStatusGranted SkillGrantStatus = "granted"
	GrantStatusStale   SkillGrantStatus = "stale"
)

// ApiSkillSummary is a skill entry returned by /__api/skills and /__api/permissions.
type ApiSkillSummary struct {
	Name                string                          `json:"name"`
	Description         string                          `json:"description"`
	Version             string                          `json:"version"`
	Icon                string                          `json:"icon,omitempty"`
	Source              SkillSourceKind                 `json:"source,omitempty"`
	Mode                SkillBundleMode                 `json:"mode"`
	HasUI               bool                            `json:"hasUi"`
	HasSettings         bool                            `json:"hasSettings,omitempty"`
	BundleSha256        string                          `json:"bundleSha256"`
	Capabilities        CapabilityDeclarations          `json:"capabilities"`
	GrantStatus         SkillGrantStatus                `json:"grantStatus"`
	GrantLayer          ConfigLayer                     `json:"grantLayer,omitempty"`
	RevokedLocally      bool                            `json:"revokedLocally,omitempty"`
	ByLayer             map[ConfigLayer]PermissionGrant `json:"byLayer,omitempty"`
	GrantedAt           string                          `json:"grantedAt,omitempty"`
	GrantedSha256       string                          `json:"grantedSha256,omitempty"`
	GrantedCapabilities *CapabilityDeclarations         `json:"grantedCapabilities,omitempty"`
}

// ProjectRecord is a registered project workspace entry persisted by Baba Studio.
type ProjectRecord struct {
	Slug       string `json:"slug"`
	Name       string `json:"name"`
	Path       string `json:"path"`
	AddedAt    string `json:"addedAt"`
	LastSeenAt string `json:"lastSeenAt"`
}

// ApiProjectSummary enriches ProjectRecord with live counts for /__api/projects.
type ApiProjectSummary struct {
	ProjectRecord
	DisplayPath string `json:"displayPath,omitempty"`
	IsGit       bool   `json:"isGit,omitempty"`
	IsWorktree  bool   `json:"isWorktree,omitempty"`
	Branch      string `json:"branch,omitempty"`
	RepoRoot    string `json:"repoRoot,omitempty"`
	Icon        string `json:"icon,omitempty"`
	IconColor   string `json:"iconColor,omitempty"`
	IconFgColor string `json:"iconFgColor,omitempty"`
	Exists      bool   `json:"exists"`
	SkillCount  int    `json:"skillCount"`
	OpenPages   int    `json:"openPages"`
	SavedPages  int    `json:"savedPages"`
}

// ApiProjectsResponse is returned by GET /__api/projects.
type ApiProjectsResponse struct {
	Projects           []ApiProjectSummary `json:"projects"`
	DefaultProjectSlug string              `json:"defaultProjectSlug,omitempty"`
}

// ApiAddProjectRequest is sent to POST /__api/projects.
type ApiAddProjectRequest struct {
	Path string `json:"path"`
	Name string `json:"name,omitempty"`
}

// ApiSkillsResponse is returned by GET /__api/skills.
type ApiSkillsResponse struct {
	Skills []ApiSkillSummary `json:"skills"`
}

// ApiPageSummary is a page row returned by GET /__api/pages.
type ApiPageSummary struct {
	PageID        string          `json:"pageId"`
	Skill         string          `json:"skill"`
	Title         string          `json:"title,omitempty"`
	ProjectDir    string          `json:"projectDir"`
	Runtime       PageRuntimeKind `json:"runtime"`
	Gen           int             `json:"gen"`
	Route         string          `json:"route"`
	URL           string          `json:"url"`
	StudioURL     string          `json:"studioUrl"`
	UpdatedAt     string          `json:"updatedAt"`
	HasSave       bool            `json:"hasSave"`
	SnapshotCount int             `json:"snapshotCount,omitempty"`
}

// ApiPagesResponse is returned by GET /__api/pages.
type ApiPagesResponse struct {
	Notices []PageNotice     `json:"notices"`
	Pages   []ApiPageSummary `json:"pages"`
}

// ApiOpenPageRequest is sent to POST /__api/pages/open.
type ApiOpenPageRequest struct {
	Skill      string `json:"skill"`
	PageID     string `json:"pageId,omitempty"`
	Headless   bool   `json:"headless,omitempty"`
	ProjectDir string `json:"projectDir,omitempty"`
}

// ApiOpenPageResponse is returned by POST /__api/pages/open.
type ApiOpenPageResponse struct {
	PageID    string          `json:"pageId"`
	Skill     string          `json:"skill"`
	Runtime   PageRuntimeKind `json:"runtime"`
	Gen       int             `json:"gen"`
	URL       string          `json:"url"`
	StudioURL string          `json:"studioUrl"`
	Resumed   bool            `json:"resumed"`
}

// ApiClosePageRequest is sent to POST /__api/pages/close.
type ApiClosePageRequest struct {
	PageID     string `json:"pageId"`
	ProjectDir string `json:"projectDir,omitempty"`
}

// ApiClosePageResponse is returned by POST /__api/pages/close.
type ApiClosePageResponse struct {
	OK     bool   `json:"ok"`
	PageID string `json:"pageId"`
	Gen    int    `json:"gen"`
	Saved  bool   `json:"saved"`
}

// ApiReloadPageRequest is sent to POST /__api/pages/reload.
type ApiReloadPageRequest struct {
	PageID     string `json:"pageId"`
	ProjectDir string `json:"projectDir,omitempty"`
}

// ApiReloadPageResponse is returned by POST /__api/pages/reload.
type ApiReloadPageResponse struct {
	OK           bool   `json:"ok"`
	PageID       string `json:"pageId"`
	Skill        string `json:"skill"`
	Gen          int    `json:"gen"`
	BundleSha256 string `json:"bundleSha256"`
}

// ApiListSnapshotsResponse is returned by GET /__api/pages/<target>/snapshots.
type ApiListSnapshotsResponse struct {
	PageID    string             `json:"pageId"`
	Skill     string             `json:"skill"`
	Snapshots []PageSnapshotMeta `json:"snapshots"`
}

// ApiSaveSnapshotRequest is sent to POST /__api/pages/<target>/snapshots.
type ApiSaveSnapshotRequest struct {
	Label      string `json:"label,omitempty"`
	ProjectDir string `json:"projectDir,omitempty"`
	Project    string `json:"project,omitempty"`
}

// ApiSaveSnapshotResponse is returned by POST /__api/pages/<target>/snapshots.
type ApiSaveSnapshotResponse struct {
	OK       bool             `json:"ok"`
	PageID   string           `json:"pageId"`
	Skill    string           `json:"skill"`
	Snapshot PageSnapshotMeta `json:"snapshot"`
}

// ApiRestoreSnapshotRequest is sent to POST /__api/pages/<target>/snapshots/<snapshotId>/restore.
type ApiRestoreSnapshotRequest struct {
	ProjectDir string `json:"projectDir,omitempty"`
	Project    string `json:"project,omitempty"`
}

// ApiRestoreSnapshotResponse is returned by POST /__api/pages/<target>/snapshots/<snapshotId>/restore.
type ApiRestoreSnapshotResponse struct {
	OK           bool              `json:"ok"`
	PageID       string            `json:"pageId"`
	Skill        string            `json:"skill"`
	Gen          int               `json:"gen"`
	Restored     PageSnapshotMeta  `json:"restored"`
	AutoSnapshot *PageSnapshotMeta `json:"autoSnapshot,omitempty"`
}

// ApiResetPageRequest is sent to POST /__api/pages/<target>/reset.
type ApiResetPageRequest struct {
	ProjectDir string `json:"projectDir,omitempty"`
	Project    string `json:"project,omitempty"`
}

// ApiResetPageResponse is returned by POST /__api/pages/<target>/reset.
type ApiResetPageResponse struct {
	OK           bool              `json:"ok"`
	PageID       string            `json:"pageId"`
	Skill        string            `json:"skill"`
	Gen          int               `json:"gen"`
	AutoSnapshot *PageSnapshotMeta `json:"autoSnapshot,omitempty"`
}

// ApiDeleteSnapshotResponse is returned by DELETE /__api/pages/<target>/snapshots/<snapshotId>.
type ApiDeleteSnapshotResponse struct {
	OK         bool   `json:"ok"`
	PageID     string `json:"pageId"`
	SnapshotID string `json:"snapshotId"`
	Removed    bool   `json:"removed"`
}

// ApiViewRequest is sent to POST /__api/view.
type ApiViewRequest struct {
	PageID     string `json:"pageId"`
	Route      string `json:"route"`
	Full       bool   `json:"full,omitempty"`
	ProjectDir string `json:"projectDir,omitempty"`
}

// ApiViewResponse is returned by POST /__api/view.
type ApiViewResponse struct {
	PageID  string         `json:"pageId"`
	Skill   string         `json:"skill"`
	Notices []PageNotice   `json:"notices"`
	Result  ViewReadResult `json:"result"`
}

// ApiActRequest is sent to POST /__api/act.
type ApiActRequest struct {
	PageID     string `json:"pageId"`
	Handle     string `json:"handle"`
	Payload    any    `json:"payload,omitempty"`
	Gen        int    `json:"gen"`
	Route      string `json:"route,omitempty"`
	ProjectDir string `json:"projectDir,omitempty"`
}

// ApiActResponse represents 200 OK, 422 Refusal, or 409 Conflict responses from POST /__api/act.
type ApiActResponse struct {
	OK          bool            `json:"ok"`
	Status      int             `json:"status"`
	PageID      string          `json:"pageId"`
	Skill       string          `json:"skill"`
	Gen         int             `json:"gen,omitempty"`
	Quiet       bool            `json:"quiet,omitempty"`
	Route       string          `json:"route,omitempty"`
	Summary     string          `json:"summary,omitempty"`
	Reason      string          `json:"reason,omitempty"`
	ExpectedGen int             `json:"expectedGen,omitempty"`
	CurrentGen  int             `json:"currentGen,omitempty"`
	Diff        *ViewDiff       `json:"diff,omitempty"`
	View        *ViewReadResult `json:"view,omitempty"`
	ViewSnap    *ViewSnapshot   `json:"-"`
	Notices     []PageNotice    `json:"notices"`
	// JournalInvite is set on the refusal or conflict that completes a friction streak: the moment to ask why.
	JournalInvite bool `json:"journalInvite,omitempty"`
}

// MarshalJSON emits exact 200/422/409 response shapes matching TypeScript ApiActResponse.
func (r ApiActResponse) MarshalJSON() ([]byte, error) {
	notices := r.Notices
	if notices == nil {
		notices = []PageNotice{}
	}
	switch r.Status {
	case 200:
		return json.Marshal(struct {
			OK      bool            `json:"ok"`
			Status  int             `json:"status"`
			PageID  string          `json:"pageId"`
			Skill   string          `json:"skill"`
			Gen     int             `json:"gen"`
			Quiet   bool            `json:"quiet"`
			Route   string          `json:"route,omitempty"`
			Summary string          `json:"summary,omitempty"`
			Notices []PageNotice    `json:"notices"`
			View    *ViewReadResult `json:"view,omitempty"`
		}{
			OK: true, Status: 200, PageID: r.PageID, Skill: r.Skill,
			Gen: r.Gen, Quiet: r.Quiet, Route: r.Route, Summary: r.Summary,
			Notices: notices, View: r.View,
		})
	case 422:
		return json.Marshal(struct {
			OK      bool         `json:"ok"`
			Status  int          `json:"status"`
			PageID  string       `json:"pageId"`
			Skill   string       `json:"skill"`
			Gen     int          `json:"gen"`
			Reason  string       `json:"reason"`
			Notices []PageNotice `json:"notices"`
			Invite  bool         `json:"journalInvite,omitempty"`
		}{
			OK: false, Status: 422, PageID: r.PageID, Skill: r.Skill,
			Gen: r.Gen, Reason: r.Reason, Notices: notices, Invite: r.JournalInvite,
		})
	case 409:
		return json.Marshal(struct {
			OK          bool          `json:"ok"`
			Status      int           `json:"status"`
			PageID      string        `json:"pageId"`
			Skill       string        `json:"skill"`
			ExpectedGen int           `json:"expectedGen"`
			CurrentGen  int           `json:"currentGen"`
			Diff        *ViewDiff     `json:"diff,omitempty"`
			View        *ViewSnapshot `json:"view,omitempty"`
			Notices     []PageNotice  `json:"notices"`
			Invite      bool          `json:"journalInvite,omitempty"`
		}{
			OK: false, Status: 409, PageID: r.PageID, Skill: r.Skill,
			ExpectedGen: r.ExpectedGen, CurrentGen: r.CurrentGen,
			Diff: r.Diff, View: r.ViewSnap, Notices: notices, Invite: r.JournalInvite,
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
	PageID  string `json:"pageId"`
	Route   string `json:"route,omitempty"`
	Full    bool   `json:"full,omitempty"`
	Handle  string `json:"handle,omitempty"`
	Payload any    `json:"payload,omitempty"`
}

// ApiBatchRequest is sent to POST /__api/batch.
type ApiBatchRequest struct {
	StartGen   *int           `json:"startGen,omitempty"`
	ProjectDir string         `json:"projectDir,omitempty"`
	Steps      []ApiBatchStep `json:"steps"`
}

// ApiBatchStepResult is the outcome of one step in ApiBatchResponse.
type ApiBatchStepResult struct {
	Index  int                `json:"index"`
	Step   ApiBatchStep       `json:"step"`
	OK     bool               `json:"ok"`
	Status int                `json:"status"`
	Gen    *int               `json:"gen,omitempty"`
	View   *ViewReadResult    `json:"view,omitempty"`
	Act    *ApiActResponse    `json:"act,omitempty"`
	Error  *SurfaceErrorShape `json:"error,omitempty"`
}

// ApiBatchResponse is returned by POST /__api/batch.
type ApiBatchResponse struct {
	OK      bool                 `json:"ok"`
	Notices []PageNotice         `json:"notices"`
	Results []ApiBatchStepResult `json:"results"`
}

// ApiPermitRequest is sent to POST /__api/permissions/permit.
type ApiPermitRequest struct {
	Skill        string                  `json:"skill"`
	ProjectDir   string                  `json:"projectDir,omitempty"`
	Project      string                  `json:"project,omitempty"`
	Layer        ConfigLayer             `json:"layer,omitempty"`
	Capabilities *CapabilityDeclarations `json:"capabilities,omitempty"`
}

// ApiPermitResponse is returned by POST /__api/permissions/permit.
type ApiPermitResponse struct {
	Skill        string                 `json:"skill"`
	BundleSha256 string                 `json:"bundleSha256"`
	Mode         SkillBundleMode        `json:"mode"`
	Layer        ConfigLayer            `json:"layer,omitempty"`
	Capabilities CapabilityDeclarations `json:"capabilities"`
	GrantedAt    string                 `json:"grantedAt"`
}

// ApiRevokeRequest is sent to POST /__api/permissions/revoke.
type ApiRevokeRequest struct {
	Skill      string      `json:"skill"`
	ProjectDir string      `json:"projectDir,omitempty"`
	Project    string      `json:"project,omitempty"`
	Layer      ConfigLayer `json:"layer,omitempty"`
	ResetLocal bool        `json:"resetLocal,omitempty"`
}

// ApiRevokeResponse is returned by POST /__api/permissions/revoke.
type ApiRevokeResponse struct {
	OK    bool        `json:"ok"`
	Skill string      `json:"skill"`
	Layer ConfigLayer `json:"layer,omitempty"`
}

// PendingPermissionAlert records a recently denied syscall awaiting human approval in Studio.
type PendingPermissionAlert struct {
	Skill      string          `json:"skill"`
	PageID     string          `json:"pageId"`
	Capability CapabilityName  `json:"capability"`
	Target     string          `json:"target"`
	Reason     string          `json:"reason"`
	At         string          `json:"at"`
	ProjectDir string          `json:"projectDir,omitempty"`
	Source     SkillSourceKind `json:"source,omitempty"`
}

// ApiPermissionsResponse is returned by GET /__api/permissions.
type ApiPermissionsResponse struct {
	Scope       string                   `json:"scope,omitempty"`
	ProjectSlug string                   `json:"projectSlug,omitempty"`
	Files       *PermissionLayerFiles    `json:"files,omitempty"`
	Skills      []ApiSkillSummary        `json:"skills"`
	Pending     []PendingPermissionAlert `json:"pending"`
}

// ApiAuditResponse is returned by GET /__api/audit.
type ApiAuditResponse struct {
	PageID      string                `json:"pageId,omitempty"`
	Skill       string                `json:"skill,omitempty"`
	Scope       string                `json:"scope,omitempty"`
	ProjectSlug string                `json:"projectSlug,omitempty"`
	Events      []AuditEvent          `json:"events"`
	Journal     []JournalEntry        `json:"journal"`
	Report      DiagnosticReport      `json:"report"`
	Settings    *LayeredAuditSettings `json:"settings,omitempty"`
}

// ApiAuditSettingsPatchRequest is sent to PATCH /__api/audit/settings.
type ApiAuditSettingsPatchRequest struct {
	AuditSettingsPatch
	Layer      ConfigLayer `json:"layer,omitempty"`
	Project    string      `json:"project,omitempty"`
	ProjectDir string      `json:"projectDir,omitempty"`
	Reset      bool        `json:"reset,omitempty"`
}

// ApiDiagnoseResponse is returned by GET /__api/diagnose.
type ApiDiagnoseResponse struct {
	PageID string           `json:"pageId,omitempty"`
	Report DiagnosticReport `json:"report"`
}

// HostRunMode reports whether the daemon is running ephemerally or as an installed service.
type HostRunMode string

const (
	HostRunModeEphemeral HostRunMode = "ephemeral"
	HostRunModeService   HostRunMode = "service"
)

// ServiceManagerKind identifies the OS background service manager.
type ServiceManagerKind string

const (
	ServiceManagerSystemd ServiceManagerKind = "systemd"
	ServiceManagerLaunchd ServiceManagerKind = "launchd"
	ServiceManagerNone    ServiceManagerKind = "none"
)

// ServiceStatus describes the host background service installation and runtime status.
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

// HostHealth reports live daemon memory, CPU, page, and SSE health metrics.
type HostHealth struct {
	Status             string  `json:"status"`
	RSSBytes           int64   `json:"rssBytes"`
	HeapUsedBytes      int64   `json:"heapUsedBytes"`
	HeapTotalBytes     int64   `json:"heapTotalBytes"`
	CPUPercent         float64 `json:"cpuPercent"`
	OpenPages          int     `json:"openPages"`
	BrowserPages       int     `json:"browserPages"`
	HeadlessPages      int     `json:"headlessPages"`
	SSEClients         int     `json:"sseClients"`
	PendingPermissions int     `json:"pendingPermissions"`
}

// ApiStatusResponse is returned by GET /__api/status.
type ApiStatusResponse struct {
	PID             int           `json:"pid"`
	Port            int           `json:"port"`
	Version         string        `json:"version"`
	Home            string        `json:"home"`
	UptimeMs        int64         `json:"uptimeMs"`
	HeadlessBackend string        `json:"headlessBackend"`
	Mode            HostRunMode   `json:"mode"`
	Service         ServiceStatus `json:"service"`
	Health          HostHealth    `json:"health"`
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
	Mode    HostRunMode `json:"mode"`
	Message string      `json:"message"`
}

// StudioEventKind categorizes server-sent events broadcast to Baba Studio UI clients.
type StudioEventKind string

const (
	StudioEventPagesChanged       StudioEventKind = "pages_changed"
	StudioEventSnapshotsChanged   StudioEventKind = "snapshots_changed"
	StudioEventProjectsChanged    StudioEventKind = "projects_changed"
	StudioEventSkillsChanged      StudioEventKind = "skills_changed"
	StudioEventPermissionsChanged StudioEventKind = "permissions_changed"
	StudioEventSettingsChanged    StudioEventKind = "settings_changed"
	StudioEventAuditEvent         StudioEventKind = "audit_event"
	StudioEventPageReloaded       StudioEventKind = "page_reloaded"
	StudioEventPermissionDenied   StudioEventKind = "permission_denied"
)

// StudioEvent is an SSE event envelope pushed by /__api/events.
type StudioEvent struct {
	Type    StudioEventKind `json:"type"`
	At      string          `json:"at"`
	Payload any             `json:"payload,omitempty"`
}

// FsDirectoryEntry describes a candidate project directory shown in the Studio picker.
type FsDirectoryEntry struct {
	Name        string `json:"name"`
	Path        string `json:"path"`
	DisplayPath string `json:"displayPath"`
	IsGit       bool   `json:"isGit"`
	IsWorktree  bool   `json:"isWorktree"`
	Branch      string `json:"branch,omitempty"`
	SkillCount  int    `json:"skillCount"`
	BabaCount   int    `json:"babaCount"`
	UpdatedAt   string `json:"updatedAt,omitempty"`
}

// FsBreadcrumb is a clickable path segment in ApiFsBrowseResponse.
type FsBreadcrumb struct {
	Label string `json:"label"`
	Path  string `json:"path"`
}

// ApiFsDiscoverResponse is returned by GET /__api/fs/discover.
type ApiFsDiscoverResponse struct {
	HomeDir               string             `json:"homeDir"`
	NativePickerSupported bool               `json:"nativePickerSupported"`
	Projects              []FsDirectoryEntry `json:"projects"`
}

// ApiFsBrowseResponse is returned by GET /__api/fs/browse.
type ApiFsBrowseResponse struct {
	HomeDir     string             `json:"homeDir"`
	Dir         string             `json:"dir"`
	DisplayDir  string             `json:"displayDir"`
	ParentDir   *string            `json:"parentDir"`
	Prefix      string             `json:"prefix"`
	Exists      bool               `json:"exists"`
	Current     *FsDirectoryEntry  `json:"current,omitempty"`
	Breadcrumbs []FsBreadcrumb     `json:"breadcrumbs"`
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
