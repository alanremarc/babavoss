// host.fs.watch: tells a program when a file or the entries of a directory change.
package hostio

import (
	"context"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/fsnotify/fsnotify"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

type watch struct {
	id     string
	events *fsnotify.Watcher
	closed chan struct{}

	path string // as the program wrote it
	dir  string // the directory that is listened to
	file string // the one name in dir that counts, or "" for all of them
	emit func(domain.FsWatchEvent)
}

// watchFile starts a watch that lasts until CloseWatches. A file is watched through its directory, so that it may be
// replaced, or not be there yet.
func (e *Executor) watchFile(ctx context.Context, params domain.FsWatchParams, hctx ports.HostCallContext) (domain.FsWatchResult, error) {
	none := domain.FsWatchResult{}
	at, err := locate(domain.CallFsWatch, params.Path, false, hctx)
	if err != nil {
		return none, err
	}
	w := &watch{path: params.Path, dir: at.abs(), closed: make(chan struct{}), emit: hctx.EmitWatch}
	if info, err := os.Stat(w.dir); err != nil || !info.IsDir() {
		w.dir, w.file = filepath.Split(w.dir)
		w.dir = filepath.Clean(w.dir)
	}
	if w.events, err = fsnotify.NewWatcher(); err != nil {
		return none, err
	}
	if err := w.events.Add(w.dir); err != nil {
		_ = w.events.Close()
		return none, fileError(path.Dir(params.Path), err)
	}

	e.mu.Lock()
	defer e.mu.Unlock()
	if ctx.Err() != nil { // the VM ended meanwhile, and its watches may be closed already
		_ = w.events.Close()
		return none, ctx.Err()
	}
	e.watchSeq++
	w.id = fmt.Sprintf("w-%d", e.watchSeq)
	e.watches[hctx.SessionID] = append(e.watches[hctx.SessionID], w)
	go w.run()
	return domain.FsWatchResult{WatchID: w.id}, nil
}

// CloseWatches ends every watch of a session. It does not wait for an event that is being told.
func (e *Executor) CloseWatches(sessionID string) error {
	e.mu.Lock()
	ended := e.watches[sessionID]
	delete(e.watches, sessionID)
	e.mu.Unlock()
	var failed error
	for _, w := range ended {
		close(w.closed)
		if err := w.events.Close(); err != nil {
			failed = err
		}
	}
	return failed
}

func (w *watch) run() {
	for {
		select {
		case event, open := <-w.events.Events:
			if !open {
				return
			}
			w.tell(event)
		case _, open := <-w.events.Errors:
			if !open {
				return
			}
		}
	}
}

func (w *watch) tell(event fsnotify.Event) {
	name := filepath.Base(event.Name)
	itself := filepath.Clean(event.Name) == w.dir
	if event.Op == fsnotify.Chmod || strings.HasPrefix(name, tempPrefix) || (w.file != "" && (itself || name != w.file)) {
		return
	}
	told := domain.FsWatchEvent{WatchID: w.id, Path: w.path, EventType: "change"}
	if w.file == "" && !itself {
		told.Path = path.Join(w.path, name)
	}
	if event.Has(fsnotify.Create) || event.Has(fsnotify.Remove) || event.Has(fsnotify.Rename) {
		told.EventType = "rename"
	}
	select {
	case <-w.closed:
	default:
		if w.emit != nil {
			w.emit(told)
		}
	}
}
