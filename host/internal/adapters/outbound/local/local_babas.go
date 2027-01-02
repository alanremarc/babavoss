// Local babas follow the files in a registered project without reloading any package grants.
package local

import (
	"os"
	"path/filepath"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

func localBabaDir(root string) string {
	if root == "" {
		return ""
	}
	for _, part := range []string{".local", "babas"} {
		root = filepath.Join(root, part)
		if info, err := os.Lstat(root); err != nil || !info.IsDir() {
			return ""
		}
	}
	return root
}

// The caller holds registryMu. A packaged route always wins, even during promotion.
func (a *Apps) localBaba(scope, name string) (installation, bool) {
	if !slug.MatchString(name) {
		return installation{}, false
	}
	project := scope
	if scope == "project" {
		project = projectName(a.Root)
	}
	path := "/" + project + "/" + name
	root := a.roots[scope]
	parent := localBabaDir(root)
	if parent == "" || a.routes[path] != "" {
		return installation{}, false
	}
	dir := filepath.Join(parent, name)
	if info, err := os.Lstat(dir); err != nil || !info.IsDir() || (!regular(dir, "main.tsx") && !regular(dir, "index.html")) {
		return installation{}, false
	}
	baba := domain.Baba{
		ID: scope + "/.local/" + name, Path: path, Project: project,
		Title: titled(name), Detail: "Local", Folder: ".local/babas/" + name,
		Observer: regular(dir, "baba.js"),
	}
	return withComposition(installation{Baba: baba, dir: dir, root: root}), true
}
