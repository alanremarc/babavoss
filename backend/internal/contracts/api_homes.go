// HTTP bodies for homes and their skills, and for finding a folder to add as a home.
package contracts

// ApiHomeSummary enriches HomeRecord with live counts for /__api/homes.
type ApiHomeSummary struct {
	HomeRecord
	DisplayPath string `json:"displayPath,omitempty"`
	IsGit       bool   `json:"isGit,omitempty"`
	IsWorktree  bool   `json:"isWorktree,omitempty"`
	Branch      string `json:"branch,omitempty"`
	RepoRoot    string `json:"repoRoot,omitempty"`
	Exists      bool   `json:"exists"`
	// Address names the home from the outside in: "voss/home", where a git worktree is "repository@branch".
	Address    string `json:"address,omitempty"`
	SkillCount int    `json:"skillCount"`
	OpenBabas  int    `json:"openBabas"`
	SavedBabas int    `json:"savedBabas"`
}

// ApiHomesResponse is returned by GET /__api/homes.
type ApiHomesResponse struct {
	Homes []ApiHomeSummary `json:"homes"`
	// Worktrees are the checkouts of the homes' repositories that no home was opened in yet.
	Worktrees []ApiWorktree `json:"worktrees,omitempty"`
}

// ApiWorktree is a checkout of a repository that is no home yet. The main one is no worktree.
type ApiWorktree struct {
	Name        string `json:"name"`
	Path        string `json:"path"`
	DisplayPath string `json:"displayPath"`
	IsWorktree  bool   `json:"isWorktree,omitempty"`
	Branch      string `json:"branch,omitempty"`
	RepoRoot    string `json:"repoRoot"`
}

// ApiAddHomeRequest is sent to POST /__api/homes.
type ApiAddHomeRequest struct {
	Path string `json:"path"`
	Name string `json:"name,omitempty"`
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

// ApiPlaceResponse is returned by GET /__api/place?path=<typed path>: a folder that can be opened as a home, or a
// firmware file a baba can be made from. Anything else is a 404.
type ApiPlaceResponse struct {
	Kind        PlaceKind `json:"kind"`
	Path        string    `json:"path"`
	DisplayPath string    `json:"displayPath"`
	// Name is the folder's, or what the firmware calls itself.
	Name string `json:"name"`
	// Description says when to make a baba from the firmware.
	Description string `json:"description,omitempty"`
	HasUI       bool   `json:"hasUi,omitempty"`
	// Slug names the home when the folder is one already.
	Slug       string `json:"slug,omitempty"`
	IsWorktree bool   `json:"isWorktree,omitempty"`
	Branch     string `json:"branch,omitempty"`
	RepoRoot   string `json:"repoRoot,omitempty"`
}
