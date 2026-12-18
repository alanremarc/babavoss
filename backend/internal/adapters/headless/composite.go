// Composite HeadlessRuntime selector preferring Lightpanda when available and falling back to QjsRuntime.
package headless

import (
	"context"
	"errors"
	"os"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var _ contracts.HeadlessRuntime = (*CompositeRuntime)(nil)

// CompositeRuntime delegates to a primary headless runtime (Lightpanda) when available and falls back to QjsRuntime.
type CompositeRuntime struct {
	primary  contracts.HeadlessRuntime
	fallback contracts.HeadlessRuntime
}

// NewCompositeRuntime creates a composite selector with the given primary and fallback headless runtimes.
func NewCompositeRuntime(primary, fallback contracts.HeadlessRuntime) *CompositeRuntime {
	return &CompositeRuntime{
		primary:  primary,
		fallback: fallback,
	}
}

// NewDefaultCompositeRuntime returns the standard Lightpanda-with-Qjs-fallback runtime selector.
func NewDefaultCompositeRuntime() *CompositeRuntime {
	return NewCompositeRuntime(NewLightpandaRuntime(), NewQjsRuntime())
}

func forceFallbackBackend() bool {
	v := strings.ToLower(strings.TrimSpace(os.Getenv("SURFACE_HEADLESS")))
	return v == "qjs" || v == "worker"
}

// Name reports "lightpanda|qjs" when Lightpanda is available (and not disabled via SURFACE_HEADLESS), or "qjs" otherwise.
func (r *CompositeRuntime) Name() string {
	fallbackName := "qjs"
	if r.fallback != nil {
		fallbackName = r.fallback.Name()
	}
	if !forceFallbackBackend() && r.primary != nil && r.primary.IsAvailable(context.Background()) {
		return r.primary.Name() + "|" + fallbackName
	}
	return fallbackName
}

// IsAvailable reports true if either the primary or fallback headless runtime is available.
func (r *CompositeRuntime) IsAvailable(ctx context.Context) bool {
	if !forceFallbackBackend() && r.primary != nil && r.primary.IsAvailable(ctx) {
		return true
	}
	return r.fallback != nil && r.fallback.IsAvailable(ctx)
}

// ResolveBackend returns the active runtime that Launch will attempt first.
func (r *CompositeRuntime) ResolveBackend(ctx context.Context) contracts.HeadlessRuntime {
	if !forceFallbackBackend() && r.primary != nil && r.primary.IsAvailable(ctx) {
		return r.primary
	}
	return r.fallback
}

// Launch tries the primary runtime when available and falls back to QjsRuntime on unavailability or launch failure.
func (r *CompositeRuntime) Launch(ctx context.Context, spec contracts.HeadlessLaunchSpec) (contracts.HeadlessInstance, error) {
	if !forceFallbackBackend() && r.primary != nil && r.primary.IsAvailable(ctx) {
		inst, err := r.primary.Launch(ctx, spec)
		if err == nil {
			return inst, nil
		}
		if ctx.Err() != nil || r.fallback == nil || !r.fallback.IsAvailable(ctx) {
			return nil, err
		}
	}
	if r.fallback == nil {
		return nil, errors.New("no headless runtime available")
	}
	return r.fallback.Launch(ctx, spec)
}
