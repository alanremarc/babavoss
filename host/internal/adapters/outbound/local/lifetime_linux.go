// Ties a program that Voss starts to the life of Voss.
package local

import (
	"os/exec"
	"runtime"
	"syscall"
)

// endWithVoss has Linux kill a program when Voss ends in any way. Linux watches the thread that starts the program,
// so the same goroutine calls this, starts the program, waits for it and only then calls `release`.
func endWithVoss(cmd *exec.Cmd) (release func()) {
	runtime.LockOSThread()
	cmd.SysProcAttr = &syscall.SysProcAttr{Pdeathsig: syscall.SIGKILL}
	return runtime.UnlockOSThread
}
