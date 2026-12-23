// host.fs.read, host.fs.write, and host.fs.watch.
package hostcalls

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/fsnotify/fsnotify"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

type activeWatch struct {
	watchID string
	watcher *fsnotify.Watcher
	done    chan struct{}
}

// CloseWatches closes all watches of babaID and waits for their goroutines to exit.
func (r *Runner) CloseWatches(_ context.Context, babaID string) error {
	r.mu.Lock()
	watches := r.watches[babaID]
	delete(r.watches, babaID)
	r.mu.Unlock()

	return closeAll(watches)
}

func closeAll(watches []*activeWatch) error {
	var errs []error
	for _, watch := range watches {
		errs = append(errs, watch.watcher.Close())
		<-watch.done
	}
	return errors.Join(errs...)
}

// Close closes all watches of all babas.
func (r *Runner) Close() error {
	r.mu.Lock()
	all := make([]*activeWatch, 0)
	for babaID, watches := range r.watches {
		all = append(all, watches...)
		delete(r.watches, babaID)
	}
	r.mu.Unlock()

	return closeAll(all)
}

func readFile(params contracts.FsReadParams, canonicalPath string) (contracts.FsReadResult, error) {
	if params.ListDir {
		dirEntries, err := os.ReadDir(canonicalPath)
		if err != nil {
			return contracts.FsReadResult{}, err
		}
		names := make([]string, 0, len(dirEntries))
		for _, entry := range dirEntries {
			names = append(names, entry.Name())
		}
		sort.Strings(names)
		return contracts.FsReadResult{
			Path:    params.Path,
			Entries: &names,
		}, nil
	}

	data, err := os.ReadFile(canonicalPath)
	if err != nil {
		return contracts.FsReadResult{}, err
	}

	if params.Encoding == "base64" {
		encoded := base64.StdEncoding.EncodeToString(data)
		return contracts.FsReadResult{
			Path:    params.Path,
			Content: &encoded,
		}, nil
	}

	content := string(data)
	return contracts.FsReadResult{
		Path:    params.Path,
		Content: &content,
	}, nil
}

func changeFile(params fsWriteWireParams, canonicalPath string) (contracts.FsWriteResult, error) {
	if params.Remove {
		if err := os.Remove(canonicalPath); err != nil {
			return contracts.FsWriteResult{}, err
		}
		return contracts.FsWriteResult{
			Path:    params.Path,
			Removed: true,
		}, nil
	}

	raw := ""
	if params.Content != nil {
		raw = *params.Content
	}

	var data []byte
	if params.Encoding == "base64" {
		decoded, err := base64.StdEncoding.DecodeString(raw)
		if err != nil {
			return contracts.FsWriteResult{}, fmt.Errorf("invalid base64 content: %w", err)
		}
		data = decoded
	} else {
		data = []byte(raw)
	}

	if err := writeFile(canonicalPath, data); err != nil {
		return contracts.FsWriteResult{}, err
	}

	written := len(data)
	return contracts.FsWriteResult{
		Path:         params.Path,
		BytesWritten: &written,
	}, nil
}

func (r *Runner) watchFile(
	params contracts.FsWatchParams,
	canonicalPath string,
	callCtx contracts.CallContext,
) (contracts.FsWatchResult, error) {
	watcher, err := fsnotify.NewWatcher()
	if err != nil {
		return contracts.FsWatchResult{}, err
	}

	if err := watcher.Add(canonicalPath); err != nil {
		_ = watcher.Close()
		return contracts.FsWatchResult{}, err
	}

	watchID := fmt.Sprintf("w-%d", r.watchSeq.Add(1))
	watch := &activeWatch{
		watchID: watchID,
		watcher: watcher,
		done:    make(chan struct{}),
	}

	r.mu.Lock()
	r.watches[callCtx.BabaID] = append(r.watches[callCtx.BabaID], watch)
	r.mu.Unlock()

	emit := callCtx.EmitWatchEvent
	baseParamPath := params.Path

	go func() {
		defer close(watch.done)
		for {
			select {
			case ev, ok := <-watcher.Events:
				if !ok {
					return
				}
				if emit == nil {
					continue
				}
				eventType := "change"
				if ev.Has(fsnotify.Rename) || ev.Has(fsnotify.Create) || ev.Has(fsnotify.Remove) {
					eventType = "rename"
				}
				emittedPath := baseParamPath
				if rel, relErr := filepath.Rel(canonicalPath, ev.Name); relErr == nil && rel != "" && rel != "." && !strings.HasPrefix(rel, "..") {
					emittedPath = filepath.ToSlash(filepath.Join(baseParamPath, rel))
				}
				emit(contracts.FsWatchEvent{
					WatchID:   watchID,
					Path:      emittedPath,
					EventType: eventType,
				})
			case _, ok := <-watcher.Errors:
				if !ok {
					return
				}
			}
		}
	}()

	return contracts.FsWatchResult{WatchID: watchID}, nil
}

// writeFile writes a file whole. A program gets the system's own error, without the step it came from.
func writeFile(path string, content []byte) error {
	if err := files.WriteAtomic(path, content); err != nil {
		return errors.Unwrap(err)
	}
	return nil
}
