// Ports between the player, personal records and external sources.
package ports

import (
	"context"
	"encoding/json"
	"io/fs"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type Applications interface {
	Resolve(path string) string
	Projects() map[string]string
	Checkouts(context.Context) []domain.Checkout
	ProjectFolder(ctx context.Context, project, tree string) (string, error)
	// Folder lists a directory, or without a path the one where projects are likely to be.
	Folder(path string) (*domain.Folder, error)
	ChooseProject(ctx context.Context, folder string) (*domain.ProjectChoice, error)
	AddProject(selection, name string) error
	List() []domain.Baba
	Asset(id, path string) ([]byte, error)
	// Origins names what a baba may show beside its own files.
	Origins(id string) []string
	// Media opens a picture, sound or video in a folder that the baba declared.
	Media(ctx context.Context, id, tree, path string) (fs.File, error)
	Tools(scope string) []domain.Tool
	Execute(ctx context.Context, tool domain.Tool, tree string, call domain.Invocation, input json.RawMessage) (json.RawMessage, error)
	// Changes waits until the files a baba declared differ from the stamp it has seen.
	Changes(ctx context.Context, id, seen string) (string, error)
	// State reads one document that an agent keeps for a thread, by "<thread>/<name>".
	State(ctx context.Context, id, address string) (json.RawMessage, error)
	Observe(ctx context.Context, id string, frame map[string]any, read func(name, version string) (any, error)) (domain.Observation, error)
}

// PlayerUpdates reports a newer installable version or an empty string.
type PlayerUpdates interface {
	CheckVoss(context.Context, string) (string, error)
}

type Personal interface {
	Library() (any, error)
	Pin(previous string, entry domain.Entry) error
	Save(kind, key string, value any) error
	Read(kind, key string) (json.RawMessage, error)
	Remove(kind, key string) error
}

type Player interface {
	List() []domain.Baba
	Asset(id, path string) ([]byte, error)
	// Origins names what a baba may show beside its own files.
	Origins(id string) []string
	// Media opens a picture, sound or video in a folder that the baba declared.
	Media(ctx context.Context, id, tree, path string) (fs.File, error)
	Run(context.Context, domain.Request) (any, error)
}

// BrowserDialog asks on the host's desktop. The number is for visual comparison.
type BrowserDialog interface {
	Decide(ctx context.Context, number string) (domain.Decision, error)
}

// Tailnet leads ports of this machine's address in the person's private network to loopback addresses.
type Tailnet interface {
	Open(port, target string) error
	// Shut ends the ports for which `ended` is true.
	Shut(ended func(port string) bool)
}

// Instances finds the instances on the person's other machines.
type Instances interface {
	Others(context.Context) ([]domain.Instance, error)
}

type GrantStore interface {
	Remember(digest string, expires int64) error
	Remembered(digest string, now int64) bool
	Forget(digest string) error
}

type BrowserAccess interface {
	Request(ctx context.Context, number string) (domain.BrowserGrant, error)
	Temporary() domain.BrowserGrant
	Valid(credential string) bool
	Revoke(credential string) error
}
