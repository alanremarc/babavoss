// Holds ports open through a stand-in for the Tailscale program.
package local

import (
	"context"
	"crypto/tls"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// The stand-in refuses the first start, as Tailscale does when two changes meet, and every start of port 81.
const standIn = `#!/bin/sh
if [ "$1" = status ]; then cat "$HERE/status"; exit; fi
echo "$2 $3" >> "$HERE/asked"
if [ ! -e "$HERE/busy" ]; then touch "$HERE/busy"; echo "Another client is changing the serve config; please try again."; exit 1; fi
if [ "$2" = --https=81 ]; then echo "listener already exists for port 81"; exit 1; fi
echo "Available within your tailnet:"
echo
echo "https://desk.example.ts.net/"
exec sleep 60
`

func TestTailnet(t *testing.T) {
	here := t.TempDir()
	t.Setenv("HERE", here)
	t.Setenv("PATH", here+":"+os.Getenv("PATH"))
	write := func(name, text string, mode os.FileMode) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(here, name), []byte(text), mode); err != nil {
			t.Fatal(err)
		}
	}
	write("tailscale", standIn, 0700)
	if off, err := ReadTailnet(here); off != nil || err != nil {
		t.Fatal("expected no address", off, err)
	}
	if WriteTailnet(here, "0443") == nil || WriteTailnet(here, "8443") != nil {
		t.Fatal("expected only a real port to be kept")
	}
	net, err := ReadTailnet(here)
	if err != nil || net.Port != "8443" {
		t.Fatal(net, err)
	}
	if !knowsCaller {
		if err := net.Find(t.Context()); err == nil || net.Origin.Host != "" {
			t.Fatal("expected no address where Voss cannot tell who connects")
		}
		t.Skip("the rest needs Linux")
	}
	for status, reason := range map[string]string{
		`{"BackendState":"Stopped"}`: "not connected",
		`{"BackendState":"Running"}`: "certificates",
		`{"BackendState":"Running","CertDomains":["desk.example.ts.net"],"Self":{"UserID":7,"Tags":["tag:server"]},"User":{"7":{"LoginName":"tagged"}}}`: "tag",
	} {
		write("status", status, 0600)
		if err := net.Find(t.Context()); err == nil || !strings.Contains(err.Error(), reason) {
			t.Fatalf("expected %q, got %v", reason, err)
		}
	}
	write("status", `{"BackendState":"Running","CertDomains":["desk.example.ts.net"],"Self":{"UserID":7},"User":{"7":{"LoginName":"owner@example.invalid"}}}`, 0600)
	if err := net.Find(t.Context()); err != nil || net.Origin.String() != "https://desk.example.ts.net:8443" || net.Owner != "owner@example.invalid" {
		t.Fatal(net.Origin.String(), net.Owner, err)
	}
	// Another machine is named as Tailscale names it. Nothing outside the network gets an address.
	if _, err := Machine(t.Context(), "desk"); err == nil {
		t.Fatal("expected no address without the name of the network")
	}
	write("status", `{"BackendState":"Running","MagicDNSSuffix":"example.ts.net"}`, 0600)
	for name, want := range map[string]string{
		"desk": "https://desk.example.ts.net", "Desk.example.ts.net": "https://desk.example.ts.net", "desk:443": "https://desk.example.ts.net",
		"home-server:8443": "https://home-server.example.ts.net:8443",
		"desk.example.com": "", "example.com/desk": "", "desk:0443": "", "desk:": "", "": "", "-desk": "",
	} {
		got, err := Machine(t.Context(), name)
		if got.String() != want || (err == nil) != (want != "") {
			t.Fatalf("%q: got %q, %v", name, got.String(), err)
		}
	}
	for range 2 {
		if err := net.Open("8443", "http://127.0.0.1:1"); err != nil {
			t.Fatal(err)
		}
	}
	asked, _ := os.ReadFile(filepath.Join(here, "asked"))
	if got := strings.Count(string(asked), "--https=8443 http://127.0.0.1:1"); got != 2 {
		t.Fatalf("expected one refused and one kept start, got %d", got)
	}
	if err := net.Open("81", "http://127.0.0.1:1"); err == nil || !strings.Contains(err.Error(), "already exists") {
		t.Fatal("expected the reason of Tailscale", err)
	}
	ended := net.Ended("8443")
	net.Shut(func(port string) bool { return port != "8443" })
	select {
	case <-ended:
		t.Fatal("the wrong port ended")
	default:
	}
	net.Shut(func(string) bool { return true })
	select {
	case <-ended:
	case <-time.After(5 * time.Second):
		t.Fatal("the port is still open")
	}
	if WriteTailnet(here, "") != nil || WriteTailnet(here, "") != nil {
		t.Fatal("expected the address to be off")
	}
}

