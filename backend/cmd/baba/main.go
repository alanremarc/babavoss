// Single static binary entrypoint for the Baba Studio host daemon and `baba` CLI.
package main

import (
	"context"
	"os"

	"github.com/alanremarc/babavoss/backend/internal/cli"
	"github.com/alanremarc/babavoss/backend/internal/daemon"
)

var version = "0.94.0-dev"

func main() {
	os.Exit(cli.Run(context.Background(), os.Args[1:], cli.Deps{
		Stdout:              os.Stdout,
		Stderr:              os.Stderr,
		Version:             version,
		RunForegroundDaemon: daemon.RunForeground,
	}))
}
