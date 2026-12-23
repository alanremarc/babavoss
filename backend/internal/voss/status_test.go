// Tests what the voss says of itself, its service, and its restart.
package voss

import (
	"context"
	"net/http"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type fakeServiceManager struct {
	mu        sync.Mutex
	installed bool
}

func (f *fakeServiceManager) statusLocked() contracts.ServiceStatus {
	return contracts.ServiceStatus{
		Supported:      true,
		Platform:       "linux",
		Manager:        contracts.ServiceManagerSystemd,
		Installed:      f.installed,
		Active:         f.installed,
		UnitFile:       "/tmp/babavoss.service",
		InstallCommand: "baba service install",
		RemoveCommand:  "baba service remove",
	}
}

func (f *fakeServiceManager) Inspect(_ context.Context) (contracts.ServiceStatus, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.statusLocked(), nil
}

func (f *fakeServiceManager) Install(_ context.Context) (contracts.ServiceChange, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.installed = true
	return contracts.ServiceChange{
		UnitFile: "/tmp/babavoss.service",
		Service:  f.statusLocked(),
	}, nil
}

func (f *fakeServiceManager) Remove(_ context.Context) (contracts.ServiceChange, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.installed = false
	return contracts.ServiceChange{
		UnitFile: "/tmp/babavoss.service",
		Service:  f.statusLocked(),
	}, nil
}

func (f *fakeServiceManager) Restart(_ context.Context) error {
	return nil
}

func TestHealthServiceConsentAndRestart(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()
	svc := &fakeServiceManager{}
	var restarted atomic.Bool

	v, info := startTestVoss(t, Options{
		DataDir:           dataDir,
		Port:              intPtr(0),
		DefaultHomeDir:    home,
		WatchSkills:       boolPtr(false),
		RunMode:           contracts.VossRunModeTemporary,
		NewServiceManager: func(contracts.ServiceSpec) contracts.ServiceManager { return svc },
		OnRestart: func() {
			restarted.Store(true)
		},
	})
	v.exit = func(int) {} // a temporary voss ends when its service takes over
	installed := func() bool {
		status, _ := svc.Inspect(context.Background())
		return status.Installed
	}

	auth := map[string]string{"Authorization": "Bearer " + info.Token}
	statusResp := doReq(t, http.MethodGet, baseURL(v)+"/__api/status", "", auth, nil)
	if statusResp.StatusCode != 200 {
		t.Fatalf("/__api/status: status=%d", statusResp.StatusCode)
	}
	status := decodeBodyJSON[contracts.ApiStatusResponse](t, statusResp)
	if status.Mode != contracts.VossRunModeTemporary ||
		status.Service.Installed ||
		status.Service.Manager != contracts.ServiceManagerSystemd ||
		status.VM != "qjs" ||
		status.Health.Status != "healthy" ||
		status.Health.RSSBytes <= 0 ||
		status.Health.HeapUsedBytes <= 0 {
		t.Fatalf("unexpected /__api/status: %+v", status)
	}

	// Without consent header -> 403.
	deniedInstall := doReq(t, http.MethodPost, baseURL(v)+"/__api/service/install", "", auth, nil)
	if deniedInstall.StatusCode != 403 {
		t.Fatalf("install without consent: expected 403, got %d", deniedInstall.StatusCode)
	}
	_ = deniedInstall.Body.Close()

	deniedPick := doReq(t, http.MethodPost, baseURL(v)+"/__api/fs/pick", "", auth, nil)
	if deniedPick.StatusCode != 403 {
		t.Fatalf("fs/pick without consent: expected 403, got %d", deniedPick.StatusCode)
	}
	_ = deniedPick.Body.Close()

	// With consent header -> installs and removes cleanly.
	consentHeaders := map[string]string{
		"Authorization":  "Bearer " + info.Token,
		"X-Baba-Consent": "user-confirmed",
	}
	okInstall := doReq(t, http.MethodPost, baseURL(v)+"/__api/service/install", "", consentHeaders, nil)
	if okInstall.StatusCode != 200 {
		t.Fatalf("install with consent: status=%d body=%s", okInstall.StatusCode, readBodyString(t, okInstall))
	}
	_ = okInstall.Body.Close()
	pollUntil(t, 2*time.Second, 15*time.Millisecond, "the service to be installed", installed)

	okRemove := doReq(t, http.MethodPost, baseURL(v)+"/__api/service/remove", "", consentHeaders, nil)
	if okRemove.StatusCode != 200 {
		t.Fatalf("remove with consent: status=%d", okRemove.StatusCode)
	}
	_ = okRemove.Body.Close()
	if installed() {
		t.Fatalf("expected fake service manager to be removed")
	}

	// POST /__api/restart triggers OnRestart callback.
	restartResp := doReq(t, http.MethodPost, baseURL(v)+"/__api/restart", "", auth, nil)
	if restartResp.StatusCode != 200 {
		t.Fatalf("restart: status=%d", restartResp.StatusCode)
	}
	_ = restartResp.Body.Close()

	pollUntil(t, 2*time.Second, 15*time.Millisecond, "OnRestart invoked", func() bool {
		return restarted.Load()
	})
}
