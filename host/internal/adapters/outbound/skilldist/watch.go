// Tells of dists that change, come, or go.
package skilldist

import (
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

const (
	// quietTime waits for the end of a build, which writes several files.
	quietTime = 150 * time.Millisecond
	// longestWait bounds that wait when files never stop changing.
	longestWait = 2 * time.Second
)

// watcher takes an event of the file system only as a sign to look. What changed is found by comparing the files with the
// last look.
type watcher struct {
	registry *Registry
	onChange func(skill string)
	events   *fsnotify.Watcher
	closed   chan struct{}
	once     sync.Once

	mu   sync.Mutex
	seen map[shelf]map[string]string // a print of the files of each dist, by shelf and skill
}

// Watch follows $BABAVOSS_DIST and the person's own skills, and from then on also the skills of every workdir that Discover
// or Find is asked about. onChange is called for one skill at a time.
func (r *Registry) Watch(onChange func(skill string)) (io.Closer, error) {
	// Without the directory, nothing would tell of the first skill that is built into it.
	if r.distDir != "" {
		if err := os.MkdirAll(r.distDir, 0o755); err != nil {
			return nil, err
		}
	}
	events, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	w := &watcher{
		registry: r, onChange: onChange, events: events, closed: make(chan struct{}),
		seen: make(map[shelf]map[string]string),
	}
	r.mu.Lock()
	r.watchers[w] = struct{}{}
	r.mu.Unlock()
	w.look()
	go w.run()
	return w, nil
}

// follow makes the watchers look at the skills of a workdir too. It returns once they do, so that no change after it is
// missed.
func (r *Registry) follow(workdir string) {
	r.mu.Lock()
	if workdir == "" || slices.Contains(r.workdirs, workdir) {
		r.mu.Unlock()
		return
	}
	r.pruneWorkdirs()
	if !isDir(workdir) {
		r.mu.Unlock()
		return
	}
	r.workdirs = append(r.workdirs, workdir)
	watchers := make([]*watcher, 0, len(r.watchers))
	for w := range r.watchers {
		watchers = append(watchers, w)
	}
	r.mu.Unlock()
	for _, w := range watchers {
		w.begin(r.shelves(workdir))
	}
}

// pruneWorkdirs forgets the workdirs that are gone. The caller holds mu.
func (r *Registry) pruneWorkdirs() {
	r.workdirs = slices.DeleteFunc(r.workdirs, func(dir string) bool { return !isDir(dir) })
}

func (r *Registry) followed() []shelf {
	r.mu.Lock()
	r.pruneWorkdirs()
	workdirs := slices.Clone(r.workdirs)
	r.mu.Unlock()
	shelves := r.shelves("")
	for _, workdir := range workdirs {
		for _, shelf := range r.shelves(workdir) {
			if !slices.Contains(shelves, shelf) {
				shelves = append(shelves, shelf)
			}
		}
	}
	return shelves
}

// Close ends the watcher. It does not wait for an onChange that is under way.
func (w *watcher) Close() error {
	var err error
	w.once.Do(func() {
		w.registry.mu.Lock()
		delete(w.registry.watchers, w)
		w.registry.mu.Unlock()
		close(w.closed)
		err = w.events.Close()
	})
	return err
}

func (w *watcher) run() {
	timer := time.NewTimer(0)
	<-timer.C
	var since time.Time // of the first event that was not looked into yet
	for {
		select {
		case <-w.closed:
			timer.Stop()
			return
		case event, open := <-w.events.Events:
			if !open {
				return
			}
			if event.Op == fsnotify.Chmod {
				continue
			}
			if since.IsZero() {
				since = time.Now()
			}
			timer.Reset(min(quietTime, max(0, longestWait-time.Since(since))))
		case _, open := <-w.events.Errors: // also when events were lost
			if !open {
				return
			}
			timer.Reset(quietTime)
		case <-timer.C:
			since = time.Time{}
			for _, skill := range w.look() {
				select {
				case <-w.closed:
					return
				default:
					w.onChange(skill)
				}
			}
		}
	}
}

// begin looks at the shelves that are new to the watcher. The next look must still find what changed on the others.
func (w *watcher) begin(shelves []shelf) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.lookAt(slices.DeleteFunc(shelves, func(s shelf) bool { return w.seen[s] != nil }))
}

func (w *watcher) look() []string {
	w.mu.Lock()
	defer w.mu.Unlock()
	shelves := w.registry.followed() // under mu, so that begin adds no shelf in between
	changed := w.lookAt(shelves)
	for shelf, prints := range w.seen {
		if !slices.Contains(shelves, shelf) { // its workdir is gone, and its skills with it
			changed = slices.AppendSeq(changed, maps.Keys(prints))
			delete(w.seen, shelf)
		}
	}
	slices.Sort(changed)
	return slices.Compact(changed)
}

// lookAt compares shelves with the last look at them, and returns the skills that are not the same. The first look at a
// shelf finds nothing changed. The caller holds mu.
func (w *watcher) lookAt(shelves []shelf) (changed []string) {
	present := make(map[string]bool)
	for _, shelf := range shelves {
		prints := make(map[string]string)
		w.hear(shelf.dir, present)
		for _, skill := range shelf.skills() {
			w.hear(filepath.Join(shelf.dir, skill), present)
			if print := w.printOf(shelf, skill, present); print != "" {
				prints[skill] = print
			}
		}
		if before, known := w.seen[shelf]; known {
			for skill := range before {
				if _, still := prints[skill]; !still {
					changed = append(changed, skill)
				}
			}
			for skill, print := range prints {
				if before[skill] != print {
					changed = append(changed, skill)
				}
			}
		}
		w.seen[shelf] = prints
	}
	return changed
}

// hear asks for the events of a directory. It asks again each time: a directory that was replaced under the same name is
// another one, and to ask twice for the same does nothing.
func (w *watcher) hear(dir string, present map[string]bool) {
	if !present[dir] {
		present[dir] = true
		_ = w.events.Add(dir) // it may not be there
	}
}

// printOf describes the files of a dist, or gives "" when there is no program.js. It hears of every directory in it.
func (w *watcher) printOf(shelf shelf, skill string, present map[string]bool) string {
	dist := shelf.distOf(skill)
	if isDir(dist) {
		w.hear(dist, present)
	}
	program := filepath.Join(dist, programFile)
	if !isFile(program) {
		return ""
	}
	var print strings.Builder
	add := func(path string) {
		if info, err := os.Stat(path); err == nil {
			fmt.Fprintf(&print, "%s %d %d\n", path, info.Size(), info.ModTime().UnixNano())
		}
	}
	add(program)
	if avatar := shelf.avatarOf(skill); avatar != "" {
		add(avatar)
	}
	screen, err := filepath.EvalSymlinks(filepath.Join(dist, screenDir))
	if err != nil {
		return print.String()
	}
	_ = filepath.WalkDir(screen, func(path string, entry fs.DirEntry, err error) error {
		switch {
		case err != nil:
		case entry.IsDir():
			w.hear(path, present)
		default:
			add(path)
		}
		return nil
	})
	return print.String()
}
