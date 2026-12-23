// The one binary: the baba command, and the voss it starts.
package main

import (
	"context"
	"os"

	"github.com/alanremarc/babavoss/backend/internal/cli"
	"github.com/alanremarc/babavoss/backend/internal/voss"
)

var version = "0.95.0-dev"

func main() {
	os.Exit(cli.Run(context.Background(), os.Args[1:], cli.Deps{
		Stdout:            os.Stdout,
		Stderr:            os.Stderr,
		Version:           version,
		RunForegroundVoss: voss.RunForeground,
	}))
}
