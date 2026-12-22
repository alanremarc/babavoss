// Package contracts defines Layer 0 pure Go protocol types, error codes, and port interfaces.
package contracts

import "errors"

// ErrHomeGone says the folder a baba should be written to no longer exists, so nothing was written.
var ErrHomeGone = errors.New("the home folder no longer exists")

// ErrorCode is a canonical Baba Studio protocol error code.
type ErrorCode string

const (
	E_CAPABILITY_DENIED ErrorCode = "E_CAPABILITY_DENIED"
	E_DECLINED          ErrorCode = "E_DECLINED"     // the person declined a held host call
	E_OFF               ErrorCode = "E_OFF"          // the person turned this host call off
	E_WAITING           ErrorCode = "E_WAITING"      // the operation waits on the person's answer to a held host call
	E_STALE             ErrorCode = "E_STALE"        // blueprint state changed since the version the write names
	E_BROKEN_STATE      ErrorCode = "E_BROKEN_STATE" // a blueprint state file is not valid JSON
	E_STALE_GEN         ErrorCode = "E_STALE_GEN"
	E_REFUSED           ErrorCode = "E_REFUSED"
	E_NOT_FOUND         ErrorCode = "E_NOT_FOUND"
	E_INVALID_REQUEST   ErrorCode = "E_INVALID_REQUEST"
	E_LEASE_LOST        ErrorCode = "E_LEASE_LOST"
	E_UNAUTHORIZED      ErrorCode = "E_UNAUTHORIZED"
	E_RUNTIME_FAILED    ErrorCode = "E_RUNTIME_FAILED"
	E_MANIFEST_INVALID  ErrorCode = "E_MANIFEST_INVALID"
	E_HASH_MISMATCH     ErrorCode = "E_HASH_MISMATCH"
	E_INTERNAL          ErrorCode = "E_INTERNAL"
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
