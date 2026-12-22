// Host health sampling (RSS, heap, CPU, baba counts) and OS service manager adapter.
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

	snapshots := d.babas.List(false)
	browserBabas := 0
	headlessBabas := 0
	for _, snap := range snapshots {
		switch snap.Runtime {
		case contracts.BabaRuntimeBrowser:
			browserBabas++
		case contracts.BabaRuntimeHeadless:
			headlessBabas++
		}
	}

	d.sseMu.RLock()
	sseCount := len(d.sseListeners)
	d.sseMu.RUnlock()

	status := "degraded"
	d.stateMu.RLock()
	if d.server != nil && !d.stopped {
		status = "healthy"
	}
	d.stateMu.RUnlock()

	return contracts.HostHealth{
		Status:         status,
		RSSBytes:       rssBytes,
		HeapUsedBytes:  heapUsed,
		HeapTotalBytes: heapTotal,
		CPUPercent:     cpuPercent,
		OpenBabas:      browserBabas + headlessBabas,
		BrowserBabas:   browserBabas,
		HeadlessBabas:  headlessBabas,
		SSEClients:     sseCount,
		HeldCalls:      len(d.held.list()),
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
		DataDir:     d.paths.Root,
		Port:        d.Port(),
		HomeDir:     d.defaultHomeDir,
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

// GetStatus returns host daemon status, runtime health metrics, and OS service inspection.
func (d *Daemon) GetStatus(ctx context.Context) (contracts.ApiStatusResponse, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	var svcStatus contracts.ServiceStatus
	if d.customServiceManager == nil {
		d.serviceCacheMu.Lock()
		if !d.cachedServiceAt.IsZero() && time.Since(d.cachedServiceAt) < 5*time.Second {
			svcStatus = d.cachedService
			d.serviceCacheMu.Unlock()
		} else {
			d.serviceCacheMu.Unlock()
			inspected, err := d.getServiceManager().Inspect(ctx)
			if err != nil {
				return contracts.ApiStatusResponse{}, err
			}
			svcStatus = inspected
			d.serviceCacheMu.Lock()
			d.cachedService = inspected
			d.cachedServiceAt = time.Now()
			d.serviceCacheMu.Unlock()
		}
	} else {
		var err error
		svcStatus, err = d.getServiceManager().Inspect(ctx)
		if err != nil {
			return contracts.ApiStatusResponse{}, err
		}
	}

	d.stateMu.RLock()
	startedAt := d.startedAt
	d.stateMu.RUnlock()

	uptimeMs := int64(0)
	if !startedAt.IsZero() {
		uptimeMs = max(0, time.Since(startedAt).Milliseconds())
	}

	return contracts.ApiStatusResponse{
		PID:             os.Getpid(),
		Port:            d.Port(),
		Version:         DaemonVersion,
		DataDir:         d.paths.Root,
		UptimeMs:        uptimeMs,
		HeadlessBackend: d.headless.Name(),
		Mode:            d.mode,
		Service:         svcStatus,
		Health:          d.sampleHealth(),
	}, nil
}
