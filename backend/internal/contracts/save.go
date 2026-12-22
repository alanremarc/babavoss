// Per-baba auto-checkpoint save envelope and daemon runtime metadata contracts.
package contracts

// SaveEnvelope is a baba's state.json: what it remembers, and what the host knows about it.
type SaveEnvelope struct {
	SchemaVersion int    `json:"schemaVersion"`
	BabaID        string `json:"babaId"`
	Skill         string `json:"skill"`
	// Name is given by a person or an agent and wins over Title, which the program's view gives.
	Name    string `json:"name,omitempty"`
	Title   string `json:"title,omitempty"`
	HomeDir string `json:"homeDir"`
	Gen     int    `json:"gen"`
	SavedAt string `json:"savedAt"`
	// Change is the last accepted action that altered the state.
	Change *BabaChange `json:"change,omitempty"`
	State  any         `json:"state"`
}

// BabaChange says who changed a baba last, how, and when.
type BabaChange struct {
	By     AuditActor `json:"by"`
	Action string     `json:"action"`
	// Summary is the program's own sentence about the change, when it gave one.
	Summary string `json:"summary,omitempty"`
	At      string `json:"at"`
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
