// What a baba's folder and the data folder hold: its state, code, claim, and the running voss's own record.
package contracts

// SavedBaba is a baba's state.json: what it remembers, and what the voss knows about it.
type SavedBaba struct {
	SchemaVersion int    `json:"schemaVersion"`
	BabaID        string `json:"babaId"`
	Skill         string `json:"skill"`
	// Name and Avatar, a square SVG, are given at birth and stay. Title is what the program's view calls its subject.
	Name   string `json:"name,omitempty"`
	Avatar string `json:"avatar,omitempty"`
	Title  string `json:"title,omitempty"`
	// Chosen says that a person or an agent picked the name or the avatar after birth.
	Chosen bool `json:"chosen,omitempty"`
	// HomeDir is where the folder lies when it is read. The written path is a note only: a home can move.
	HomeDir string `json:"homeDir"`
	Gen     int    `json:"gen"`
	SavedAt string `json:"savedAt"`
	// Change is the last accepted action that altered the state.
	Change *BabaChange `json:"change,omitempty"`
	// Form names the shape of the body in State, and Version is the hash of the firmware that wrote it. Both are empty when
	// the body was written before forms existed, or when there is none.
	Form    string `json:"form,omitempty"`
	Version string `json:"version,omitempty"`
	// State is the body: what the program dumped, or nil for a baba that starts clean.
	State any `json:"state"`
}

// Changed says whether anything happened in this baba. One that was only opened is not kept.
func (e *SavedBaba) Changed() bool {
	return e != nil && (e.Gen > 0 || e.Chosen)
}

// Birth is what a baba gets once, when it is born.
type Birth struct {
	Name   string `json:"name,omitempty"`
	Avatar string `json:"avatar,omitempty"`
}

// BirthInput is what a blueprint's own birth rule decides from. The same input must give the same birth.
type BirthInput struct {
	Seed string `json:"seed"`
	// Taken holds the names of the other babas in the home.
	Taken []string `json:"taken"`
}

// BabaChange says who changed a baba last, how, and when.
type BabaChange struct {
	By     AuditActor `json:"by"`
	Action string     `json:"action"`
	// Summary is the program's own sentence about the change, when it gave one.
	Summary string `json:"summary,omitempty"`
	At      string `json:"at"`
}

// RuntimeClaim is a baba's runtime.json: the voss that runs it now. A claim whose voss is gone is free to take.
type RuntimeClaim struct {
	PID       int    `json:"pid"`
	StartedAt string `json:"startedAt"`
	Port      int    `json:"port"`
}

// BabaCode names the program in a baba's code folder.
type BabaCode struct {
	BundleSha256 string            `json:"bundleSha256"`
	Manifest     BlueprintManifest `json:"manifest"`
	// Avatar is the blueprint's own square SVG, or empty when its author drew none.
	Avatar string `json:"avatar,omitempty"`
}

// FailedUpdate names blueprint code a baba could not take, so that only different code is tried again.
type FailedUpdate struct {
	BundleSha256 string `json:"bundleSha256"`
	Reason       string `json:"reason"`
}

// StoredBaba is one baba folder, as a list needs it. Save is nil for a baba that never saved.
type StoredBaba struct {
	BabaID       string
	HomeDir      string
	Save         *SavedBaba
	CanUndo      bool
	UpdateFailed string
	Claim        *RuntimeClaim
}

// VossInfo is written to voss.json while the voss runs.
type VossInfo struct {
	PID       int    `json:"pid"`
	Port      int    `json:"port"`
	Version   string `json:"version"`
	Token     string `json:"token"`
	StartedAt string `json:"startedAt"`
	DataDir   string `json:"dataDir"`
}

// HomeRecord is a registered home entry persisted by Baba Studio.
type HomeRecord struct {
	Slug       string `json:"slug"`
	Name       string `json:"name"`
	Path       string `json:"path"`
	AddedAt    string `json:"addedAt"`
	LastSeenAt string `json:"lastSeenAt"`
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
