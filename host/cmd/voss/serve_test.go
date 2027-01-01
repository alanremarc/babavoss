// Runs `voss serve` from its first word to the signal that ends it.
package main

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/adapters/outbound/local"
)

// alone keeps a run away from the installed instance and from the files of the person.
func alone(t *testing.T, data string) {
	t.Helper()
	t.Setenv("HOME", t.TempDir())
	t.Setenv("VOSS_HOME", data)
	t.Setenv("VOSS_THREADS", "")
	t.Setenv("BABAVOSS_PORT", "0")
	args := os.Args
	os.Args = []string{"voss", "serve"}
	t.Cleanup(func() { os.Args = args })
}

// serving starts `run` and returns what it prints, and a way to end it with a signal.
func serving(t *testing.T) (said *printed, end func(syscall.Signal) error) {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	// Without a listener of its own, the test would die of a signal that `run` misses.
	signals := make(chan os.Signal, 1)
	signal.Notify(signals, syscall.SIGINT, syscall.SIGTERM)
	stdout, stderr := os.Stdout, os.Stderr
	os.Stdout, os.Stderr = w, w
	said = new(printed)
	copied, done := make(chan struct{}), make(chan error, 1)
	go func() { defer close(copied); io.Copy(said, r) }()
	go func() { done <- run() }()
	ended := false
	end = func(s syscall.Signal) error {
		t.Helper()
		if ended {
			return nil
		}
		ended = true
		defer func() {
			os.Stdout, os.Stderr = stdout, stderr
			w.Close()
			<-copied
			r.Close()
			signal.Stop(signals)
		}()
		if err := syscall.Kill(os.Getpid(), s); err != nil {
			t.Fatal(err)
		}
		select {
		case err := <-done:
			return err
		case <-time.After(30 * time.Second):
			t.Fatal("timed out waiting for the end of voss serve")
			return nil
		}
	}
	t.Cleanup(func() { end(syscall.SIGTERM) })
	until(t, "voss serve", func() bool {
		select {
		case err := <-done:
			done <- err
			t.Fatal("voss serve ended by itself: ", err, said.String())
		default:
		}
		return strings.Contains(said.String(), "request access in the browser\n")
	})
	return said, end
}

// here reaches the names of Voss on this machine without asking a resolver or a proxy for them.
var here = &http.Client{
	Transport: &http.Transport{DisableKeepAlives: true, DialContext: func(ctx context.Context, _, address string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(address)
		if err != nil || host != "voss.localhost" && host != "127.0.0.1" {
			return nil, fmt.Errorf("%s is no address of this machine", address)
		}
		return new(net.Dialer).DialContext(ctx, "tcp4", "127.0.0.1:"+port)
	}},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

var announced = regexp.MustCompile(`(?m)^Voss (https?://\S+)/  ·  request access in the browser$`)

func origin(t *testing.T, said *printed) string {
	t.Helper()
	found := announced.FindStringSubmatch(said.String())
	if found == nil {
		t.Fatal("no address in ", said.String())
	}
	return found[1]
}

func healthy(t *testing.T, client *http.Client, origin string) {
	t.Helper()
	res, err := client.Get(origin + "/_/health")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if body, err := io.ReadAll(res.Body); err != nil || string(body) != "voss "+strconv.Itoa(os.Getpid()) {
		t.Fatal(string(body), err)
	}
}

func TestServe(t *testing.T) {
	// `run` makes the directory itself.
	data := filepath.Join(t.TempDir(), "voss")
	alone(t, data)
	ask := func(origin, token, body string) (int, string) {
		t.Helper()
		req, err := http.NewRequest("POST", origin+"/_/api/run", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("X-Voss", "1")
		req.Header.Set("Authorization", "Bearer "+token)
		res, err := here.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		answer, _ := io.ReadAll(res.Body)
		return res.StatusCode, string(answer)
	}

	said, end := serving(t)
	at := origin(t, said)
	port, found := strings.CutPrefix(at, "http://voss.localhost:")
	if !found {
		t.Fatal("expected the local name", at)
	}
	healthy(t, here, at)
	// The earlier address tells that Voss runs and leads links on.
	earlier := "http://127.0.0.1:" + port
	healthy(t, here, earlier)
	res, err := here.Get(earlier + "/settings?a=b")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if to := res.Header.Get("Location"); res.StatusCode != 307 || to != at+"/settings?a=b" {
		t.Fatal(res.StatusCode, to)
	}
	file := filepath.Join(data, "voss.token")
	raw, err := os.ReadFile(file)
	info, statErr := os.Stat(file)
	if err != nil || statErr != nil || info.Mode().Perm() != 0600 || !regexp.MustCompile("^[0-9a-f]{64}\n$").Match(raw) {
		t.Fatal("expected a private token", info, err, statErr)
	}
	token := strings.TrimSpace(string(raw))
	if code, _ := ask(earlier, token, `{"op":"library"}`); code != 403 {
		t.Fatal("the token counts at the earlier address", code)
	}
	if code, _ := ask(at, "another", `{"op":"library"}`); code != 401 {
		t.Fatal("a wrong token got in", code)
	}
	if code, answer := ask(at, token, `{"op":"pin","url":"/","title":"Kept"}`); code != 200 {
		t.Fatal(code, answer)
	}
	// A browser that looks for the name at the other loopback address finds the same Voss.
	if six, err := net.Listen("tcp6", "[::1]:0"); err == nil {
		six.Close()
		healthy(t, &http.Client{Transport: &http.Transport{DisableKeepAlives: true, DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return new(net.Dialer).DialContext(ctx, "tcp6", net.JoinHostPort("::1", port))
		}}}, at)
	}
	if err := end(syscall.SIGTERM); err != nil {
		t.Fatal(err)
	}
	if res, err := here.Get(at + "/_/health"); err == nil {
		res.Body.Close()
		t.Fatal("the address still answers")
	}

	// The next start keeps the token and what was saved.
	said, end = serving(t)
	if code, answer := ask(origin(t, said), token, `{"op":"library"}`); code != 200 || !strings.Contains(answer, "Kept") {
		t.Fatal(code, answer)
	}
	if err := end(os.Interrupt.(syscall.Signal)); err != nil {
		t.Fatal(err)
	}
}

func TestServeRefuses(t *testing.T) {
	taken, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer taken.Close()
	_, port, _ := net.SplitHostPort(taken.Addr().String())
	for name, c := range map[string]struct {
		file, text, port string
		refused          func(error) bool
	}{
		"a port in use": {port: port, refused: func(err error) bool { return errors.Is(err, syscall.EADDRINUSE) }},
		"a short token": {file: "voss.token", text: "short\n", port: "0", refused: func(err error) bool { return err.Error() == "invalid access token file" }},
		"no port for the tailnet": {file: "tailnet", text: "on\n", port: "0", refused: func(err error) bool {
			return err.Error() == "expected a port in the tailnet file"
		}},
	} {
		t.Run(name, func(t *testing.T) {
			data := t.TempDir()
			alone(t, data)
			t.Setenv("BABAVOSS_PORT", c.port)
			if c.file != "" {
				if err := os.WriteFile(filepath.Join(data, c.file), []byte(c.text), 0600); err != nil {
					t.Fatal(err)
				}
			}
			if err := run(); err == nil || !c.refused(err) {
				t.Fatal("expected a refusal", err)
			}
		})
	}
}

// secured writes what `run` needs for https://voss.localhost and returns a client that trusts it.
func secured(t *testing.T, data, port string) *http.Client {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	about := &x509.Certificate{SerialNumber: big.NewInt(1), DNSNames: []string{"voss.localhost"}, NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour)}
	cert, err := x509.CreateCertificate(rand.Reader, about, about, key.Public(), key)
	if err != nil {
		t.Fatal(err)
	}
	private, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(data, "https")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	for name, text := range map[string][]byte{
		"address":  []byte("voss.localhost:" + port),
		"cert.pem": pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: cert}),
		"key.pem":  pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: private}),
	} {
		if err := os.WriteFile(filepath.Join(dir, name), text, 0600); err != nil {
			t.Fatal(err)
		}
	}
	trusted, err := x509.ParseCertificate(cert)
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AddCert(trusted)
	way := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots}, DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
		return new(net.Dialer).DialContext(ctx, "tcp4", "127.0.0.1:"+port)
	}}
	t.Cleanup(way.CloseIdleConnections)
	return &http.Client{Transport: way}
}

