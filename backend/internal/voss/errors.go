// What went wrong, as an API answer and a screen are told.
package voss

import (
	"errors"
	"net/http"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// errorShape keeps the typed code of an error on its way out.
func errorShape(err error) contracts.HostErrorShape {
	var shape contracts.HostErrorShape
	if errors.As(err, &shape) {
		return shape
	}
	return contracts.HostErrorShape{Code: contracts.E_INTERNAL, Message: err.Error()}
}

// errorStatus is the HTTP status of an error with this shape.
func errorStatus(shape contracts.HostErrorShape) int {
	switch shape.Code {
	case contracts.E_WAITING:
		return http.StatusAccepted
	case contracts.E_RUNS_ELSEWHERE:
		return http.StatusLocked // not 409: to the CLI that is an act on an old gen
	default:
		return http.StatusInternalServerError
	}
}

// statusOf is the HTTP status of an error, and its shape.
func statusOf(err error) (int, contracts.HostErrorShape) {
	var refused refusal
	if errors.As(err, &refused) {
		return refused.status, refused.shape
	}
	shape := errorShape(err)
	return errorStatus(shape), shape
}

// firmwareFailure is what a screen is told when its baba did not answer.
func firmwareFailure(err error) contracts.HostErrorShape {
	shape := errorShape(err)
	if shape.Code == contracts.E_INTERNAL {
		shape.Code = contracts.E_FIRMWARE_FAILED
	}
	return shape
}

// actFailure is what a screen is told when an action did not get through.
func actFailure(err error) contracts.HostErrorShape {
	var unsaved unsavedError
	if errors.As(err, &unsaved) {
		shape := errorShape(unsaved.error)
		shape.Message = "The change was not saved: " + shape.Message
		return shape
	}
	return firmwareFailure(err)
}
