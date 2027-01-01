// Kills a stand-in for Voss and sees that its `tailscale serve` ends with it, and not before.
package local

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"testing"
	"time"
)

// Repeats each line of `ask` into `alive`, which has its end when this program has. It ends by itself with `ask`.
const echoingTailscale = `#!/bin/sh
exec 3> "$HERE/alive" 4< "$HERE/ask"
echo "https://desk.example.ts.net/"
while read line <&4; do echo "$line" >&3; done
`

func TestAddressEndsWithVoss(t *testing.T) {
	if os.Getenv("VOSS_STAND_IN") != "" {
		standInForVoss(t)
		return
	}
	here := t.TempDir()
	if err := os.WriteFile(filepath.Join(here, "tailscale"), []byte(echoingTailscale), 0700); err != nil {
		t.Fatal(err)
	}
	pipe := func(name string, flag int) *os.File {
		t.Helper()
		path := filepath.Join(here, name)
		if err := syscall.Mkfifo(path, 0600); err != nil {
			t.Fatal(err)
		}
		f, err := os.OpenFile(path, flag|syscall.O_NONBLOCK, 0)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { f.Close() })
		if err := f.SetDeadline(time.Now().Add(30 * time.Second)); err != nil {
			t.Fatal(err)
		}
		return f
	}
	alive, ask := pipe("alive", os.O_RDONLY), pipe("ask", os.O_RDWR)

	voss := exec.Command(os.Args[0], "-test.run=^TestAddressEndsWithVoss$")
	voss.Env = append(os.Environ(), "VOSS_STAND_IN=1", "HERE="+here, "PATH="+here+":"+os.Getenv("PATH"))
	// The stand-in leaves when this pipe ends, so it cannot outlive the test.
	if _, err := voss.StdinPipe(); err != nil {
		t.Fatal(err)
	}
	said, err := voss.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	var failed bytes.Buffer
	voss.Stderr = &failed
	if err := voss.Start(); err != nil {
		t.Fatal(err)
	}
	defer voss.Wait()
	defer voss.Process.Kill()
	said.(*os.File).SetReadDeadline(time.Now().Add(30 * time.Second))
	if line, err := bufio.NewReader(said).ReadString('\n'); line != "up\n" {
		t.Fatal("the stand-in did not open the address: ", line, err, failed.String())
	}

	// The thread that asked for the address has ended by now. Only the end of Voss may end the address.
	if _, err := ask.WriteString("still there\n"); err != nil {
		t.Fatal(err)
	}
	answers := bufio.NewReader(alive)
	if line, err := answers.ReadString('\n'); line != "still there\n" {
		t.Fatal("the address ended before Voss: ", line, err)
	}
	if err := voss.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	if line, err := answers.ReadString('\n'); line != "" || err != io.EOF {
		t.Fatal("the address outlived Voss: ", line, err)
	}
}

// standInForVoss opens an address from a thread that ends, and then waits to be killed.
func standInForVoss(t *testing.T) {
	net := &Tailnet{open: map[string]*opened{}}
	onEndingThread(t, func() {
		if err := net.Open("443", "http://127.0.0.1:1"); err != nil {
			t.Error(err)
		}
	})
	if t.Failed() {
		return
	}
	fmt.Println("up")
	io.Copy(io.Discard, os.Stdin)
	net.Shut(func(string) bool { return true })
}

// onEndingThread returns when the thread that ran `work` is gone. The first thread of a process stays, so it is held
// back while another one does the work.
func onEndingThread(t *testing.T, work func()) {
	thread := make(chan string)
	go func() {
		defer close(thread)
		runtime.LockOSThread()
		if syscall.Gettid() == syscall.Getpid() {
			defer runtime.UnlockOSThread()
			onEndingThread(t, work)
			return
		}
		work()
		// A goroutine that ends without letting its thread go takes the thread with it.
		thread <- fmt.Sprintf("/proc/self/task/%d", syscall.Gettid())
	}()
	task, started := <-thread
	for end := time.Now().Add(30 * time.Second); started; time.Sleep(time.Millisecond) {
		if _, err := os.Stat(task); err != nil {
			return
		}
		if time.Now().After(end) {
			t.Error("the thread did not end: ", strings.TrimPrefix(task, "/proc/self/task/"))
			return
		}
	}
}