func TestServeHTTPS(t *testing.T) {
	data := t.TempDir()
	alone(t, data)
	held, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer held.Close()
	_, port, _ := net.SplitHostPort(held.Addr().String())
	client := secured(t, data, port)

	// While another program has the port, Voss says so and the loopback address works.
	said, end := serving(t)
	at := origin(t, said)
	if !strings.Contains(said.String(), "Voss HTTPS unavailable: ") || !strings.HasPrefix(at, "http://voss.localhost:") {
		t.Fatal(said.String())
	}
	healthy(t, here, at)
	if err := end(syscall.SIGTERM); err != nil {
		t.Fatal(err)
	}

	held.Close()
	said, end = serving(t)
	if at := origin(t, said); at != "https://voss.localhost:"+port {
		t.Fatal(said.String())
	}
	healthy(t, client, "https://voss.localhost:"+port)
	if err := end(syscall.SIGTERM); err != nil {
		t.Fatal(err)
	}
}

func TestServeTailnet(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("the tailnet address needs Linux")
	}
	data, home := t.TempDir(), t.TempDir()
	alone(t, data)
	t.Setenv("HERE", home)
	t.Setenv("PATH", home+":"+os.Getenv("PATH"))
	script := `#!/bin/sh
if [ "$1" = status ]; then
	echo '{"BackendState":"Running","CertDomains":["desk.example.ts.net"],"Self":{"UserID":7},"User":{"7":{"LoginName":"owner@example.invalid"}}}'
	exit
fi
echo "$$ $*" > "$HERE/serve"
echo "https://desk.example.ts.net:8443/"
exec sleep 60
`
	if err := os.WriteFile(filepath.Join(home, "tailscale"), []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	if err := local.WriteTailnet(data, "8443"); err != nil {
		t.Fatal(err)
	}
	said, end := serving(t)
	until(t, "the address for the other devices", func() bool {
		return strings.Contains(said.String(), "Voss https://desk.example.ts.net:8443/  ·  on your other devices\n")
	})
	raw, err := os.ReadFile(filepath.Join(home, "serve"))
	var pid, port int
	if _, scan := fmt.Sscanf(string(raw), "%d serve --https=8443 http://127.0.0.1:%d\n", &pid, &port); err != nil || scan != nil {
		t.Fatal(string(raw), err, scan)
	}
	// The address for the devices has a way in of its own, beside the one for this machine.
	if at := origin(t, said); at == fmt.Sprintf("http://voss.localhost:%d", port) {
		t.Fatal("devices were led to the local address", at)
	}
	healthy(t, here, origin(t, said))
	if err := end(syscall.SIGTERM); err != nil {
		t.Fatal(err)
	}
	// Tailscale keeps an address for as long as its program runs, so none may stay behind.
	if err := syscall.Kill(pid, 0); !errors.Is(err, syscall.ESRCH) {
		t.Fatal("the address outlived Voss", err)
	}
}
