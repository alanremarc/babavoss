// Package command runs one program of this machine and collects what it prints.
package command

import (
	"bytes"
	"context"
	"errors"
	"os/exec"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// Run runs a program in dir, or in the current folder when dir is empty. A program that ran and failed is a result with
// its exit code. An error means that it did not run, and the result then holds only what it printed.
func Run(ctx context.Context, dir, name string, args ...string) (contracts.ExecResult, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	cmd.Dir = dir
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr

	err := cmd.Run()
	result := contracts.ExecResult{Stdout: stdout.String(), Stderr: stderr.String()}
	var exit *exec.ExitError
	if errors.As(err, &exit) {
		result.ExitCode = exit.ExitCode()
		return result, nil
	}
	return result, err
}
