// Ports between the player, personal records and external sources.
package ports

import (
	"context"
	"encoding/json"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type Applications interface {
	Resolve(path string) string
	Projects() map[string]string
	Checkouts(context.Context) []domain.Checkout
	ProjectFolder(ctx context.Context, project, tree string) (string, error)
	ChooseProject(context.Context) (*domain.ProjectChoice, error)
	AddProject(selection, name string) error
	List() []domain.Baba
	Asset(id, path string) ([]byte, error)
	Tools(scope string) []domain.Tool
	Execute(context.Context, domain.Tool, string, json.RawMessage) (json.RawMessage, error)
	Observe(ctx context.Context, id string, frame map[string]any, read func(name, version string) (any, error)) (domain.Observation, error)
	Resource(ctx context.Context, id, name string, value json.RawMessage) (any, error)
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
	Run(context.Context, domain.Request) (any, error)
}

// BrowserDialog asks on the host's desktop. The number is for visual comparison.
type BrowserDialog interface {
	Decide(ctx context.Context, number string) (domain.Decision, error)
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
