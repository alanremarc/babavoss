// Babas read named state of one thread, and that state ends with the thread.
package local

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestThreadState(t *testing.T) {
	root := filepath.Join(t.TempDir(), "atlas")
	for dir, about := range map[string]string{
		"skills/work/babas/face": `{"dynamic":true}`, ".local/babas/local": `{"dynamic":true}`,
		".local/babas/window": `{"thread":"work"}`, ".local/babas/lost": `{"thread":"../work"}`, "skills/work/babas/static": "",
	} {
		writeFixture(t, filepath.Join(root, dir, "index.html"), "ok")
		if about != "" {
			writeFixture(t, filepath.Join(root, dir, "baba.json"), about)
		}
	}
	apps, err := Discover(root, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	dir := filepath.Join(root, threadFolder, "work")
	for _, name := range []string{"face", "local", "window"} {
		id := apps.Resolve("/atlas/" + name)
		app, ok := apps.lookup(id)
		if !ok || app.Dynamic == (name == "window") || !app.Watches {
			t.Fatal(name, app)
		}
		stamp, err := apps.Changes(ctx, id, "")
		if err != nil {
			t.Fatal(err)
		}
		if data, err := apps.State(ctx, id, "work/"+name); err != nil || data != nil {
			t.Fatalf("missing: %s %v", data, err)
		}
		want := `{"name":"` + name + `"}`
		writeFixture(t, filepath.Join(dir, name+".json"), want)
		if data, err := apps.State(ctx, id, "work/"+name); err != nil || string(data) != want {
			t.Fatalf("%s %v", data, err)
		}
		if now, err := apps.Changes(ctx, id, ""); err != nil || now == stamp {
			t.Fatalf("unchanged: %s %v", now, err)
		}
		// Only a window has a thread of its own.
		if data, err := apps.State(ctx, id, "/"+name); (err == nil) != (name == "window") || (err == nil && string(data) != want) {
			t.Errorf("%s: %s %v", name, data, err)
		}
	}
	writeFixture(t, filepath.Join(dir, "bad.json"), "invalid")
	writeFixture(t, filepath.Join(dir, "large.json"), strings.Repeat(" ", 1<<20)+"0")
	if err := os.Symlink(filepath.Join(dir, "face.json"), filepath.Join(dir, "link.json")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(dir, filepath.Join(root, threadFolder, "alias")); err != nil {
		t.Fatal(err)
	}
	face := apps.Resolve("/atlas/face")
	for _, address := range []string{"", "work", "work/", "../work/face", "work/../face", "work/a/b", "work/bad", "work/large", "work/link", "alias/face"} {
		if _, err := apps.State(ctx, face, address); err == nil {
			t.Errorf("accepted %q", address)
		}
	}
	for _, id := range []string{"", apps.Resolve("/atlas/static"), apps.Resolve("/atlas/lost"), face + "@other"} {
		if _, err := apps.State(ctx, id, "work/face"); err == nil {
			t.Errorf("unexpected access from %q", id)
		}
	}
}

func TestSweep(t *testing.T) {
	root := filepath.Join(t.TempDir(), "atlas")
	outside := filepath.Join(t.TempDir(), "outside")
	writeFixture(t, filepath.Join(outside, "file"), "")
	for path, text := range map[string]string{
		threadFolder + "/gone/face.json": "{}", threadFolder + "/t/face.json": "{}", threadFolder + "/unknown/face.json": "{}",
		".local/babas/old/main.tsx": "", ".local/babas/old/baba.json": `{"thread":"gone"}`,
		".local/babas/open/main.tsx": "", ".local/babas/open/baba.json": `{"thread":"t"}`, ".local/babas/free/main.tsx": "",
	} {
		writeFixture(t, filepath.Join(root, path), text)
	}
	if err := os.Symlink(outside, filepath.Join(root, threadFolder, "gone", "link")); err != nil {
		t.Fatal(err)
	}
	apps, err := Discover(root, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	there := func(paths ...string) {
		t.Helper()
		for _, path := range paths {
			if _, err := os.Stat(filepath.Join(root, path)); err != nil {
				t.Error(err)
			}
		}
	}
	// Without the database of the harness nothing is known to be deleted.
	if apps.Sweep(t.Context()) == nil {
		t.Error("swept without a history")
	}
	there(threadFolder+"/gone", ".local/babas/old")
	apps.Threads, _ = threadFixture(t)
	if err := apps.Sweep(t.Context()); err != nil {
		t.Fatal(err)
	}
	there(threadFolder+"/t/face.json", threadFolder+"/unknown/face.json", ".local/babas/open", ".local/babas/free")
	for _, path := range []string{threadFolder + "/gone", ".local/babas/old"} {
		if _, err := os.Lstat(filepath.Join(root, path)); !os.IsNotExist(err) {
			t.Error("kept", path, err)
		}
	}
	if _, err := os.Stat(filepath.Join(outside, "file")); err != nil {
		t.Error("left the project", err)
	}
}
