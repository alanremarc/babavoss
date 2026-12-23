// Package contracts holds the types that cross a boundary, and the ports. This file holds the errors and how a time is written.
package contracts

import "errors"

// TimeLayout is how a time is written in files and messages: UTC, to the millisecond.
const TimeLayout = "2006-01-02T15:04:05.000Z"

// ErrHomeGone says the folder a baba should be written to no longer exists, so nothing was written.
var ErrHomeGone = errors.New("the home folder no longer exists")

// ErrOutside says that a path leads out of the folder it was asked from.
var ErrOutside = errors.New("the path leads out of its folder")

// ErrorCode is an error code of the voss.
type ErrorCode string

const (
	E_NOT_DECLARED    ErrorCode = "E_NOT_DECLARED" // the blueprint does not declare the path
	E_DECLINED        ErrorCode = "E_DECLINED"     // the person declined a held host call
	E_OFF             ErrorCode = "E_OFF"          // the person turned this host call off
	E_WAITING         ErrorCode = "E_WAITING"      // the operation waits on the person's answer to a held host call
	E_STALE           ErrorCode = "E_STALE"        // blueprint state changed since the version the write names
	E_BROKEN_STATE    ErrorCode = "E_BROKEN_STATE" // a blueprint state file is not valid JSON
	E_NOT_FOUND       ErrorCode = "E_NOT_FOUND"
	E_INVALID_REQUEST ErrorCode = "E_INVALID_REQUEST"
	E_RUNS_ELSEWHERE  ErrorCode = "E_RUNS_ELSEWHERE" // another voss runs this baba
	E_UNAUTHORIZED    ErrorCode = "E_UNAUTHORIZED"
	E_PROGRAM_FAILED  ErrorCode = "E_PROGRAM_FAILED" // the baba's program did not start, crashed, or did not answer
	E_INTERNAL        ErrorCode = "E_INTERNAL"
)

// HostErrorShape is the serialized error payload returned across RPC and HTTP APIs.
type HostErrorShape struct {
	Code    ErrorCode      `json:"code"`
	Message string         `json:"message"`
	Details map[string]any `json:"details,omitempty"`
}

// Error implements the standard Go error interface.
func (e HostErrorShape) Error() string {
	return string(e.Code) + ": " + e.Message
}

// ProgramError is what a baba's program answered instead of a result. It reads as the program's own words.
type ProgramError struct {
	Shape HostErrorShape
}

func (e ProgramError) Error() string { return e.Shape.Message }

func (e ProgramError) Unwrap() error { return e.Shape }
