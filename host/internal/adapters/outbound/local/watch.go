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
	watchFiles = 50000
	// A walk takes at most this part of the time, so a large folder is looked at less often.
	watchShare = 10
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
		began := time.Now()
		stamp, err := stampOf(root.FS(), app.binding.Watch)
		if err != nil {
			fmt.Fprintf(os.Stderr, "%s does not follow its files: %v\n", id, err)
			return "", err
		}
		if stamp != seen {
			return stamp, nil
		}
		select {
		case <-ctx.Done():
			return stamp, nil
		case <-time.After(max(watchPause, watchShare*time.Since(began))):
		}
	}
}

// A path that is missing counts as empty, so its arrival is a change too.
func stampOf(files fs.FS, paths []string) (string, error) {
	sum := fnv.New64a()
	left := watchFiles
	for _, path := range paths {
		err := fs.WalkDir(files, path, func(name string, entry fs.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			if entry.IsDir() && (entry.Name() == "node_modules" || entry.Name() == ".git") {
				return fs.SkipDir
			}
			if left--; left < 0 {
				return fmt.Errorf("more than %d files under %s", watchFiles, strings.Join(paths, ", "))
			}
			if info, err := entry.Info(); err == nil && !entry.IsDir() {
				fmt.Fprintln(sum, name, info.Size(), info.ModTime().UnixNano())
			}
			return nil
		})
		if err != nil {
			return "", err
		}
	}
	return fmt.Sprintf("%x", sum.Sum64()), nil
}
