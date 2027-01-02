// What an agent keeps for one thread: JSON that babas read by name, removed once its harness has deleted the thread.
package local

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

const threadFolder = ".local/threads"

var (
	threadName = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,80}$`)
	stateName  = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,64}$`)
)

// A dynamic baba takes its composition from any thread. A window belongs to one thread and reads that one by default.
type composition struct {
	Dynamic bool
	Thread  string
}

func compositionOf(dir string) (c composition) {
	if !regular(dir, "baba.json") {
		return
	}
	data, err := limitedFile(filepath.Join(dir, "baba.json"), 4096)
	if err != nil || json.Unmarshal(data, &c) != nil || (c.Thread != "" && !threadName.MatchString(c.Thread)) {
		return composition{}
	}
	return
}

func withComposition(app installation) installation {
	if app.Project == "" {
		return app
	}
	c := compositionOf(app.dir)
	if !c.Dynamic && c.Thread == "" {
		return app
	}
	app.Dynamic, app.Watches, app.thread = c.Dynamic, true, c.Thread
	app.binding.Watch = append(app.binding.Watch, path.Join(threadFolder, c.Thread))
	return app
}

// State reads one document by "<thread>/<name>". Without a thread it is the one that the baba belongs to.
func (a *Apps) State(ctx context.Context, id, address string) (json.RawMessage, error) {
	base, tree, linked := strings.Cut(id, "@")
	app, ok := a.lookup(base)
	thread, name, _ := strings.Cut(address, "/")
	if thread == "" {
		thread = app.thread
	}
	if !ok || (!app.Dynamic && app.thread == "") || !threadName.MatchString(thread) || !stateName.MatchString(name) || (linked && !app.Checkout) {
		return nil, errors.New("invalid thread state address")
	}
	folder, err := a.checkoutOf(ctx, app, tree)
	if err != nil {
		return nil, err
	}
	b, err := readState(folder, path.Join(threadFolder, thread), name+".json")
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil || !json.Valid(b) {
		return nil, errors.New("cannot read thread state as JSON up to 1 MiB")
	}
	return b, nil
}

// Sweep removes the folders and the local babas of threads that the harness has deleted. An unknown thread stays.
func (a *Apps) Sweep(ctx context.Context) error {
	a.registryMu.RLock()
	folders := map[string]bool{}
	for _, root := range a.roots {
		folders[root] = root != ""
	}
	a.registryMu.RUnlock()
	var failed []error
	for folder, ok := range folders {
		if ok {
			failed = append(failed, a.sweep(ctx, folder))
		}
	}
	return errors.Join(failed...)
}

func (a *Apps) sweep(ctx context.Context, folder string) error {
	owned := map[string][]string{}
	entries, _ := os.ReadDir(filepath.Join(folder, threadFolder))
	for _, e := range entries {
		if e.IsDir() && threadName.MatchString(e.Name()) {
			owned[e.Name()] = append(owned[e.Name()], path.Join(threadFolder, e.Name()))
		}
	}
	if babas := localBabaDir(folder); babas != "" {
		entries, _ = os.ReadDir(babas)
		for _, e := range entries {
			if c := compositionOf(filepath.Join(babas, e.Name())); e.IsDir() && c.Thread != "" {
				owned[c.Thread] = append(owned[c.Thread], ".local/babas/"+e.Name())
			}
		}
	}
	if len(owned) == 0 {
		return nil
	}
	root, err := os.OpenRoot(folder)
	if err != nil {
		return err
	}
	defer root.Close()
	deleted, err := a.Threads.deleted(ctx)
	if err != nil {
		return err
	}
	var failed []error
	for thread, paths := range owned {
		if slices.Contains(deleted, thread) {
			for _, path := range paths {
				failed = append(failed, root.RemoveAll(path))
			}
		}
	}
	return errors.Join(failed...)
}

func readState(folder, dir, file string) ([]byte, error) {
	root, err := os.OpenRoot(folder)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	at := ""
	for part := range strings.SplitSeq(dir, "/") {
		at = path.Join(at, part)
		info, err := root.Lstat(at)
		if err != nil {
			return nil, err
		}
		if !info.IsDir() {
			return nil, fs.ErrInvalid
		}
	}
	// Keep even a replacement during the read inside the folder of the thread.
	own, err := root.OpenRoot(dir)
	if err != nil {
		return nil, err
	}
	defer own.Close()
	info, err := own.Lstat(file)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fs.ErrInvalid
	}
	f, err := own.Open(file)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return bounded(f, 1<<20)
}
