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

// FsDirectoryEntry describes a candidate home directory shown in the voss's sheet.
type FsDirectoryEntry struct {
	Name        string `json:"name"`
	Path        string `json:"path"`
	DisplayPath string `json:"displayPath"`
	IsGit       bool   `json:"isGit"`
	IsWorktree  bool   `json:"isWorktree"`
	Branch      string `json:"branch,omitempty"`
	RepoRoot    string `json:"repoRoot,omitempty"`
	SkillCount  int    `json:"skillCount"`
	BabaCount   int    `json:"babaCount"`
	UpdatedAt   string `json:"updatedAt,omitempty"`
}

// ApiFsDiscoverResponse is returned by GET /__api/fs/discover.
type ApiFsDiscoverResponse struct {
	UserHomeDir           string             `json:"userHomeDir"`
	NativePickerSupported bool               `json:"nativePickerSupported"`
	Homes                 []FsDirectoryEntry `json:"homes"`
}

// ApiFsBrowseResponse is returned by GET /__api/fs/browse.
type ApiFsBrowseResponse struct {
	UserHomeDir string             `json:"userHomeDir"`
	Dir         string             `json:"dir"`
	DisplayDir  string             `json:"displayDir"`
	ParentDir   *string            `json:"parentDir"`
	Prefix      string             `json:"prefix"`
	Exists      bool               `json:"exists"`
	Current     *FsDirectoryEntry  `json:"current,omitempty"`
	Entries     []FsDirectoryEntry `json:"entries"`
}

// ApiFsPickResponse is returned by POST /__api/fs/pick.
type ApiFsPickResponse struct {
	OK        bool   `json:"ok"`
	Supported bool   `json:"supported"`
	Cancelled bool   `json:"cancelled,omitempty"`
	Path      string `json:"path,omitempty"`
	Message   string `json:"message,omitempty"`
}
