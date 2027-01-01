// Opens the local port at both loopback addresses, with and without IPv6 and beside another program.
package main

import (
	"errors"
	"net"
	"os"
	"strings"
	"syscall"
	"testing"
)

func TestListen(t *testing.T) {
	// The second address answers by what a machine can say about it. The first is a real port.
	with := func(second ...error) (opened []net.Listener, asked []string, port string, err error) {
		opened, port, err = listen("0", func(network, address string) (net.Listener, error) {
			if network == "tcp4" {
				return net.Listen(network, address)
			}
			asked = append(asked, network+" "+address)
			if e := second[min(len(asked), len(second))-1]; e != nil {
				return nil, &net.OpError{Op: "listen", Err: os.NewSyscallError("bind", e)}
			}
			return net.Listen("tcp4", "127.0.0.1:0")
		})
		for _, ln := range opened {
			if !ln.Addr().(*net.TCPAddr).IP.IsLoopback() {
				t.Error("not a loopback address", ln.Addr())
			}
			ln.Close()
		}
		return opened, asked, port, err
	}
	opened, asked, port, err := with(nil)
	if err != nil || len(opened) != 2 || len(asked) != 1 || asked[0] != "tcp6 [::1]:"+port {
		t.Error(opened, asked, port, err)
	}
	for _, missing := range []error{syscall.EADDRNOTAVAIL, syscall.EAFNOSUPPORT} {
		if opened, _, _, err := with(missing); err != nil || len(opened) != 1 {
			t.Error("a machine without IPv6 gets no Voss", missing, err)
		}
	}
	// A port that nobody chose gives way to another one.
	if opened, asked, _, err := with(syscall.EADDRINUSE, nil); err != nil || len(opened) != 2 || len(asked) != 2 {
		t.Error(opened, asked, err)
	}
	if opened, _, _, err := with(syscall.EADDRINUSE); !errors.Is(err, syscall.EADDRINUSE) || len(opened) != 0 {
		t.Error(opened, err)
	}
	if opened, asked, _, err := with(syscall.EACCES); !errors.Is(err, syscall.EACCES) || len(opened) != 0 || len(asked) != 1 {
		t.Error("an unknown failure passed for a machine without IPv6", opened, asked, err)
	}
}

func TestAnotherProgramAtTheSecondAddress(t *testing.T) {
	taken, err := net.Listen("tcp6", "[::1]:0")
	if err != nil {
		t.Skip("no IPv6 here:", err)
	}
	defer taken.Close()
	_, port, _ := net.SplitHostPort(taken.Addr().String())
	alone(t, t.TempDir())
	t.Setenv("BABAVOSS_PORT", port)
	if err := run(); !errors.Is(err, syscall.EADDRINUSE) || !strings.Contains(err.Error(), "needs port "+port+" at [::1]") {
		t.Fatal(err)
	}
	// Nothing stays open at the first address.
	four, err := net.Listen("tcp4", "127.0.0.1:"+port)
	if err != nil {
		t.Fatal(err)
	}
	four.Close()
}
