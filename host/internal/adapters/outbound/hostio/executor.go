// Package hostio checks and runs the host calls of programs on this machine. This file decides which calls run at all.
package hostio

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"net/http"
	"sync"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

var _ ports.HostIO = (*Executor)(nil)

// Options configure an Executor. UntrustedRemote turns every host call off.
type Options struct {
	UntrustedRemote bool
	HTTPClient      *http.Client
}

// Executor runs host calls with the rights of the local user, and keeps the file watches of every session.
type Executor struct {
	off        bool
	maxPayload int64
	httpClient http.Client

	mu       sync.Mutex
	watchSeq int
	watches  map[string][]*watch // by session
}

// New creates an Executor.
func New(opts Options) *Executor {
	e := &Executor{off: opts.UntrustedRemote, maxPayload: maxPayloadBytes, watches: make(map[string][]*watch)}
	if opts.HTTPClient != nil {
		e.httpClient = *opts.HTTPClient
	}
	// One call is one request: the program sees a redirect and decides.
	e.httpClient.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return e
}

// Execute checks and runs one host call.
func (e *Executor) Execute(ctx context.Context, call domain.HostCallName, rawParams json.RawMessage, hctx ports.HostCallContext) (any, error) {
	if e.off {
		return nil, domain.NewError(domain.E_OFF, "host calls are disabled on untrusted remote hosts")
	}
	switch call {
	case domain.CallFsRead:
		return run(call, rawParams, func(params domain.FsReadParams) (domain.FsReadResult, error) {
			return e.readFile(params, hctx)
		})
	case domain.CallFsWrite:
		return run(call, rawParams, func(params domain.FsWriteParams) (domain.FsWriteResult, error) {
			return writeFile(params, hctx)
		})
	case domain.CallFsWatch:
		return run(call, rawParams, func(params domain.FsWatchParams) (domain.FsWatchResult, error) {
			return e.watchFile(ctx, params, hctx)
		})
	case domain.CallExec:
		return run(call, rawParams, func(params domain.ExecParams) (domain.ExecResult, error) {
			return e.runCommand(ctx, params, hctx.Workdir)
		})
	case domain.CallNet:
		return run(call, rawParams, func(params domain.NetParams) (domain.NetResult, error) {
			return e.request(ctx, params)
		})
	default:
		return nil, domain.NewError(domain.E_INVALID, "there is no host call %q", call)
	}
}

// run decodes the parameters of a call and makes it.
func run[P, R any](call domain.HostCallName, rawParams json.RawMessage, do func(P) (R, error)) (any, error) {
	var params P
	if err := json.Unmarshal(rawParams, &params); err != nil {
		return nil, domain.NewError(domain.E_INVALID, "the parameters of %s cannot be read: %v", call, err)
	}
	result, err := do(params)
	if err != nil {
		return nil, err
	}
	return result, nil
}

// fileError tells of a failure by the path the program used. The system's own error names the absolute one.
func fileError(path string, err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, fs.ErrNotExist):
		return domain.NewError(domain.E_NOT_FOUND, "%q does not exist", path)
	}
	var known *domain.Error
	if errors.As(err, &known) {
		return err
	}
	var failed *fs.PathError
	if errors.As(err, &failed) {
		err = failed.Err
	}
	return &callFailure{path: path, cause: err}
}

type callFailure struct {
	path  string
	cause error
}

func (f *callFailure) Error() string { return f.path + ": " + f.cause.Error() }
func (f *callFailure) Unwrap() error { return f.cause }
