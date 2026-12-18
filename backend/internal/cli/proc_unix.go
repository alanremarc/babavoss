// Unix process liveness check and graceful/forced termination helpers for daemon stop fallback.
//go:build unix

package cli

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"runtime"
	"syscall"
	"time"
)

func isZombieProcess(pid int) bool {
	if runtime.GOOS != "linux" {
		return false
	}
	data, err := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	if err != nil {
		return false
	}
	// Format: "<pid> (<comm>) <state> ..." where comm may contain spaces or ')'.
	idx := bytes.LastIndexByte(data, ')')
	if idx < 0 || idx+2 >= len(data) {
		return false
	}
	return data[idx+2] == 'Z'
}

func isProcessAlive(pid int) bool {
	if pid <= 1 || pid == os.Getpid() {
		return false
	}
	err := syscall.Kill(pid, 0)
	if err != nil && !errors.Is(err, syscall.EPERM) {
		return false
	}
	return !isZombieProcess(pid)
}

func waitProcessExit(pid int, wait time.Duration) bool {
	if !isProcessAlive(pid) {
		return true
	}
	deadline := time.Now().Add(wait)
	for time.Now().Before(deadline) {
		time.Sleep(25 * time.Millisecond)
		if !isProcessAlive(pid) {
			return true
		}
	}
	return !isProcessAlive(pid)
}

func terminateProcess(pid int, wait time.Duration) error {
	if pid <= 1 || pid == os.Getpid() {
		return nil
	}
	if !isProcessAlive(pid) {
		return nil
	}
	if err := syscall.Kill(pid, syscall.SIGTERM); err != nil {
		if errors.Is(err, syscall.ESRCH) {
			return nil
		}
		return err
	}
	if waitProcessExit(pid, wait) {
		return nil
	}
	if err := syscall.Kill(pid, syscall.SIGKILL); err != nil && !errors.Is(err, syscall.ESRCH) {
		return err
	}
	_ = waitProcessExit(pid, 500*time.Millisecond)
	return nil
}
