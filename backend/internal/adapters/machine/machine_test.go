// Tests for what is asked of processes.
package machine

import (
	"os"
	"os/exec"
	"runtime"
	"testing"
)

func TestProcessAlive(t *testing.T) {
	var here Machine
	if !here.ProcessAlive(os.Getpid()) {
		t.Fatal("this process runs")
	}
	if here.ProcessAlive(0) || here.ProcessAlive(1<<30) {
		t.Fatal("no such process runs")
	}

	child := exec.Command("true")
	if err := child.Start(); err != nil {
		t.Fatal(err)
	}
	_, _ = child.Process.Wait()
	if here.ProcessAlive(child.Process.Pid) {
		t.Fatal("a process that ended does not run")
	}
}

func TestOpenBrowserNeedsADisplay(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("only Linux says whether there is a display")
	}
	t.Setenv("DISPLAY", "")
	t.Setenv("WAYLAND_DISPLAY", "")
	if err := (Machine{}).OpenBrowser("http://localhost:0/"); err == nil {
		t.Fatal("a browser opened without a display")
	}
}

func TestUsage(t *testing.T) {
	var here Machine
	if here.Memory() <= 0 || here.CPUTime() < 0 {
		t.Fatalf("memory = %d, cpu = %s", here.Memory(), here.CPUTime())
	}
}
