// What a baba's folder and the data folder hold: its state, code, claim, and the running daemon's own record.
package contracts

// SaveEnvelope is a baba's state.json: what it remembers, and what the host knows about it.
type SaveEnvelope struct {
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
	// State is what the program dumped, or nil for a baba that starts clean.
	State any `json:"state"`
}

// Changed says whether anything happened in this baba. One that was only opened is not kept.
func (e *SaveEnvelope) Changed() bool {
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

// RuntimeClaim is a baba's runtime.json: the host that runs it now. A claim whose host is gone is free to take.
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
	Save         *SaveEnvelope
	CanUndo      bool
	UpdateFailed string
	Claim        *RuntimeClaim
}

// BlueprintState is the state a blueprint shares between its babas in one home. Version changes with the content, so a
// write that names an older version is refused.
type BlueprintState struct {
	State   any    `json:"state"`
	Version string `json:"version"`
}

// DaemonInfo is written to daemon.json while the Baba Studio host daemon is running.
type DaemonInfo struct {
	PID       int    `json:"pid"`
	Port      int    `json:"port"`
	Version   string `json:"version"`
	Token     string `json:"token"`
	StartedAt string `json:"startedAt"`
	DataDir   string `json:"dataDir"`
}
