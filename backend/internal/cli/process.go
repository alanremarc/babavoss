// Whether a process runs, and how to end it, for `baba voss stop`.
package cli

import (
	"errors"
	"os"
	"syscall"
	"time"
)

// runs says whether another process of this pid runs. It is never true of the system's first process, or of this one.
func (s *session) runs(pid int) bool {
	return pid > 1 && pid != os.Getpid() && s.ProcessAlive(pid)
}

func (s *session) waitProcessExit(pid int, wait time.Duration) bool {
	deadline := time.Now().Add(wait)
	for s.runs(pid) {
		if time.Now().After(deadline) {
			return false
		}
		time.Sleep(25 * time.Millisecond)
	}
	return true
}

func (s *session) terminateProcess(pid int, wait time.Duration) error {
	if !s.runs(pid) {
		return nil
	}
	if err := syscall.Kill(pid, syscall.SIGTERM); err != nil {
		if errors.Is(err, syscall.ESRCH) {
			return nil
		}
		return err
	}
	if s.waitProcessExit(pid, wait) {
		return nil
	}
	if err := syscall.Kill(pid, syscall.SIGKILL); err != nil && !errors.Is(err, syscall.ESRCH) {
		return err
	}
	_ = s.waitProcessExit(pid, 500*time.Millisecond)
	return nil
}
