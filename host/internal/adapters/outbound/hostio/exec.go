// host.exec: runs one program to its end and gives back what it printed.
package hostio

import (
	"context"
	"errors"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

const (
	defaultExecTimeout = 30 * time.Second
	maxExecTimeout     = 5 * time.Minute
	// pipeGrace is how long the output of what a command left running is still waited for.
	pipeGrace = 500 * time.Millisecond
)

func (e *Executor) runCommand(ctx context.Context, params domain.ExecParams, workdir string) (domain.ExecResult, error) {
	none := domain.ExecResult{}
	if strings.TrimSpace(params.Command) == "" {
		return none, domain.NewError(domain.E_INVALID, "host.exec needs a command")
	}
	if params.TimeoutMs < 0 {
		return none, domain.NewError(domain.E_INVALID, "timeoutMs must be 0 or more")
	}
	dir, err := execDir(params.Cwd, workdir)
	if err != nil {
		return none, err
	}
	timeout := defaultExecTimeout
	if params.TimeoutMs > 0 {
		timeout = min(maxExecTimeout, time.Duration(min(params.TimeoutMs, int(maxExecTimeout/time.Millisecond)))*time.Millisecond)
	}
	limited, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	cmd := exec.CommandContext(limited, params.Command, params.Args...)
	cmd.Dir = dir
	// A command that prints too much is stopped, as when its time is up.
	stdout := &cappedBuffer{limit: e.maxPayload, onFull: cancel}
	stderr := &cappedBuffer{limit: e.maxPayload, onFull: cancel}
	cmd.Stdout, cmd.Stderr = stdout, stderr
	// The command gets a process group, so that whatever it started stops with it when its time is up.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
	cmd.WaitDelay = pipeGrace

	err = cmd.Run()
	if stdout.full {
		return none, tooLarge("the stdout of "+params.Command, e.maxPayload)
	}
	if stderr.full {
		return none, tooLarge("the stderr of "+params.Command, e.maxPayload)
	}
	if err != nil && limited.Err() != nil {
		if ctx.Err() != nil {
			return none, ctx.Err()
		}
		return none, domain.NewError(domain.E_TIMEOUT, "%s took longer than %s", params.Command, timeout)
	}
	var exit *exec.ExitError
	if err != nil && !errors.As(err, &exit) && !errors.Is(err, exec.ErrWaitDelay) {
		return none, fileError(params.Command, asNotFound(err))
	}
	return domain.ExecResult{ExitCode: cmd.ProcessState.ExitCode(), Stdout: stdout.kept.String(), Stderr: stderr.kept.String()}, nil
}

// asNotFound makes a command that is not in PATH the same failure as a path that does not exist.
func asNotFound(err error) error {
	if errors.Is(err, exec.ErrNotFound) {
		return syscall.ENOENT
	}
	return err
}

// execDir is where a command runs: the workdir, or a directory in it. Only a session without a workdir can name any
// directory, by its absolute path.
func execDir(cwd, workdir string) (string, error) {
	if workdir == "" {
		if cwd != "" && !filepath.IsAbs(cwd) {
			return "", domain.NewError(domain.E_OUTSIDE, "session has no workdir, so cwd %q must be absolute", cwd)
		}
		return cwd, existing(cwd, cwd)
	}
	root, err := realWorkdir(workdir)
	if err != nil || cwd == "" {
		return root, err
	}
	dir := cwd
	if !filepath.IsAbs(dir) {
		dir = filepath.Join(root, dir)
	}
	real, err := resolveLinks(dir, 0)
	if err != nil {
		return "", fileError(cwd, err)
	}
	if rel, err := filepath.Rel(root, real); err != nil || !staysInside(rel) {
		return "", outside(cwd)
	}
	return real, existing(real, cwd)
}

// existing fails when dir is not there. exec would then blame the command.
func existing(dir, said string) error {
	if dir == "" {
		return nil
	}
	if _, err := filepath.EvalSymlinks(dir); err != nil {
		return fileError(said, err)
	}
	return nil
}
