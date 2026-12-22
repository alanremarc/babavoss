// Per-baba auto-checkpoint save envelope and daemon runtime metadata contracts.
package contracts

// SaveEnvelope is the on-disk JSON checkpoint stored at saves/<babaId>.save.json.
type SaveEnvelope struct {
	SchemaVersion int    `json:"schemaVersion"`
	BabaID        string `json:"babaId"`
	Skill         string `json:"skill"`
	Title         string `json:"title,omitempty"`
	HomeDir       string `json:"homeDir"`
	Gen           int    `json:"gen"`
	SavedAt       string `json:"savedAt"`
	State         any    `json:"state"`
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
