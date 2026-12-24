// What the audit log keeps of a finished host call: its outcome, size, and status, never its content.
package hostcalls

import (
	"errors"
	"math"
	"net/url"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

// measure fills the outcome, size, and exit code or HTTP status of a finished call. It never copies a body or output.
func measure(event *contracts.AuditEvent, result any, err error, named contracts.NamedCall) {
	event.Outcome = contracts.CallOK
	if err != nil {
		event.Outcome = contracts.CallFailed
		message := err.Error()
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			message = urlErr.Err.Error() // the full message repeats the address, query included
		}
		var shape contracts.HostErrorShape
		if errors.As(err, &shape) {
			event.Code = shape.Code
			message = shape.Message
			switch shape.Code {
			case contracts.E_DECLINED:
				event.Outcome = contracts.CallDeclined
			case contracts.E_OFF:
				event.Outcome = contracts.CallOff
			}
		}
		event.Reason = core.CallFailureReason(message, named)
		return
	}

	switch r := result.(type) {
	case contracts.FsReadResult:
		if r.Content != nil {
			event.ResultBytes = len(*r.Content)
		}
		if r.Entries != nil {
			event.ResultBytes = len(strings.Join(*r.Entries, "\n"))
		}
	case contracts.FsWriteResult:
		if r.BytesWritten != nil {
			event.ResultBytes = *r.BytesWritten
		}
	case contracts.ExecResult:
		event.ExitCode = &r.ExitCode
		event.ResultBytes = len(r.Stdout) + len(r.Stderr)
		if r.ExitCode != 0 {
			event.Outcome = contracts.CallFailed
		}
	case contracts.NetResult:
		event.HTTPStatus = r.Status
		event.ResultBytes = len(r.Body)
		if r.Status >= 400 {
			event.Outcome = contracts.CallFailed
		}
	}
}

func auditScope(source contracts.SkillSourceKind) string {
	if source == contracts.SkillSourceGlobal {
		return string(contracts.ScopePerson)
	}
	return string(contracts.ScopeHome)
}

func roundMs(d time.Duration) float64 {
	return math.Round(float64(d.Microseconds()) / 1000.0)
}
