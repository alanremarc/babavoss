// Connects to the port for Tailscale as another program of this machine, and as Tailscale.
package local

import (
	"io"
	"net"
	"net/http"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestOnlyTailscaleIsHeard(t *testing.T) {
	self := uint32(os.Getuid())
	for name, one := range map[string]struct {
		tailscale uint32
		heard     bool
	}{"another program": {self + 1, false}, "Tailscale": {self, true}} {
		t.Run(name, func(t *testing.T) {
			ln, err := (&Tailnet{User: one.tailscale}).Listen()
			if err != nil {
				t.Fatal(err)
			}
			var heard atomic.Int32
			srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				heard.Add(1)
				io.WriteString(w, r.Host+" "+r.Header.Get("Tailscale-User-Login"))
			})}
			defer srv.Close()
			go srv.Serve(ln)
			client := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}, Timeout: 10 * time.Second}
			// A refused connection does not end the listener, so each of several gets its own decision.
			for range 3 {
				req, _ := http.NewRequest("GET", "http://"+ln.Addr().String()+"/", nil)
				req.Host = "desk.example.ts.net"
				req.Header.Set("Tailscale-User-Login", "owner@example.invalid")
				res, err := client.Do(req)
				if !one.heard {
					if err == nil {
						t.Fatal("a claimed login got an answer", res.Status)
					}
					continue
				}
				if err != nil {
					t.Fatal(err)
				}
				said, _ := io.ReadAll(res.Body)
				res.Body.Close()
				if string(said) != "desk.example.ts.net owner@example.invalid" {
					t.Fatalf("%q", said)
				}
			}
			if got := heard.Load(); one.heard != (got == 3) || !one.heard && got != 0 {
				t.Fatal("requests that were read:", got)
			}
		})
	}
}

// What real use asks for is root, which this test is not.
func TestRootIsTheDefault(t *testing.T) {
	if os.Getuid() == 0 {
		t.Skip("runs as root")
	}
	data := t.TempDir()
	if err := WriteTailnet(data, "443"); err != nil {
		t.Fatal(err)
	}
	devices, err := ReadTailnet(data)
	if err != nil || devices.User != 0 {
		t.Fatal(devices, err)
	}
	server, _ := connected(t)
	if !heldBy(server, uint32(os.Getuid())) || heldBy(server, devices.User) {
		t.Fatal("expected this account alone to hold the other end")
	}
}

// A program that leaves at once must not pass for anyone, though what it sent can still be read.
func TestEndedConnection(t *testing.T) {
	for name, end := range map[string]func(*net.TCPConn) error{
		"closed":      (*net.TCPConn).Close,
		"half closed": (*net.TCPConn).CloseWrite,
		"reset": func(c *net.TCPConn) error {
			c.SetLinger(0)
			return c.Close()
		},
	} {
		t.Run(name, func(t *testing.T) {
			server, client := connected(t)
			if _, err := io.Copy(client, strings.NewReader("POST /_/command HTTP/1.1\r\n")); err != nil {
				t.Fatal(err)
			}
			if err := end(client); err != nil {
				t.Fatal(err)
			}
			for _, user := range []uint32{0, uint32(os.Getuid())} {
				if heldBy(server, user) {
					t.Fatalf("an ended connection passed for account %d", user)
				}
			}
		})
	}
}

func connected(t *testing.T) (server net.Conn, client *net.TCPConn) {
	t.Helper()
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	c, err := net.Dial("tcp4", ln.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.Close() })
	if server, err = ln.Accept(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { server.Close() })
	return server, c.(*net.TCPConn)
}
