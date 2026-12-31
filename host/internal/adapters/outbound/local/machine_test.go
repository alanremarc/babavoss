// Asks for another machine while Tailscale is missing, failing, stopped or silent.
package local

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestMachineWithoutTailscale(t *testing.T) {
	here := t.TempDir()
	t.Setenv("PATH", here)
	// No program at all: a person without Tailscale reads the same sentence, not the error of a missing file.
	if _, err := Machine(t.Context(), "desk"); err == nil || err.Error() != "Tailscale does not answer" {
		t.Fatal(err)
	}
	program := func(script string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(here, "tailscale"), []byte("#!/bin/sh\n"+script+"\n"), 0700); err != nil {
			t.Fatal(err)
		}
	}
	t.Setenv("PATH", here+":"+os.Getenv("PATH"))
	for script, reason := range map[string]string{
		`echo "failed to connect to local tailscaled" >&2; exit 1`:                  "Tailscale does not answer",
		`echo '{"BackendState":"NeedsLogin","MagicDNSSuffix":"example.ts.net"}'`:    "Tailscale is not connected",
		`echo '{"BackendState":"Stopped","MagicDNSSuffix":"example.ts.net"}'`:       "Tailscale is not connected",
		`echo '{"BackendState":"Running"}'`:                                         "desk is no machine of your Tailscale network",
		`echo '{"BackendState":"Running","MagicDNSSuffix":"example.ts.net"}'; exit`: "",
	} {
		program(script)
		got, err := Machine(t.Context(), "desk")
		if reason == "" && (err != nil || got.String() != "https://desk.example.ts.net") {
			t.Fatal(got.String(), err)
		}
		if reason != "" && (err == nil || !strings.HasPrefix(err.Error(), reason) || got.String() != "") {
			t.Fatalf("%s: expected %q, got %q %v", script, reason, got.String(), err)
		}
	}
	// A Tailscale that hangs does not hold a command for longer than its caller waits.
	program("exec sleep 60")
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	answered := make(chan error, 1)
	go func() { _, err := Machine(ctx, "desk"); answered <- err }()
	select {
	case err := <-answered:
		if err == nil || err.Error() != "Tailscale does not answer" {
			t.Fatal(err)
		}
	case <-time.After(4 * time.Second):
		t.Fatal("a silent Tailscale held the command past the time of its caller")
	}
}
