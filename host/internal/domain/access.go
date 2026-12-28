// Desktop decisions and the browser grant issued after approval.
package domain

import (
	"errors"
	"time"
)

type Decision int

const (
	Deny Decision = iota
	AllowOnce
	AlwaysAllow
)

var (
	ErrPending = errors.New("another browser is waiting for approval")
	ErrDenied  = errors.New("browser access denied")
	ErrNumber  = errors.New("invalid request number")
)

type BrowserGrant struct {
	Credential string
	Expires    time.Time // zero for the current browser session
}
