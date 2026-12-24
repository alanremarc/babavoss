// How the voss is: what it uses and runs now, and whether the system runs it as a service.
package voss

import (
	"context"
	"math"
	"os"
	"runtime"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// statusNow says what the voss is, uses, and runs, and whether it is installed as a service.
func (v *Voss) statusNow(ctx context.Context) (contracts.ApiStatusResponse, error) {
	service, err := v.serviceStatus(ctx)
	if err != nil {
		return contracts.ApiStatusResponse{}, err
	}
	v.runMu.RLock()
	startedAt := v.startedAt
	v.runMu.RUnlock()
	return contracts.ApiStatusResponse{
		PID:      os.Getpid(),
		Port:     v.port(),
		Address:  v.address(),
		Version:  vossVersion,
		DataDir:  v.dataDir,
		UptimeMs: max(0, time.Since(startedAt).Milliseconds()),
		VM:       v.vms.Name(),
		Mode:     v.mode,
		Service:  service,
		Health:   v.health(),
	}, nil
}

func (v *Voss) health() contracts.VossHealth {
	var mem runtime.MemStats
	runtime.ReadMemStats(&mem)
	awake := v.babas.List(false)
	shown := 0
	for _, info := range awake {
		if info.Status == contracts.BabaShown {
			shown++
		}
	}
	status := "healthy"
	if v.isStopped() {
		status = "degraded"
	}
	return contracts.VossHealth{
		Status:         status,
		RSSBytes:       v.machine.Memory(),
		HeapUsedBytes:  int64(mem.HeapAlloc),
		HeapTotalBytes: int64(mem.HeapSys),
		CPUPercent:     v.cpu.percentNow(v.machine),
		AwakeBabas:     len(awake),
		ShownBabas:     shown,
		SSEClients:     v.studio.count(),
		HeldCalls:      len(v.held.all()),
	}
}

// cpuMeter measures how busy the process was between two looks.
type cpuMeter struct {
	mu      sync.Mutex
	used    time.Duration
	at      time.Time
	percent float64
}

func (m *cpuMeter) percentNow(machine contracts.Machine) float64 {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := time.Now()
	if elapsed := now.Sub(m.at); elapsed >= 200*time.Millisecond { // a shorter time says little
		used := machine.CPUTime()
		percent := float64(used-m.used) / float64(elapsed) * 100
		m.percent = math.Round(min(max(percent, 0), 100)*10) / 10
		m.used, m.at = used, now
	}
	return m.percent
}

// serviceCache keeps what the system said of the service for a few seconds, since asking starts a process.
type serviceCache struct {
	mu     sync.Mutex
	status contracts.ServiceStatus
	at     time.Time
}

func (c *serviceCache) clear() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.at = time.Time{}
}

func (v *Voss) serviceStatus(ctx context.Context) (contracts.ServiceStatus, error) {
	v.service.mu.Lock()
	defer v.service.mu.Unlock()
	if time.Since(v.service.at) < 5*time.Second {
		return v.service.status, nil
	}
	status, err := v.serviceManager(nil).Inspect(ctx)
	if err == nil {
		v.service.status, v.service.at = status, time.Now()
	}
	return status, err
}

func (v *Voss) serviceManager(beforeStart func() error) contracts.ServiceManager {
	executable, err := v.machine.Executable()
	if err != nil || executable == "" {
		executable = "babavoss"
	}
	return v.newService(contracts.ServiceSpec{
		Executable:  executable,
		Args:        []string{"voss", "start", "--foreground"},
		DataDir:     v.dataDir,
		Port:        v.port(),
		BeforeStart: beforeStart,
	})
}

// installService has the system run the voss from now on. A temporary voss hands its port over to the service and ends.
func (v *Voss) installService(ctx context.Context) (contracts.ApiServiceActionResponse, error) {
	defer v.service.clear()
	res := contracts.ApiServiceActionResponse{OK: true, Action: "install"}
	service, err := v.serviceManager(nil).Inspect(ctx)
	if err != nil {
		return res, err
	}
	if !service.Supported || service.UnitFile == "" {
		res.OK, res.Service = false, service
		res.Message = "Auto-start user services are only supported on Linux (systemd) and macOS (launchd)."
		return res, nil
	}
	if v.mode != contracts.VossRunModeTemporary {
		installed, err := v.serviceManager(nil).Install(ctx)
		res.UnitFile, res.Service = installed.UnitFile, installed.Service
		return res, err
	}

	time.AfterFunc(60*time.Millisecond, func() { // once the answer is on its way
		v.endsItself.Store(true)
		handOver := v.serviceManager(func() error { return v.Stop(context.Background()) })
		if _, err := handOver.Install(context.Background()); err != nil {
			v.logf("service install handoff failed: %v", err)
			v.exit(1)
			return
		}
		v.exit(0)
	})
	service.Installed, service.Active = true, true
	res.UnitFile, res.Service, res.HandingOff = service.UnitFile, service, true
	res.Message = "Installing user service and handing off port…"
	return res, nil
}

func (v *Voss) removeService(ctx context.Context) (contracts.ApiServiceActionResponse, error) {
	defer v.service.clear()
	removed, err := v.serviceManager(nil).Remove(ctx)
	return contracts.ApiServiceActionResponse{OK: true, Action: "remove", UnitFile: removed.UnitFile, Service: removed.Service}, err
}
