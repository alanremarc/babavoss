// Reads, writes, and watches blueprint state files on behalf of the babas that share them.
package capabilities

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
	"github.com/fsnotify/fsnotify"
)

// blueprintSettle lets a file that git is still writing come to rest before babas hear of it.
const blueprintSettle = 50 * time.Millisecond

func readBlueprintFile(file string) ([]byte, error) {
	content, err := os.ReadFile(file)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err == nil && content == nil {
		content = []byte{}
	}
	return content, err
}

// blueprintCall returns how to run a host.blueprint call, or nil when method is another one.
func (d *DaemonHostCapabilities) blueprintCall(
	method contracts.CapabilityName,
	params any,
	home string,
	syscallCtx contracts.HostSyscallContext,
) func(context.Context) (any, error) {
	path := core.BlueprintStatePath(syscallCtx.Skill.Name)
	file := filepath.Join(home, filepath.FromSlash(path))
	switch method {
	case contracts.CapBlueprintRead:
		return func(context.Context) (any, error) {
			content, err := readBlueprintFile(file)
			if err != nil {
				return nil, err
			}
			return core.ParseBlueprintState(path, content)
		}
	case contracts.CapBlueprintWrite:
		return func(context.Context) (any, error) { return d.writeBlueprint(path, file, params) }
	case contracts.CapBlueprintWatch:
		return func(ctx context.Context) (any, error) { return d.watchBlueprint(ctx, path, file, home, syscallCtx) }
	default:
		return nil
	}
}

func (d *DaemonHostCapabilities) writeBlueprint(path, file string, params any) (any, error) {
	next, err := decodeStruct[struct {
		State   json.RawMessage `json:"state"`
		Version string          `json:"version"`
	}](params)
	if err != nil {
		return nil, invalidParams(contracts.CapBlueprintWrite, err)
	}
	if next.State == nil {
		return nil, invalidParams(contracts.CapBlueprintWrite, errors.New("state is missing"))
	}
	var state any
	if err := json.Unmarshal(next.State, &state); err != nil {
		return nil, invalidParams(contracts.CapBlueprintWrite, err)
	}
	content, err := core.FormatBlueprintState(state)
	if err != nil {
		return nil, invalidParams(contracts.CapBlueprintWrite, err)
	}

	d.blueprintMu.Lock()
	defer d.blueprintMu.Unlock()
	current, err := readBlueprintFile(file)
	if err != nil {
		return nil, err
	}
	now, err := core.ParseBlueprintState(path, current)
	if err != nil {
		return nil, err
	}
	if next.Version != now.Version {
		return nil, contracts.HostErrorShape{
			Code:    contracts.E_STALE,
			Message: fmt.Sprintf("%s changed since it was read. Read it again, then write.", path),
		}
	}
	version := core.BlueprintStateVersion(content)
	if version != now.Version {
		if err := writeFileAtomic(file, content); err != nil {
			return nil, err
		}
	}
	return contracts.BlueprintWriteResult{Version: version}, nil
}

// watchBlueprint reports every new version of a blueprint state file, whoever wrote it, until the baba closes or its
// connection ends. The folders may not exist yet, and git may delete them, so it watches the deepest one that is there.
func (d *DaemonHostCapabilities) watchBlueprint(
	ctx context.Context,
	path, file, home string,
	syscallCtx contracts.HostSyscallContext,
) (any, error) {
	watcher, err := fsnotify.NewWatcher()
	if err != nil {
		return nil, err
	}
	folders := []string{filepath.Dir(file), filepath.Dir(filepath.Dir(file)), home}
	arm := func() error {
		var last error
		for i, folder := range folders {
			if last = watcher.Add(folder); last != nil {
				continue
			}
			if i > 0 && watcher.Add(folders[i-1]) == nil { // it appeared between the two calls
				continue
			}
			return nil
		}
		return last
	}
	if err := arm(); err != nil {
		_ = watcher.Close()
		return nil, err
	}
	version := func() string {
		content, _ := readBlueprintFile(file)
		return core.BlueprintStateVersion(content)
	}
	known := version()

	action := &activeWatch{watchID: fmt.Sprintf("b-%d", d.watchSeq.Add(1)), watcher: watcher, done: make(chan struct{})}
	d.mu.Lock()
	d.watches[syscallCtx.BabaID] = append(d.watches[syscallCtx.BabaID], action)
	d.mu.Unlock()

	go func() {
		defer close(action.done)
		settle := time.NewTimer(blueprintSettle)
		defer settle.Stop()
		for {
			select {
			case ev, ok := <-watcher.Events:
				if !ok {
					return
				}
				if ev.Name == file || slices.Contains(folders, ev.Name) {
					settle.Reset(blueprintSettle)
				}
			case _, ok := <-watcher.Errors:
				if !ok {
					return
				}
				settle.Reset(blueprintSettle)
			case <-settle.C:
				_ = arm()
				now := version()
				if now == known {
					continue
				}
				known = now
				if syscallCtx.EmitWatchEvent != nil {
					syscallCtx.EmitWatchEvent(contracts.FsWatchEvent{WatchID: action.watchID, Path: path, EventType: "change", Version: now})
				}
			case <-ctx.Done():
				_ = watcher.Close()
				return
			}
		}
	}()
	return FsWatchResult{WatchID: action.watchID}, nil
}
