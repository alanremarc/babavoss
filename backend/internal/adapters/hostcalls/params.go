// How the params of a host call are read, and what each call is checked and shown by.
package hostcalls

import (
	"context"
	"encoding/json"
	"fmt"
	"path/filepath"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

type fsWriteWireParams struct {
	Path     string  `json:"path"`
	Content  *string `json:"content,omitempty"`
	Encoding string  `json:"encoding,omitempty"`
	Remove   bool    `json:"remove,omitempty"`
}

type netWireParams struct {
	URL       string            `json:"url"`
	Method    string            `json:"method,omitempty"`
	Headers   map[string]string `json:"headers,omitempty"`
	Body      *string           `json:"body,omitempty"`
	TimeoutMs int               `json:"timeoutMs,omitempty"`
}

// preparedCall is a decoded host call: what to check, what to show, and how to run it.
type preparedCall struct {
	target string
	check  contracts.CallCheck
	run    func(ctx context.Context) (any, error)
}

func invalidParams(method contracts.HostCallName, err error) error {
	return contracts.HostErrorShape{
		Code:    contracts.E_INVALID_REQUEST,
		Message: fmt.Sprintf("invalid %s params: %v", method, err),
	}
}

func notDeclared(message string) error {
	return contracts.HostErrorShape{
		Code:    contracts.E_NOT_DECLARED,
		Message: message,
	}
}

// prepare decodes params and resolves paths. It fills target even when it fails, so the failure can be recorded.
func (r *Runner) prepare(
	method contracts.HostCallName,
	params any,
	label contracts.CallLabel,
	home string,
	callCtx contracts.CallContext,
) (preparedCall, error) {
	call := preparedCall{check: contracts.CallCheck{
		Skill:    callCtx.Skill.Name,
		Call:     method,
		HomeDir:  filepath.ToSlash(home),
		Declared: callCtx.Skill.Manifest.Paths,
	}}

	resolveTarget := func(target string) (string, error) {
		call.target = core.PathTarget(target, label)
		if target == "" {
			return "", nil
		}
		resolved, canonical, err := resolveCanonicalPath(target, home)
		if err != nil {
			return "", notDeclared(fmt.Sprintf("failed to canonicalize path %q: %v", target, err))
		}
		call.check.TargetPath = filepath.ToSlash(resolved)
		call.check.CanonicalTargetPath = filepath.ToSlash(canonical)
		return canonical, nil
	}

	switch method {
	case contracts.CallFsRead:
		p, err := decodeStruct[contracts.FsReadParams](params)
		if err != nil {
			return call, invalidParams(method, err)
		}
		canonical, err := resolveTarget(p.Path)
		call.run = func(context.Context) (any, error) { return readFile(p, canonical) }
		return call, err

	case contracts.CallFsWrite:
		p, err := decodeStruct[fsWriteWireParams](params)
		if err != nil {
			return call, invalidParams(method, err)
		}
		canonical, err := resolveTarget(p.Path)
		call.run = func(context.Context) (any, error) { return changeFile(p, canonical) }
		return call, err

	case contracts.CallFsWatch:
		p, err := decodeStruct[contracts.FsWatchParams](params)
		if err != nil {
			return call, invalidParams(method, err)
		}
		canonical, err := resolveTarget(p.Path)
		call.run = func(context.Context) (any, error) { return r.watchFile(p, canonical, callCtx) }
		return call, err

	case contracts.CallExec:
		p, err := decodeStruct[contracts.ExecParams](params)
		if err != nil {
			return call, invalidParams(method, err)
		}
		call.target = core.ExecTarget(p.Command, p.Args, label)
		canonicalCwd := home
		if p.Cwd != "" {
			_, canonicalCwd, err = resolveCanonicalPath(p.Cwd, home)
			if err != nil {
				return call, notDeclared(fmt.Sprintf("failed to canonicalize cwd %q: %v", p.Cwd, err))
			}
		}
		call.check.Command = p.Command
		call.run = func(ctx context.Context) (any, error) { return runCommand(ctx, p, canonicalCwd) }
		return call, nil

	case contracts.CallNet:
		p, err := decodeStruct[netWireParams](params)
		if err != nil {
			return call, invalidParams(method, err)
		}
		call.target = core.NetTarget(p.Method, p.URL, label)
		call.check.NetURL = p.URL
		call.run = func(ctx context.Context) (any, error) { return r.request(ctx, p) }
		return call, nil

	default:
		if run := r.blueprintCall(method, params, home, callCtx); run != nil {
			call.target = core.BlueprintStatePath(callCtx.Skill.Name)
			call.run = run
			return call, nil
		}
		return call, notDeclared(fmt.Sprintf("there is no host call %q", method))
	}
}

// decodeStruct reads the params of a call. No params are the zero value.
func decodeStruct[T any](params any) (T, error) {
	var out, zero T
	if params == nil {
		return zero, nil
	}
	raw, err := json.Marshal(params)
	if err != nil {
		return zero, err
	}
	if err := json.Unmarshal(raw, &out); err != nil {
		return zero, err
	}
	return out, nil
}
