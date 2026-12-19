// Per-task auto-checkpoint save envelope, named/auto snapshots, and daemon runtime metadata contracts.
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

// TaskSnapshotMeta describes one saved snapshot of a singleton skill task.
type TaskSnapshotMeta struct {
	ID         string `json:"id"`
	TaskID     string `json:"taskId"`
	Skill      string `json:"skill"`
	ProjectDir string `json:"projectDir"`
	Label      string `json:"label,omitempty"`
	Auto       bool   `json:"auto,omitempty"`
	Title      string `json:"title,omitempty"`
	Gen        int    `json:"gen"`
	CreatedAt  string `json:"createdAt"`
}

// TaskSnapshotFile is the on-disk JSON payload stored at snapshots/<taskId>/<snapshotId>.snapshot.json.
type TaskSnapshotFile struct {
	SchemaVersion int              `json:"schemaVersion"`
	Meta          TaskSnapshotMeta `json:"meta"`
	State         any              `json:"state"`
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
