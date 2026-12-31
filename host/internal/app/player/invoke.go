// Both clients and pin refresh share authority, validation, execution and private evidence.
package player

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type evidence = domain.Invocation

func (p *Player) InvokeCLI(ctx context.Context, scope, tree, name string, input json.RawMessage) (json.RawMessage, error) {
	return p.invoke(ctx, evidence{Interface: "cli", Caller: "local", Scope: scope}, tree, name, "", input)
}

// FromDevice is the command line that another device of the person sent: the same commands, recorded as coming from there.
type FromDevice struct{ *Player }

func (d FromDevice) InvokeCLI(ctx context.Context, scope, tree, name string, input json.RawMessage) (json.RawMessage, error) {
	return d.invoke(ctx, evidence{Interface: "cli", Caller: "device", Scope: scope}, tree, name, "", input)
}

func (p *Player) fromBaba(ctx context.Context, via, id, name, version string, input json.RawMessage) (json.RawMessage, error) {
	caller, tree, _ := strings.Cut(id, "@")
	scope, _, _ := strings.Cut(caller, "/")
	return p.invoke(ctx, evidence{Interface: via, Caller: caller, Scope: scope}, tree, name, version, input)
}

func (p *Player) allowed(e evidence, t domain.Tool, version string) bool {
	if e.Interface == "cli" {
		return t.CLI
	}
	if version != t.Version || version == "" {
		return false
	}
	for _, app := range p.List() {
		if app.ID != e.Caller || app.ToolVersion != t.Version {
			continue
		}
		name, ok := strings.CutPrefix(e.Caller, t.Scope+"/"+t.Owner+"/")
		return ok && slices.Contains(t.Babas, name)
	}
	return false
}

func (p *Player) invoke(ctx context.Context, e evidence, tree, name, version string, input json.RawMessage) (result json.RawMessage, err error) {
	e.ID = rand.Text()
	e.Started = time.Now().UTC()
	var tool domain.Tool
	for _, candidate := range p.Tools(e.Scope) {
		if candidate.Name == name {
			tool = candidate
			e.Operation, e.Version = tool.Name, tool.Version
			break
		}
	}
	if tree != "" {
		e.Scope += "@" + tree
	}
	e.Outcome = "started"
	if err = p.Data.Save("invocation", e.ID, e); err != nil {
		return nil, fmt.Errorf("audit unavailable (%s)", e.ID)
	}
	defer func() {
		e.DurationMS = time.Since(e.Started).Milliseconds()
		if p.Data.Save("invocation", e.ID, e) != nil {
			result = nil
			err = fmt.Errorf("audit incomplete (%s)", e.ID)
		}
	}()
	fail := func(reason string) (json.RawMessage, error) {
		e.Outcome = reason
		return nil, fmt.Errorf("%s (%s)", reason, e.ID)
	}
	if tool.Name == "" {
		return fail("tool_unavailable")
	}
	if (tree != "" && !tool.Checkout) || !p.allowed(e, tool, version) {
		return fail("access_denied")
	}
	if len(input) > tool.InputLimit() {
		return fail("input_too_large")
	}
	if !tool.Accepts(input) {
		return fail("invalid_input")
	}
	result, err = p.Execute(ctx, tool, tree, e, input)
	if err != nil {
		var refusal domain.Refusal
		switch {
		// The history keeps that the program refused. Its words go to the caller alone.
		case errors.As(err, &refusal):
			e.Outcome = "refused"
			return nil, refusal
		// The caller left before a result arrived. Nothing failed at the source.
		case errors.Is(ctx.Err(), context.Canceled):
			return fail("cancelled")
		case errors.Is(err, domain.ErrToolDenied):
			return fail("access_denied")
		case errors.Is(err, domain.ErrRevisionConflict):
			return fail("revision_conflict")
		case errors.Is(err, domain.ErrInvalidInput):
			return fail("invalid_input")
		case errors.Is(err, domain.ErrInvalidResult):
			return fail("invalid_result")
		case errors.Is(err, domain.ErrToolChanged):
			return fail("tool_changed")
		case errors.Is(err, domain.ErrSourceUnavailable):
			return fail("source_unavailable")
		case errors.Is(err, domain.ErrSnapshotLimit):
			return fail("snapshot_too_large")
		}
		return fail("execution_failed")
	}
	var value any
	if json.Unmarshal(result, &value) != nil || !tool.Output.Matches(value) {
		return fail("invalid_result")
	}
	e.Outcome = "completed"
	return result, nil
}
