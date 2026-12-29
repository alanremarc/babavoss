// Notice when files that a baba declared have changed, without telling it which or what they hold.
package local

import (
	"context"
	"errors"
	"fmt"
	"hash/fnv"
	"io/fs"
	"os"
	"strings"
	"time"
)

const (
	watchPause = 300 * time.Millisecond
	watchLimit = 25 * time.Second
	watchFiles = 5000
)

// Changes answers once the declared files differ from `seen`, or with the same stamp when nothing happens for a while.
func (a *Apps) Changes(ctx context.Context, id, seen string) (string, error) {
	base, tree, linked := strings.Cut(id, "@")
	app, ok := a.lookup(base)
	if !ok || len(app.binding.Watch) == 0 || (linked && !app.Checkout) {
		return "", errors.New("nothing to watch")
	}
	project, _, _ := strings.Cut(base, "/")
	if project == "project" {
		project = projectName(a.Root)
	}
	folder, err := a.ProjectFolder(ctx, project, tree)
	if err != nil {
		return "", err
	}
	root, err := os.OpenRoot(folder)
	if err != nil {
		return "", err
	}
	defer root.Close()
	ctx, cancel := context.WithTimeout(ctx, watchLimit)
	defer cancel()
	for {
		stamp := stampOf(root.FS(), app.binding.Watch)
		if stamp != seen {
			return stamp, nil
		}
		select {
		case <-ctx.Done():
			return stamp, nil
		case <-time.After(watchPause):
		}
	}
}

// A path that is missing counts as empty, so its arrival is a change too.
func stampOf(files fs.FS, paths []string) string {
	sum := fnv.New64a()
	left := watchFiles
	for _, path := range paths {
		_ = fs.WalkDir(files, path, func(name string, entry fs.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			if left--; left < 0 {
				return fs.SkipAll
			}
			if info, err := entry.Info(); err == nil && !entry.IsDir() {
				fmt.Fprintln(sum, name, info.Size(), info.ModTime().UnixNano())
			}
			return nil
		})
	}
	return fmt.Sprintf("%x", sum.Sum64())
}
