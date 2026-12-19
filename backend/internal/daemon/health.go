// Host health sampling (RSS, heap, CPU, task counts) and OS service manager adapter.
package daemon

import (
	"context"
	"math"
	"os"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/service"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func readRSSBytes(memStats *runtime.MemStats) int64 {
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
	if memStats != nil && memStats.Sys > 0 {
		return int64(memStats.Sys)
	}
	return 0
}

func (d *Daemon) sampleHealth() contracts.HostHealth {
	now := time.Now()

	d.healthMu.Lock()
	elapsed := now.Sub(d.lastCPUAt)
	if elapsed >= 200*time.Millisecond {
		curCPU := sampleProcessCPUTime()
		diff := curCPU - d.lastCPUTime
		if diff < 0 {
			diff = 0
		}
		pct := (float64(diff) / float64(elapsed)) * 100.0
		if pct < 0 {
			pct = 0
		}
		if pct > 100 {
			pct = 100
		}
		d.lastCPUPercent = math.Round(pct*10) / 10
		d.lastCPUTime = curCPU
		d.lastCPUAt = now
	}
	cpuPercent := d.lastCPUPercent
	d.healthMu.Unlock()

	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)

	heapUsed := int64(mem.HeapAlloc)
	if heapUsed == 0 {
		heapUsed = int64(mem.Alloc)
	}
	heapTotal := int64(mem.HeapSys)
	if heapTotal == 0 {
		heapTotal = int64(mem.Sys)
	}
	rssBytes := readRSSBytes(&mem)

	snapshots := d.tasks.List(false)
	browserTasks := 0
	headlessTasks := 0
	for _, snap := range snapshots {
		switch snap.Runtime {
		case contracts.TaskRuntimeBrowser:
			browserTasks++
		case contracts.TaskRuntimeHeadless:
			headlessTasks++
		}
	}

	d.sseMu.RLock()
	sseCount := len(d.sseListeners)
	d.sseMu.RUnlock()

	d.pendingMu.RLock()
	pendingCount := len(d.pendingPermissions)
	d.pendingMu.RUnlock()

	status := "degraded"
	d.stateMu.RLock()
	if d.server != nil && !d.stopped {
		status = "healthy"
	}
	d.stateMu.RUnlock()

	return contracts.HostHealth{
		Status:             status,
		RSSBytes:           rssBytes,
		HeapUsedBytes:      heapUsed,
		HeapTotalBytes:     heapTotal,
		CPUPercent:         cpuPercent,
		OpenTasks:          browserTasks + headlessTasks,
		BrowserTasks:       browserTasks,
		HeadlessTasks:      headlessTasks,
		SSEClients:         sseCount,
		PendingPermissions: pendingCount,
	}
}

type osServiceManagerAdapter struct {
	mgr *service.OsHostServiceManager
}

var _ contracts.HostServiceManager = (*osServiceManagerAdapter)(nil)

func toContractServiceStatus(s service.Status) contracts.ServiceStatus {
	return contracts.ServiceStatus{
		Supported:      s.Supported,
		Platform:       s.Platform,
		Manager:        contracts.ServiceManagerKind(s.Manager),
		Installed:      s.Installed,
		Active:         s.Active,
		UnitFile:       s.UnitFile,
		InstallCommand: s.InstallCommand,
		RemoveCommand:  s.RemoveCommand,
	}
}

func (a *osServiceManagerAdapter) Inspect(_ context.Context) (contracts.ServiceStatus, error) {
	return toContractServiceStatus(a.mgr.Inspect()), nil
}

func (a *osServiceManagerAdapter) Install(_ context.Context) (contracts.ServiceInstallResult, error) {
	res, err := a.mgr.Install()
	if err != nil {
		return contracts.ServiceInstallResult{}, err
	}
	return contracts.ServiceInstallResult{
		UnitFile: res.UnitFile,
		Service:  toContractServiceStatus(res.Service),
	}, nil
}

func (a *osServiceManagerAdapter) Remove(_ context.Context) (contracts.ServiceRemoveResult, error) {
	res, err := a.mgr.Remove()
	if err != nil {
		return contracts.ServiceRemoveResult{}, err
	}
	return contracts.ServiceRemoveResult{
		UnitFile: res.UnitFile,
		Service:  toContractServiceStatus(res.Service),
	}, nil
}

func (a *osServiceManagerAdapter) Restart(_ context.Context) error {
	return a.mgr.Restart()
}

func (d *Daemon) createOsServiceManager(beforeStart func() error) *osServiceManagerAdapter {
	exe, err := os.Executable()
	if err != nil || exe == "" {
		exe = "babavoss"
	}
	mgr := service.NewManager(service.Options{
		Executable:  exe,
		Args:        []string{"daemon", "start", "--foreground"},
		SurfaceHome: d.paths.Root,
		Port:        d.Port(),
		ProjectDir:  d.defaultProjectDir,
		BeforeStart: beforeStart,
	})
	return &osServiceManagerAdapter{mgr: mgr}
}

func (d *Daemon) getServiceManager() contracts.HostServiceManager {
	if d.customServiceManager != nil {
		return d.customServiceManager
	}
	return d.createOsServiceManager(nil)
}
