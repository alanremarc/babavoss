// Keeps every test in this package away from the real data folder and port, whatever flags a test passes.
package daemon

import (
	"os"
	"testing"
)

func TestMain(m *testing.M) {
	// A test that starts the daemon by its own executable would otherwise start this suite again, endlessly.
	if len(os.Args) > 1 && os.Args[1] == "daemon" {
		os.Exit(1)
	}
	dir, err := os.MkdirTemp("", "babavoss-test-")
	if err != nil {
		panic(err)
	}
	for name, value := range map[string]string{"HOME": dir, "BABAVOSS_DATA": dir, "BABAVOSS_PORT": "0"} {
		if err := os.Setenv(name, value); err != nil {
			panic(err)
		}
	}
	code := m.Run()
	_ = os.RemoveAll(dir)
	os.Exit(code)
}
