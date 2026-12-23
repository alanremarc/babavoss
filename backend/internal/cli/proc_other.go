// Whether a process runs, and how to end it, for `baba voss stop`. For systems other than Unix.
//go:build !unix

package cli

import (
	"os"
	"time"
)

func isProcessAlive(pid int) bool {
	if pid <= 1 || pid == os.Getpid() {
		return false
	}
	_, err := os.FindProcess(pid)
	return err == nil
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
	proc, err := os.FindProcess(pid)
	if err != nil {
		return nil
	}
	if err := proc.Kill(); err != nil {
		return nil
	}
	_ = waitProcessExit(pid, wait)
	return nil
}
