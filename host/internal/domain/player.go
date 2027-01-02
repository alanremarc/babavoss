// Addressable browser applications and personal records.
package domain

import (
	"encoding/json"
	"regexp"
)

// ViewPath accepts Home, project indexes and babas. The host namespace is outside this grammar.
const slug = `[a-z0-9]+(?:-[a-z0-9]+)*`

var ViewPath = regexp.MustCompile(`^/(?:` + slug + `(?:@` + slug + `)?(?:/` + slug + `)?)?$`)

type Checkout struct {
	Project string `json:"project"`
	Key     string `json:"key"`
	Name    string `json:"name"`
	Branch  string `json:"branch"`
}

// Instance is a Voss on another machine of the person, at its tailnet address.
type Instance struct {
	// Machine is the name that Tailscale gives it, as `voss --at` takes it.
	Machine string `json:"machine"`
	Origin  string `json:"origin"`
}

// Hostname is the name of Voss on its own machine. Nothing else is shown from there, at any port.
const Hostname = "voss.localhost"

// HomeID is outside the three-part namespace available to installed applications.
const HomeID = "voss/home"

type NamedView struct {
	Title string `json:"title"`
	Query string `json:"query"`
}

type Baba struct {
	Dynamic     bool   `json:"dynamic,omitempty"`
	ToolVersion string `json:"-"`
	// What its tools do that a person must know first, by group and method.
	Consequences map[string]Consequence `json:"-"`
	Checkout     bool                   `json:"checkout,omitempty"`
	// Where the pages, pictures, sounds and videos come from that it may show beside its own.
	Origins []string `json:"-"`
	// Folders of the project whose pictures, sounds and videos it may show.
	Files    []string    `json:"-"`
	Path     string      `json:"path"`
	Views    []NamedView `json:"views,omitempty"`
	ID       string      `json:"id"`
	Title    string      `json:"title"`
	Detail   string      `json:"detail"`
	Project  string      `json:"project,omitempty"`
	Folder   string      `json:"folder"`
	Observer bool        `json:"observer"`
	Watches  bool        `json:"watches,omitempty"`
}

// Folder is a directory of the machine that Voss runs on, with the directories in it.
type Folder struct {
	Path    string      `json:"path"`
	Parent  string      `json:"parent,omitempty"`
	Folders []Subfolder `json:"folders"`
}

type Subfolder struct {
	Name string `json:"name"`
	// Project says that it can hold babas.
	Project bool `json:"project,omitempty"`
}

type ProjectChoice struct {
	Selection string `json:"selection,omitempty"`
	Folder    string `json:"folder"`
	Name      string `json:"name"`
	Count     int    `json:"count"`
	Existing  bool   `json:"existing,omitempty"`
}

type Entry struct {
	URL   string `json:"url"`
	Title string `json:"title"`
}

type Signal struct {
	Key    string `json:"key"`
	Reason string `json:"reason"`
	URL    string `json:"url"`
}

type Observation struct {
	Title     string   `json:"title"`
	Attention []Signal `json:"attention"`
}

type Request struct {
	Version string `json:"version,omitempty"`
	Entry
	Previous string          `json:"previous,omitempty"`
	Op       string          `json:"op"`
	Name     string          `json:"name"`
	Value    json.RawMessage `json:"value"`
}
