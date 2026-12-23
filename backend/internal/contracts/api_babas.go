// HTTP bodies to list, open, close, reload, reset, name, and draw babas.
package contracts

// ApiHomeRequest names the home a request is about: its slug or its folder. The routes about one baba take it as
// their body when they need nothing else.
type ApiHomeRequest struct {
	Home    string `json:"home,omitempty"`
	HomeDir string `json:"homeDir,omitempty"`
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

// ApiBabasResponse is returned by GET /__api/babas.
type ApiBabasResponse struct {
	Notices []BabaNotice     `json:"notices"`
	Babas   []ApiBabaSummary `json:"babas"`
}

// ApiAddressResponse is returned by GET /__api/address?target=<address>&homeDir=<dir>. BabaID is empty when a single
// word names no baba, for it may be a skill.
type ApiAddressResponse struct {
	BabaID string `json:"babaId"`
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

// ApiGiveRequest is sent to POST /__api/give. File is the absolute path of a firmware. Without To, the voss makes a new
// baba from it in the home; with To, that baba takes it as its firmware.
type ApiGiveRequest struct {
	File    string `json:"file"`
	To      string `json:"to,omitempty"`
	Home    string `json:"home,omitempty"`
	HomeDir string `json:"homeDir,omitempty"`
}

// ApiGiveResponse is returned by POST /__api/give: the baba that has the firmware now.
type ApiGiveResponse struct {
	ApiOpenBabaResponse
	Version string `json:"version"`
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
	OK      bool   `json:"ok"`
	BabaID  string `json:"babaId"`
	Skill   string `json:"skill"`
	Gen     int    `json:"gen"`
	Version string `json:"version"`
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
