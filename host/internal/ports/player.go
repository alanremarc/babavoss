// Ports between the player, personal records and external sources.
package ports

import (
	"context"
	"encoding/json"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type Applications interface {
	List() []domain.Baba
	Asset(id, path string) ([]byte, error)
	Observe(ctx context.Context, id string, frame map[string]any) (domain.Observation, error)
	Resource(ctx context.Context, id, name string, value json.RawMessage) (any, error)
}

type Personal interface {
	Library() (any, error)
	Save(kind, key string, value any) error
	Read(kind, key string) (json.RawMessage, error)
	Remove(kind, key string) error
}

type Conversations interface {
	Threads(context.Context) ([]domain.Thread, error)
	Send(ctx context.Context, id, message string) (string, error)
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
