// Home lists the folders of this machine and registers the chosen one, without changing its contents.
package local

import (
	"context"
	"crypto/rand"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type pendingProject struct {
	id, folder string
	info       os.FileInfo
	expires    time.Time
}

var separator = regexp.MustCompile("[^a-z0-9]+")
var busyProject = errors.New("Finish the open project selection first")

func (a *Apps) Folder(path string) (*domain.Folder, error) {
	if path == "" {
		path = a.likelyFolder()
	}
	if !filepath.IsAbs(path) {
		return nil, errors.New("Expected a complete path")
	}
	path = filepath.Clean(path)
	entries, err := os.ReadDir(path)
	if err != nil {
		return nil, errors.New("This folder can’t be read")
	}
	list := &domain.Folder{Path: path, Folders: []domain.Subfolder{}}
	if parent := filepath.Dir(path); parent != path {
		list.Parent = parent
	}
	for _, entry := range entries {
		// A link to a folder counts as one.
		inside := filepath.Join(path, entry.Name())
		if info, err := os.Stat(inside); strings.HasPrefix(entry.Name(), ".") || err != nil || !info.IsDir() {
			continue
		}
		project := localBabaDir(inside) != "" || slices.ContainsFunc(packageFolders, func(part string) bool {
			info, err := os.Stat(filepath.Join(inside, part))
			return err == nil && info.IsDir()
		})
		list.Folders = append(list.Folders, domain.Subfolder{Name: entry.Name(), Project: project})
	}
	slices.SortStableFunc(list.Folders, func(a, b domain.Subfolder) int {
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return list, nil
}

// likelyFolder is the one around a registered project, or the home of the person.
func (a *Apps) likelyFolder() string {
	projects := a.Projects()
	for _, name := range slices.Sorted(maps.Keys(projects)) {
		if root, err := filepath.EvalSymlinks(a.projectRoot(projects[name])); err == nil && filepath.IsAbs(root) {
			return filepath.Dir(root)
		}
	}
	home, _ := os.UserHomeDir()
	return home
}

func (a *Apps) ChooseProject(ctx context.Context, folder string) (*domain.ProjectChoice, error) {
	if !a.selectionMu.TryLock() {
		return nil, busyProject
	}
	defer a.selectionMu.Unlock()
	a.pending = nil
	return a.previewProject(ctx, folder)
}

// Resolve a public registration name, never a path supplied by a document.
func (a *Apps) ProjectFolder(ctx context.Context, project, tree string) (string, error) {
	scope, ok := a.Projects()[project]
	if !ok {
		return "", errors.New("Project unavailable")
	}
	root, err := filepath.Abs(a.projectRoot(scope))
	if err != nil {
		return "", err
	}
	if tree != "" {
		for _, item := range gitCheckouts(ctx, project, root) {
			if item.Key == tree {
				return item.root, nil
			}
		}
		return "", errors.New("Worktree unavailable")
	}
	return filepath.EvalSymlinks(root)
}

func (a *Apps) projectRoot(scope string) string {
	if scope == "project" {
		return a.Root
	}
	return filepath.Join(a.Data, "projects", scope)
}

func (a *Apps) previewProject(ctx context.Context, folder string) (*domain.ProjectChoice, error) {
	root, err := filepath.EvalSymlinks(folder)
	if err != nil || !filepath.IsAbs(root) {
		return nil, errors.New("Project folder unavailable")
	}
	info, err := os.Stat(root)
	if err != nil || !info.IsDir() {
		return nil, errors.New("Project folder unavailable")
	}
	for name, scope := range a.Projects() {
		path := a.projectRoot(scope)
		if existing, err := os.Stat(path); err == nil && os.SameFile(existing, info) {
			return &domain.ProjectChoice{Folder: root, Name: name, Existing: true}, nil
		}
	}
	if _, err := os.Lstat(filepath.Join(root, ".git")); err == nil {
		for _, tree := range a.registeredCheckouts(ctx) {
			if tree.Key != "" && tree.root == root {
				return &domain.ProjectChoice{Folder: root, Name: tree.Project + "@" + tree.Key, Existing: true}, nil
			}
		}
	}
	preview, err := scanProject("preview", root)
	if err != nil {
		return nil, err
	}
	name := strings.Trim(separator.ReplaceAllString(strings.ToLower(filepath.Base(root)), "-"), "-")
	a.pending = &pendingProject{rand.Text(), root, info, time.Now().Add(10 * time.Minute)}
	return &domain.ProjectChoice{Folder: root, Name: name, Count: len(preview.List()), Selection: a.pending.id}, nil
}

func scanProject(name, root string) (*Apps, error) {
	var folders []location
	for _, part := range packageFolders {
		path := filepath.Join(root, part)
		info, err := os.Stat(path)
		if !errors.Is(err, os.ErrNotExist) && (err != nil || !info.IsDir()) {
			return nil, errors.New("The project’s " + part + " path must be a readable directory")
		}
		folders = append(folders, location{name, path, root})
	}
	apps, err := scan("", "", folders)
	if err != nil {
		return nil, errors.New("Couldn’t read this project. Check permissions and duplicate baba names.")
	}
	return apps, nil
}

func (a *Apps) AddProject(selection, name string) error {
	if !a.selectionMu.TryLock() {
		return busyProject
	}
	defer a.selectionMu.Unlock()
	p := a.pending
	if p == nil || selection != p.id || time.Now().After(p.expires) {
		return errors.New("Selection expired. Choose the folder again.")
	}
	if !slug.MatchString(name) || len(name) > 255 || name == "personal" || name == "project" || name == "settings" {
		return errors.New("Use lowercase letters, numbers and single hyphens. Personal, settings and project are reserved.")
	}
	if _, ok := a.Projects()[name]; ok {
		return errors.New("Project name already in use")
	}
	info, err := os.Stat(p.folder)
	if err != nil || !os.SameFile(info, p.info) {
		return errors.New("Folder changed. Choose it again.")
	}
	apps, err := scanProject(name, p.folder)
	if err != nil {
		return err
	}
	dir := filepath.Join(a.Data, "projects")
	if os.MkdirAll(dir, 0700) != nil {
		return errors.New("Couldn’t open the project registry")
	}
	if err := os.Symlink(p.folder, filepath.Join(dir, name)); err != nil {
		if errors.Is(err, os.ErrExist) {
			return errors.New("Project name already in use")
		}
		return errors.New("Couldn’t register the project")
	}
	a.registryMu.Lock()
	defer a.registryMu.Unlock()
	maps.Copy(a.installed, apps.installed)
	maps.Copy(a.routes, apps.routes)
	maps.Copy(a.roots, apps.roots)
	a.projects[name] = name
	a.pending = nil
	return nil
}
