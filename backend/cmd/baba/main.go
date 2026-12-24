// The one binary: the baba command, the voss it starts, and the adapters both work through.
package main

import (
	"context"
	"os"

	"github.com/alanremarc/babavoss/backend/internal/adapters/machine"
	"github.com/alanremarc/babavoss/backend/internal/adapters/service"
	"github.com/alanremarc/babavoss/backend/internal/adapters/stores"
	"github.com/alanremarc/babavoss/backend/internal/cli"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/voss"
)

var version = "0.95.0"

func main() {
	os.Exit(cli.Run(context.Background(), os.Args[1:], cli.Deps{
		Stdout:         os.Stdout,
		Stderr:         os.Stderr,
		Version:        version,
		ResolveDataDir: func(flag string) string { return stores.ResolveDataDir(flag).Root },
		ResolvePort:    stores.ResolveVossPort,
		ReadVossInfo: func(dataDir string) (*contracts.VossInfo, error) {
			return stores.NewFileVossStore(stores.ResolveDataDir(dataDir)).Running()
		},
		RemoveVossInfo: func(dataDir string) error {
			return stores.NewFileVossStore(stores.ResolveDataDir(dataDir)).ClearRunning()
		},
		NewServiceManager: func(spec contracts.ServiceSpec) contracts.ServiceManager {
			return service.NewManager(service.Options{ServiceSpec: spec})
		},
		ProcessAlive:      machine.Machine{}.ProcessAlive,
		OpenBrowser:       machine.Machine{}.OpenBrowser,
		RunForegroundVoss: voss.RunForeground,
	}))
}
