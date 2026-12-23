// Tests the start and the stop of a voss.
package voss

import (
	"context"
	"fmt"
	"net/http"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/adapters/vm"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestPingBootIDRotationAndStopCleanup(t *testing.T) {
	dataDir := t.TempDir()
	home := t.TempDir()

	v1 := New(Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
		VMRunner:       vm.NewQuickJS(),
	})
	info1, err := v1.Start(context.Background())
	if err != nil {
		t.Fatalf("v1.Start: %v", err)
	}
	ping1 := decodeBodyJSON[struct {
		OK     bool   `json:"ok"`
		BootID string `json:"bootId"`
	}](t, doReq(t, http.MethodGet, baseURL(v1)+"/__api/ping", "", nil, nil))
	if !ping1.OK || ping1.BootID == "" {
		t.Fatalf("unexpected ping1: %+v", ping1)
	}

	if err := v1.Stop(context.Background()); err != nil {
		t.Fatalf("v1.Stop: %v", err)
	}

	// voss.json must be removed after Stop.
	if gone, err := stores.NewFileVossStore(stores.ResolveDataDir(v1.dataDir)).Running(); err != nil || gone != nil {
		t.Fatalf("expected voss.json removed after Stop, got %+v err=%v", gone, err)
	}

	// Second voss boot generates a distinct bootId.
	v2, info2 := startTestVoss(t, Options{
		DataDir:        dataDir,
		Port:           intPtr(0),
		DefaultHomeDir: home,
		WatchSkills:    boolPtr(false),
	})
	ping2 := decodeBodyJSON[struct {
		OK     bool   `json:"ok"`
		BootID string `json:"bootId"`
	}](t, doReq(t, http.MethodGet, baseURL(v2)+"/__api/ping", "", nil, nil))
	if !ping2.OK || ping2.BootID == "" || ping2.BootID == ping1.BootID {
		t.Fatalf("expected distinct bootId on restart: boot1=%q boot2=%q (ports %d, %d)", ping1.BootID, ping2.BootID, info1.Port, info2.Port)
	}
}

func TestStopSavesQuietState(t *testing.T) {
	dataDir, home := t.TempDir(), t.TempDir()
	makeSkill(t, home, "alpha", map[string]any{
		"schemaVersion": 1, "name": "alpha", "version": "0.1.0", "description": "alpha",
		"entry": "./blueprint.ts", "dist": "./dist",
	}, scopeProgramJS)
	v, _ := startTestVoss(t, Options{
		DataDir: dataDir, Port: intPtr(0), DefaultHomeDir: home,
		WatchSkills: boolPtr(false), VMRunner: vm.NewQuickJS(),
	})
	ctx := context.Background()
	opened, err := v.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "alpha", HomeDir: home})
	if err != nil {
		t.Fatal(err)
	}
	for gen, action := range []string{"add", "peek"} {
		if _, err := v.actForAgent(ctx, contracts.ApiActRequest{BabaID: opened.BabaID, Action: action, Gen: gen}); err != nil {
			t.Fatal(err)
		}
	}
	if err := v.Stop(ctx); err != nil {
		t.Fatal(err)
	}
	saved, err := v.saves.Load(ctx, opened.BabaID)
	if err != nil || saved == nil || saved.Gen != 1 || fmt.Sprint(saved.State) != "map[n:2]" {
		t.Fatalf("quiet state was not saved: %+v err=%v", saved, err)
	}
}