// Every tailnet address leads to one stand-in, which answers as the machine that was asked.
func TestOthers(t *testing.T) {
	here := t.TempDir()
	t.Setenv("HERE", here)
	t.Setenv("PATH", here+":"+os.Getenv("PATH"))
	if err := os.WriteFile(filepath.Join(here, "tailscale"), []byte(standIn), 0700); err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	var asked []string
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		asked = append(asked, r.Host+r.URL.Path)
		switch r.Host {
		case "desk.example.ts.net", "attic.example.ts.net":
			io.WriteString(w, "voss 42")
		case "refused.example.ts.net":
			http.Error(w, "voss opens for its owner only", http.StatusForbidden)
		default:
			io.WriteString(w, "another program")
		}
	}))
	defer srv.Close()
	client := &http.Client{Transport: &http.Transport{
		TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
		DialContext: func(ctx context.Context, network, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, network, srv.Listener.Addr().String())
		},
	}}
	status := func(self string) {
		t.Helper()
		text := `{"BackendState":"Running","Self":` + self + `,"Peer":{
			"a":{"DNSName":"desk.example.ts.net.","UserID":7,"Online":true},
			"b":{"DNSName":"attic.example.ts.net.","UserID":7,"Online":true},
			"c":{"DNSName":"nas.example.ts.net.","UserID":7,"Online":true},
			"d":{"DNSName":"refused.example.ts.net.","UserID":7,"Online":true},
			"e":{"DNSName":"away.example.ts.net.","UserID":7,"Online":false},
			"f":{"DNSName":"server.example.ts.net.","UserID":7,"Online":true,"Tags":["tag:server"]},
			"g":{"DNSName":"friend.example.ts.net.","UserID":8,"Online":true}}}`
		if err := os.WriteFile(filepath.Join(here, "status"), []byte(text), 0600); err != nil {
			t.Fatal(err)
		}
	}
	status(`{"UserID":7}`)
	found, err := Machines{Client: client}.Others(t.Context())
	if err != nil || len(found) != 2 || found[0].Machine != "attic" || found[0].Origin != "https://attic.example.ts.net" || found[1].Machine != "desk" {
		t.Fatal(found, err)
	}
	mu.Lock()
	if len(asked) != 4 {
		t.Fatal("expected only the person's own machines that are there to be asked", asked)
	}
	for _, one := range asked {
		if !strings.HasSuffix(one, "/_/health") {
			t.Fatal(one)
		}
	}
	asked = nil
	mu.Unlock()
	// A tagged machine has no person whose other machines it could ask.
	status(`{"UserID":7,"Tags":["tag:server"]}`)
	if found, err := (Machines{Client: client}).Others(t.Context()); err != nil || len(found) != 0 || len(asked) != 0 {
		t.Fatal(found, err, asked)
	}
	if err := os.WriteFile(filepath.Join(here, "status"), []byte(`{"BackendState":"Stopped"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := (Machines{Client: client}).Others(t.Context()); err == nil {
		t.Fatal("expected Tailscale to be needed")
	}
}

func TestFolder(t *testing.T) {
	root := t.TempDir()
	for _, dir := range []string{"b/skills", "A", ".hidden", "c/x"} {
		if err := os.MkdirAll(filepath.Join(root, dir), 0700); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(root, "file"), nil, 0600); err != nil {
		t.Fatal(err)
	}
	apps := &Apps{Data: t.TempDir()}
	list, err := apps.Folder(root)
	if err != nil || list.Parent != filepath.Dir(root) || len(list.Folders) != 3 {
		t.Fatal(list, err)
	}
	if f := list.Folders; f[0].Name != "A" || f[1].Name != "b" || !f[1].Project || f[2].Project {
		t.Fatal(f)
	}
	if _, err := apps.Folder("relative"); err == nil {
		t.Fatal("expected a complete path to be required")
	}
	if _, err := apps.Folder(filepath.Join(root, "file")); err == nil {
		t.Fatal("expected a file to be refused")
	}
}
