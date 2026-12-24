// Package machine answers what the voss and the CLI ask of the computer: its name, its processes, its browser, and a new run of this program.
package machine

import (
	"bytes"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// Machine is the computer this process runs on.
type Machine struct{}

var _ contracts.Machine = Machine{}

// Name is what the person calls the computer: its host name without the domain, or "" when it has none.
func (Machine) Name() string {
	name, _ := os.Hostname()
	short, _, _ := strings.Cut(name, ".")
	return short
}

// ProcessAlive says whether a process runs. One that ended and waits for its parent does not.
func (Machine) ProcessAlive(pid int) bool {
	if pid <= 0 {
		return false
	}
	if err := syscall.Kill(pid, 0); err != nil && !errors.Is(err, syscall.EPERM) {
		return false
	}
	return !isZombie(pid)
}

func isZombie(pid int) bool {
	if runtime.GOOS != "linux" {
		return false
	}
	data, err := os.ReadFile(fmt.Sprintf("/proc/%d/stat", pid))
	if err != nil {
		return false
	}
	// "<pid> (<comm>) <state> ...", where comm may hold spaces and ')'.
	idx := bytes.LastIndexByte(data, ')')
	return idx >= 0 && idx+2 < len(data) && data[idx+2] == 'Z'
}

// Memory is how many bytes of memory this process holds.
func (Machine) Memory() int64 {
	if runtime.GOOS == "linux" {
		if data, err := os.ReadFile("/proc/self/statm"); err == nil {
			if fields := strings.Fields(string(data)); len(fields) >= 2 {
				if pages, err := strconv.ParseInt(fields[1], 10, 64); err == nil && pages > 0 {
					return pages * int64(os.Getpagesize())
				}
			}
		}
	}
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	return int64(mem.Sys)
}

// CPUTime is how long this process has used a processor.
func (Machine) CPUTime() time.Duration {
	var used syscall.Rusage
	if err := syscall.Getrusage(syscall.RUSAGE_SELF, &used); err != nil {
		return 0
	}
	return time.Duration(used.Utime.Nano() + used.Stime.Nano())
}

// Executable is the path of this program.
func (Machine) Executable() (string, error) {
	return os.Executable()
}

// OpenBrowser shows a page in the person's browser, and does not wait for it.
func (Machine) OpenBrowser(url string) error {
	opener := "open"
	if runtime.GOOS == "linux" {
		if os.Getenv("DISPLAY") == "" && os.Getenv("WAYLAND_DISPLAY") == "" {
			return errors.New("this session has no display")
		}
		opener = "xdg-open"
	}
	cmd := exec.Command(opener, url)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

// Relaunch starts this program again, on its own and without output.
func (m Machine) Relaunch(args, env []string) error {
	exe, err := m.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(exe, args...)
	cmd.Env = append(os.Environ(), env...)
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}
