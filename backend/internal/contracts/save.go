// Per-page auto-checkpoint save envelope, named/auto snapshots, and daemon runtime metadata contracts.
package contracts

// SaveEnvelope is the on-disk JSON checkpoint stored at saves/<pageId>.save.json.
type SaveEnvelope struct {
	SchemaVersion int    `json:"schemaVersion"`
	PageID        string `json:"pageId"`
	Skill         string `json:"skill"`
	Title         string `json:"title,omitempty"`
	ProjectDir    string `json:"projectDir"`
	Gen           int    `json:"gen"`
	SavedAt       string `json:"savedAt"`
	State         any    `json:"state"`
}

// PageSnapshotMeta describes one saved snapshot of a singleton skill page.
type PageSnapshotMeta struct {
	ID         string `json:"id"`
	PageID     string `json:"pageId"`
	Skill      string `json:"skill"`
	ProjectDir string `json:"projectDir"`
	Label      string `json:"label,omitempty"`
	Auto       bool   `json:"auto,omitempty"`
	Title      string `json:"title,omitempty"`
	Gen        int    `json:"gen"`
	CreatedAt  string `json:"createdAt"`
}

// PageSnapshotFile is the on-disk JSON payload stored at snapshots/<pageId>/<snapshotId>.snapshot.json.
type PageSnapshotFile struct {
	SchemaVersion int              `json:"schemaVersion"`
	Meta          PageSnapshotMeta `json:"meta"`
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
