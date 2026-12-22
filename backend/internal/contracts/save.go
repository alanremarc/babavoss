// Per-task auto-checkpoint save envelope and daemon runtime metadata contracts.
package contracts

// SaveEnvelope is the on-disk JSON checkpoint stored at saves/<taskId>.save.json.
type SaveEnvelope struct {
	SchemaVersion int    `json:"schemaVersion"`
	TaskID        string `json:"taskId"`
	Skill         string `json:"skill"`
	Title         string `json:"title,omitempty"`
	ProjectDir    string `json:"projectDir"`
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
	Home      string `json:"home"`
}
