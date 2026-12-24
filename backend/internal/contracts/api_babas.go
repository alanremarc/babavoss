// HTTP bodies to list, start, open, fork, close, reload, reset, name, and draw babas.
package contracts

// ApiBabaSummary is a baba row returned by GET /__api/babas.
type ApiBabaSummary struct {
	BabaID string `json:"babaId"`
	Tool   string `json:"tool"`
	Title  string `json:"title,omitempty"`
	// Folder is the folder the baba points at.
	Folder    string     `json:"folder"`
	Status    BabaStatus `json:"status"`
	Open      bool       `json:"open,omitempty"`
	Gen       int        `json:"gen"`
	Route     string     `json:"route"`
	URL       string     `json:"url"`
	StudioURL string     `json:"studioUrl"`
	UpdatedAt string     `json:"updatedAt"`
	Saved     bool       `json:"saved"`
	// CanUndo says that the baba has a snapshot to put back.
	CanUndo bool `json:"canUndo,omitempty"`
	// Name is who the baba is, from its birth. Title is what it is about now.
	Name string `json:"name,omitempty"`
	// Avatar and FirmwareAvatar are the addresses of the two images that make up its pill.
	Avatar         string `json:"avatar"`
	FirmwareAvatar string `json:"firmwareAvatar"`

	Change *BabaChange `json:"change,omitempty"`
	// Waits says why the firmware at the baba's path cannot run it now. It is empty for a baba that can run.
	Waits string `json:"waits,omitempty"`
	// RunsElsewhere is set while another voss runs this baba.
	RunsElsewhere bool `json:"runsElsewhere,omitempty"`
	// Address names the baba from the outside in: "voss/baba".
	Address string `json:"address"`
}

// ApiBabasResponse is returned by GET /__api/babas.
type ApiBabasResponse struct {
	Notices []BabaNotice     `json:"notices"`
	Babas   []ApiBabaSummary `json:"babas"`
}

// ApiAddressResponse is returned by GET /__api/address?target=<address>. BabaID is empty when a single
// word names no baba, for it may be a tool.
type ApiAddressResponse struct {
	BabaID string `json:"babaId"`
}

// ApiNewBabaRequest is sent to POST /__api/babas. A new baba starts from a tool of its folder, by name, or from the firmware
// at the absolute path File.
type ApiNewBabaRequest struct {
	Tool string `json:"tool,omitempty"`
	File string `json:"file,omitempty"`
	// Folder is the folder the baba points at.
	Folder string `json:"folder,omitempty"`
}

// ApiForkBabaRequest is the body of POST /__api/babas/<babaId>/fork. Without a gen the fork starts from the present state,
// and else from the snapshot of that gen.
type ApiForkBabaRequest struct {
	Gen *int `json:"gen,omitempty"`
}

// ApiOpenBabaResponse says how a baba stands and where to reach it. It is returned by POST /__api/babas for a new baba, by
// POST /__api/babas/<babaId>/fork for the fork, and by POST /__api/babas/<babaId>/open and /give for the baba itself.
type ApiOpenBabaResponse struct {
	BabaID    string     `json:"babaId"`
	Tool      string     `json:"tool"`
	Name      string     `json:"name,omitempty"`
	Status    BabaStatus `json:"status"`
	Gen       int        `json:"gen"`
	URL       string     `json:"url"`
	StudioURL string     `json:"studioUrl"`
	Version   string     `json:"version,omitempty"` // of the firmware it runs, or ran last
	Waits     string     `json:"waits,omitempty"`   // why the baba cannot run now
}

// ApiGiveRequest is the body of POST /__api/babas/<babaId>/give. File is the absolute path of a firmware.
type ApiGiveRequest struct {
	File string `json:"file"`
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
	OK     bool   `json:"ok"`
	BabaID string `json:"babaId"`
	Tool   string `json:"tool"`
	Gen    int    `json:"gen"`
	// Version is the firmware at the baba's path now, or empty when none can be read there.
	Version string `json:"version"`
	// Waits says why that firmware cannot run the baba.
	Waits string `json:"waits,omitempty"`
}

// ApiResetBabaResponse is returned by POST /__api/babas/<babaId>/reset.
type ApiResetBabaResponse struct {
	OK     bool   `json:"ok"`
	BabaID string `json:"babaId"`
	Tool   string `json:"tool"`
	Gen    int    `json:"gen"`
	// CanUndo says that the baba has a snapshot to put back.
	CanUndo bool `json:"canUndo"`
	// Waits says why the firmware at the baba's path cannot run it.
	Waits string `json:"waits,omitempty"`
}

// ApiUndoRequest is the body of POST /__api/babas/<babaId>/undo. Without a gen the newest snapshot is put back.
type ApiUndoRequest struct {
	Gen *int `json:"gen,omitempty"`
}

// ApiUndoResponse is returned by POST /__api/babas/<babaId>/undo.
type ApiUndoResponse struct {
	OK     bool   `json:"ok"`
	BabaID string `json:"babaId"`
	Tool   string `json:"tool"`
	Gen    int    `json:"gen"`
	// Version is the firmware that opened the snapshot, the one at the baba's path, and Snapshot is what was put back.
	Version  string      `json:"version"`
	Snapshot ApiSnapshot `json:"snapshot"`
	// CanUndo says that the state the undo replaced is kept, so another undo brings it back.
	CanUndo bool `json:"canUndo"`
	// Waits says why the firmware at the baba's path cannot run it.
	Waits string `json:"waits,omitempty"`
}

// ApiSnapshot is one snapshot of a baba, without its state.
type ApiSnapshot struct {
	Gen     int            `json:"gen"`
	TakenAt string         `json:"takenAt"`
	Reason  SnapshotReason `json:"reason"`
	// Version is the firmware that wrote the state, or empty when the state names none.
	Version string `json:"version"`
}

// ApiSnapshotsResponse is returned by GET /__api/babas/<babaId>/snapshots, the newest snapshot first.
type ApiSnapshotsResponse struct {
	BabaID    string        `json:"babaId"`
	Snapshots []ApiSnapshot `json:"snapshots"`
}

// ApiRenameBabaRequest is the body of POST /__api/babas/<babaId>/rename. An empty name brings back the one from birth.
type ApiRenameBabaRequest struct {
	Name string `json:"name"`
}

// ApiRenameBabaResponse is returned by POST /__api/babas/<babaId>/rename.
type ApiRenameBabaResponse struct {
	OK     bool   `json:"ok"`
	BabaID string `json:"babaId"`
	Name   string `json:"name,omitempty"`
}

// ApiAvatarBabaRequest is the body of POST /__api/babas/<babaId>/avatar. Without an SVG the baba gets a newly drawn avatar.
type ApiAvatarBabaRequest struct {
	SVG string `json:"svg,omitempty"`
}

// ApiAvatarBabaResponse is returned by POST /__api/babas/<babaId>/avatar.
type ApiAvatarBabaResponse struct {
	OK     bool   `json:"ok"`
	BabaID string `json:"babaId"`
	Name   string `json:"name,omitempty"`
	// Problem says why the firmware's own rule was not used.
	Problem string `json:"problem,omitempty"`
}
