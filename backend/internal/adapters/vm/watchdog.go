// Stops a VM whose program runs too long, takes too much memory, or crashes the runtime.
package vm

import (
	"fmt"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

func readProcessRSSBytes() int64 {
	if runtime.GOOS == "linux" {
		if data, err := os.ReadFile("/proc/self/statm"); err == nil {
			fields := strings.Fields(string(data))
			if len(fields) >= 2 {
				if pages, parseErr := strconv.ParseInt(fields[1], 10, 64); parseErr == nil && pages > 0 {
					return pages * int64(os.Getpagesize())
				}
			}
		}
	}
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	return int64(m.Sys)
}

// memoryCeiling is how far a VM may grow outside its own heap limit before it is aborted.
func (inst *qjsInstance) memoryCeiling() int64 {
	return max(int64(inst.limits.memoryLimit)*2, 32*1024*1024)
}

// startExecWatchdog aborts the VM when a run takes too long or takes too much memory. It returns what ends the watch.
func (inst *qjsInstance) startExecWatchdog(label string, timeout time.Duration) func() {
	baselineRSS := readProcessRSSBytes()
	rssDeltaLimit := inst.memoryCeiling()

	done := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		execTimer := time.NewTimer(timeout)
		defer execTimer.Stop()
		memTicker := time.NewTicker(50 * time.Millisecond)
		defer memTicker.Stop()

		for {
			select {
			case <-done:
				return
			case <-inst.ctx.Done():
				return
			case <-execTimer.C:
				inst.abort(fmt.Sprintf("%s timed out after %s", label, timeout))
				return
			case <-memTicker.C:
				curRSS := readProcessRSSBytes()
				if delta := curRSS - baselineRSS; delta > rssDeltaLimit {
					inst.abort(fmt.Sprintf("%s RSS spike +%d MiB exceeded limit %d MiB", label, delta/(1024*1024), rssDeltaLimit/(1024*1024)))
					return
				}
			}
		}
	}()

	var once sync.Once
	return func() {
		once.Do(func() {
			close(done)
			wg.Wait()
		})
	}
}

func (inst *qjsInstance) runProtected(label string, fn func()) (panicked bool) {
	defer func() {
		if r := recover(); r != nil {
			panicked = true
			inst.abort(fmt.Sprintf("%s panicked: %v", label, r))
		}
	}()
	fn()
	return false
}
