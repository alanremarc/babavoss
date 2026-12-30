// Pictures, sounds and videos of a project, for the baba that declared their folder.
package local

import (
	"context"
	"io/fs"
	"os"
	"slices"
	"strings"
)

func (a *Apps) checkoutOf(ctx context.Context, app installation, tree string) (string, error) {
	project, _, _ := strings.Cut(app.ID, "/")
	if project == "project" {
		project = projectName(a.Root)
	}
	return a.ProjectFolder(ctx, project, tree)
}

// Media opens one file. The root keeps links from leading out of the project.
func (a *Apps) Media(ctx context.Context, id, tree, path string) (fs.File, error) {
	app, ok := a.lookup(id)
	declared := func(folder string) bool { return strings.HasPrefix(path, folder+"/") }
	if !ok || !fs.ValidPath(path) || !slices.ContainsFunc(app.Files, declared) || (tree != "" && !app.Checkout) {
		return nil, fs.ErrNotExist
	}
	folder, err := a.checkoutOf(ctx, app, tree)
	if err != nil {
		return nil, err
	}
	root, err := os.OpenRoot(folder)
	if err != nil {
		return nil, err
	}
	defer root.Close()
	return root.Open(path)
}
