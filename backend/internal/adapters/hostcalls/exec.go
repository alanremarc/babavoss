// host.exec: runs one program and gives back what it printed.
package hostcalls

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/command"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const defaultExecTimeout = 15 * time.Second

func runCommand(
	ctx context.Context,
	params contracts.ExecParams,
	cwd string,
) (contracts.ExecResult, error) {
	timeout := defaultExecTimeout
	if params.TimeoutMs > 0 {
		timeout = time.Duration(params.TimeoutMs) * time.Millisecond
	}

	execCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	result, err := command.Run(execCtx, cwd, params.Command, params.Args...)
	if (err != nil || result.ExitCode != 0) && errors.Is(execCtx.Err(), context.DeadlineExceeded) && ctx.Err() == nil {
		return contracts.ExecResult{}, fmt.Errorf("command %q timed out after %dms", params.Command, timeout.Milliseconds())
	}
	return result, err
}
