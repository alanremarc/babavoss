// CapabilityDeniedError wraps a protocol SurfaceErrorShape for refused or failed host syscalls.
package capabilities

import (
	"errors"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// CapabilityDeniedError carries the typed reason a host call did not go through: outside its declared scope, declined, turned off, or an execution error for a host.* syscall.
type CapabilityDeniedError struct {
	Shape contracts.SurfaceErrorShape
}

// NewCapabilityDeniedError creates a CapabilityDeniedError, defaulting an empty code to E_CAPABILITY_DENIED.
func NewCapabilityDeniedError(shape contracts.SurfaceErrorShape) *CapabilityDeniedError {
	if shape.Code == "" {
		shape.Code = contracts.E_CAPABILITY_DENIED
	}
	return &CapabilityDeniedError{Shape: shape}
}

// Error implements the standard error interface.
func (e *CapabilityDeniedError) Error() string {
	if e == nil {
		return ""
	}
	if e.Shape.Code == "" {
		return e.Shape.Message
	}
	return e.Shape.Error()
}

// Unwrap returns the underlying SurfaceErrorShape error.
func (e *CapabilityDeniedError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Shape
}

// ErrorShape returns the wrapped SurfaceErrorShape.
func (e *CapabilityDeniedError) ErrorShape() contracts.SurfaceErrorShape {
	if e == nil {
		return contracts.SurfaceErrorShape{}
	}
	return e.Shape
}

// ExtractErrorShape extracts a contracts.SurfaceErrorShape from err if present in its error chain.
func ExtractErrorShape(err error) (contracts.SurfaceErrorShape, bool) {
	if err == nil {
		return contracts.SurfaceErrorShape{}, false
	}
	var denied *CapabilityDeniedError
	if errors.As(err, &denied) {
		return denied.Shape, true
	}
	var shape contracts.SurfaceErrorShape
	if errors.As(err, &shape) {
		return shape, true
	}
	return contracts.SurfaceErrorShape{}, false
}
