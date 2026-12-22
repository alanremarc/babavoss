// CapabilityDeniedError wraps a protocol HostErrorShape for refused or failed host syscalls.
package capabilities

import (
	"errors"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// CapabilityDeniedError carries the typed reason a host call did not go through: outside its declared scope, declined, turned off, or an execution error for a host.* syscall.
type CapabilityDeniedError struct {
	Shape contracts.HostErrorShape
}

// NewCapabilityDeniedError creates a CapabilityDeniedError, defaulting an empty code to E_CAPABILITY_DENIED.
func NewCapabilityDeniedError(shape contracts.HostErrorShape) *CapabilityDeniedError {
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

// Unwrap returns the underlying HostErrorShape error.
func (e *CapabilityDeniedError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Shape
}

// ErrorShape returns the wrapped HostErrorShape.
func (e *CapabilityDeniedError) ErrorShape() contracts.HostErrorShape {
	if e == nil {
		return contracts.HostErrorShape{}
	}
	return e.Shape
}

// ExtractErrorShape extracts a contracts.HostErrorShape from err if present in its error chain.
func ExtractErrorShape(err error) (contracts.HostErrorShape, bool) {
	if err == nil {
		return contracts.HostErrorShape{}, false
	}
	var denied *CapabilityDeniedError
	if errors.As(err, &denied) {
		return denied.Shape, true
	}
	var shape contracts.HostErrorShape
	if errors.As(err, &shape) {
		return shape, true
	}
	return contracts.HostErrorShape{}, false
}
