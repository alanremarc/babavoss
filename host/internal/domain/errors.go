// Package domain holds the pure entities and rules of Babavoss, without I/O. This file holds its error codes.
package domain

import "fmt"

// ErrorCode names one kind of failure, the same in Go, over HTTP, and in a program.
type ErrorCode string

const (
	E_NOT_FOUND    ErrorCode = "E_NOT_FOUND"    // no such session, skill, or snapshot
	E_AMBIGUOUS    ErrorCode = "E_AMBIGUOUS"    // a reference fits more than one session
	E_SKILL_NAME   ErrorCode = "E_SKILL_NAME"   // a skill was named where a session is needed
	E_CONFLICT     ErrorCode = "E_CONFLICT"     // the expected gen is not the current one, or a name is taken
	E_REFUSED      ErrorCode = "E_REFUSED"      // the program refused the action
	E_SCHEMA       ErrorCode = "E_SCHEMA"       // the program does not support the saved schema
	E_PROGRAM      ErrorCode = "E_PROGRAM"      // the program is missing, malformed, or threw
	E_NOT_DECLARED ErrorCode = "E_NOT_DECLARED" // a file path is not covered by about.paths
	E_OUTSIDE      ErrorCode = "E_OUTSIDE"      // a path or a link leads out of its directory
	E_OFF          ErrorCode = "E_OFF"          // this host makes no host calls
	E_TIMEOUT      ErrorCode = "E_TIMEOUT"      // the work took longer than its limit
	E_UNAUTHORIZED ErrorCode = "E_UNAUTHORIZED" // the bearer token is missing or wrong
	E_INVALID      ErrorCode = "E_INVALID"      // the request is malformed
)

// Error is a failure with a code. Its message is written for the person or agent who reads it.
type Error struct {
	Code    ErrorCode `json:"code"`
	Message string    `json:"message"`
}

// Sentinels for errors.Is. Each matches every Error with the same code, whatever its message.
var (
	ErrNotFound    = &Error{Code: E_NOT_FOUND}
	ErrAmbiguous   = &Error{Code: E_AMBIGUOUS}
	ErrConflict    = &Error{Code: E_CONFLICT}
	ErrNotDeclared = &Error{Code: E_NOT_DECLARED}
	ErrOutside     = &Error{Code: E_OUTSIDE}
	ErrOff         = &Error{Code: E_OFF}
)

// NewError makes an Error with a formatted message.
func NewError(code ErrorCode, format string, args ...any) *Error {
	return &Error{Code: code, Message: fmt.Sprintf(format, args...)}
}

func (e *Error) Error() string {
	if e.Message == "" {
		return string(e.Code)
	}
	return string(e.Code) + ": " + e.Message
}

// Is reports whether target is the sentinel of the same code, or the same error.
func (e *Error) Is(target error) bool {
	other, ok := target.(*Error)
	return ok && other != nil && other.Code == e.Code && (other.Message == "" || other.Message == e.Message)
}

// HTTPStatus is the status an HTTP answer carries for this error.
func (e *Error) HTTPStatus() int {
	switch e.Code {
	case E_NOT_FOUND:
		return 404
	case E_CONFLICT:
		return 409
	case E_REFUSED:
		return 422
	case E_NOT_DECLARED, E_OUTSIDE, E_OFF:
		return 403
	case E_TIMEOUT:
		return 504
	case E_UNAUTHORIZED:
		return 401
	case E_INVALID, E_AMBIGUOUS, E_SKILL_NAME:
		return 400
	default: // E_SCHEMA, E_PROGRAM
		return 500
	}
}
