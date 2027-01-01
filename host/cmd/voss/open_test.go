// Follows the tailnet address through a Tailscale that starts late, refuses and ends, on a fake clock.
package main

import (
	"bufio"
	"context"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"syscall"
	"testing"
	"testing/synctest"
	"time"

	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/local"
)

// Answers by how often it was asked. A port that it opened stays open until a line arrives in `end`.
const unsteadyTailscale = `#!/bin/sh
echo "$*" >> "$HERE/calls"
case "$1 $(grep -c "^$1 " "$HERE/calls")" in
"status 1" | "status 2") exit 1 ;;
"status 3") echo '{"BackendState":"Stopped"}'; exit ;;
"status "*) echo '{"BackendState":"Running","CertDomains":["desk.example.ts.net"],"Self":{"UserID":7},"User":{"7":{"LoginName":"owner@example.invalid"}}}'; exit ;;
"serve 1" | "serve 3") echo "access denied"; exit 1 ;;
esac
echo "https://desk.example.ts.net/"
read line < "$HERE/end"
`

func TestOpenTriesAgain(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("the tailnet address needs Linux")
	}
	here, data := t.TempDir(), t.TempDir()
	t.Setenv("HERE", here)
	t.Setenv("PATH", here+":"+os.Getenv("PATH"))
	if err := os.WriteFile(filepath.Join(here, "tailscale"), []byte(unsteadyTailscale), 0700); err != nil {
		t.Fatal(err)
	}
	if err := syscall.Mkfifo(filepath.Join(here, "end"), 0600); err != nil {
		t.Fatal(err)
	}
	// Open for both directions, so that neither end waits for the other one.
	end, err := os.OpenFile(filepath.Join(here, "end"), os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer end.Close()
	if err := local.WriteTailnet(data, "443"); err != nil {
		t.Fatal(err)
	}
	devices, err := local.ReadTailnet(data)
	if err != nil {
		t.Fatal(err)
	}

	const up = "Voss https://desk.example.ts.net/  ·  on your other devices"
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	defer r.Close()
	// Tailscale ends each time the address is announced. This runs outside the bubble, whose clock stands still meanwhile.
	said := make(chan []string, 1)
	go func() {
		var lines []string
		for text := bufio.NewScanner(r); text.Scan(); {
			lines = append(lines, text.Text())
			if text.Text() == up {
				end.WriteString("end\n")
			}
		}
		said <- lines
	}()

	stdout, stderr := os.Stdout, os.Stderr
	os.Stdout, os.Stderr = w, w
	var targets []string
	func() {
		defer func() { os.Stdout, os.Stderr = stdout, stderr; w.Close() }()
		synctest.Test(t, func(t *testing.T) {
			defer devices.Shut(func(string) bool { return true })
			// Seven waits of three seconds lie between the eight tries at 0 to 18 seconds and the one that no longer starts.
			ctx, stop := context.WithTimeout(t.Context(), 19*time.Second)
			defer stop()
			began := time.Now()
			open(ctx, devices, func(target string) http.Handler {
				targets = append(targets, target)
				return http.NotFoundHandler()
			}, func(h http.Handler) *http.Server {
				// A server that waits for connections would hold the clock. This one has ended already.
				srv := &http.Server{Handler: h}
				srv.Close()
				return srv
			})
			if waited := time.Since(began); waited != 19*time.Second {
				t.Errorf("ended after %v", waited)
			}
		})
	}()

	// A reason is said once while it lasts, and again after the address was up.
	const down = "Voss tailnet address unavailable: "
	want := []string{down + "Tailscale does not answer", down + "Tailscale is not connected", down + "Tailscale: access denied", up, down + "Tailscale: access denied", up}
	if got := <-said; !slices.Equal(got, want) {
		t.Errorf("said\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if len(targets) != 1 {
		t.Fatal("expected one server for all tries", targets)
	}
	// The owner is known after the first answer, and each address leads to the same server.
	status, serve := "status --json --peers=false\n", "serve --https=443 "+targets[0]+"\n"
	calls, err := os.ReadFile(filepath.Join(here, "calls"))
	if wanted := strings.Repeat(status, 4) + strings.Repeat(serve, 4); err != nil || string(calls) != wanted {
		t.Errorf("asked\n%swant\n%s%v", calls, wanted, err)
	}
}
