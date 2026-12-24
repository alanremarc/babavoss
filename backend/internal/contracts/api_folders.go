// HTTP bodies for the folders babas point at, the skills in them, and what a typed path leads to.
package contracts

// ApiFolder is a folder as Studio lists it.
type ApiFolder struct {
	Name        string `json:"name"`
	Path        string `json:"path"`
	DisplayPath string `json:"displayPath"`
	// Missing says that babas still point at the folder, and it is gone.
	Missing bool `json:"missing,omitempty"`
	// Branch and RepoRoot are empty without git. RepoRoot is the main checkout, also for a worktree.
	IsWorktree bool   `json:"isWorktree,omitempty"`
	Branch     string `json:"branch,omitempty"`
	RepoRoot   string `json:"repoRoot,omitempty"`
}

// ApiFoldersResponse is returned by GET /__api/folders?homeDir=<dir>.
type ApiFoldersResponse struct {
	// Folders are those that babas point at, the one with the newest change first, and the one asked for.
	Folders []ApiFolder `json:"folders"`
	// Worktrees are the other checkouts of their repositories, which no baba points at.
	Worktrees []ApiFolder `json:"worktrees"`
}

// ApiSkillSummary is a skill entry returned by /__api/skills.
type ApiSkillSummary struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	// Version is git's hash of the firmware file. VersionLabel is what its author calls it.
	Version      string          `json:"version"`
	VersionLabel string          `json:"versionLabel,omitempty"`
	Path         string          `json:"path"`
	Source       SkillSourceKind `json:"source,omitempty"`
	HasUI        bool            `json:"hasUi"`
	Avatar       string          `json:"avatar"`
	HasSettings  bool            `json:"hasSettings,omitempty"`
	Paths        DeclaredPaths   `json:"paths"`
	// Broken says why the file cannot be used, or is empty.
	Broken string `json:"broken,omitempty"`
}

// ApiSkillsResponse is returned by GET /__api/skills.
type ApiSkillsResponse struct {
	Skills []ApiSkillSummary `json:"skills"`
}

// PlaceKind says what a typed path leads to.
type PlaceKind string

const (
	PlaceFolder   PlaceKind = "folder"
	PlaceFirmware PlaceKind = "firmware"
)

// ApiPlaceResponse is returned by GET /__api/place?path=<typed path>: a folder, or a firmware file a baba can be made from. Anything else is a 404.
type ApiPlaceResponse struct {
	Kind        PlaceKind `json:"kind"`
	Path        string    `json:"path"`
	DisplayPath string    `json:"displayPath"`
	// Name is the folder's, or what the firmware calls itself.
	Name string `json:"name"`
	// Description says when to make a baba from the firmware.
	Description string `json:"description,omitempty"`
	HasUI       bool   `json:"hasUi,omitempty"`
	IsWorktree  bool   `json:"isWorktree,omitempty"`
	Branch      string `json:"branch,omitempty"`
	RepoRoot    string `json:"repoRoot,omitempty"`
}
