// Discovery, public assets and the allowlist of project-specific resources.
package local

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type installation struct {
	domain.Baba
	dir     string
	root    string
	thread  string
	binding binding
}

type Apps struct {
	Root, Data  string
	Audit       *Store
	Threads     Threads
	tools       map[string]operation
	installed   map[string]installation
	routes      map[string]string
	home        fs.FS
	framework   Framework
	projects    map[string]string
	roots       map[string]string
	vaultMu     sync.Mutex
	registryMu  sync.RWMutex
	selectionMu sync.Mutex
	pending     *pendingProject
}

var slug = regexp.MustCompile("^[a-z0-9]+(-[a-z0-9]+)*$")

type location struct{ scope, dir, project string }

// The folders of a project that hold packages.
var packageFolders = []string{"examples", "skills", ".agents/skills"}

// The code of a baba can come from its whole project. Personal skills are a project of their own.
func (l location) root() string {
	if l.scope == "personal" {
		return l.dir
	}
	return l.project
}

// folder names the place of the packages, as a person sees it in the project.
func (l location) folder() string {
	if l.scope == "personal" {
		return "skills"
	}
	return strings.TrimPrefix(l.dir, l.project+string(filepath.Separator))
}

// titled reads a folder name as words, for a baba that has no title of its own.
func titled(name string) string {
	return strings.ToUpper(name[:1]) + strings.ReplaceAll(name[1:], "-", " ")
}

func projectName(root string) string {
	name := filepath.Base(root)
	if !slug.MatchString(name) || name == "personal" || name == "settings" {
		return "project"
	}
	return name
}

func Discover(root, data string) (*Apps, error) {
	return discover(root, data)
}

// DiscoverPersonal never treats the launcher's working directory as a grant.
func DiscoverPersonal(data string) (*Apps, error) {
	return discover("", data)
}

func discover(root, data string) (*Apps, error) {
	locations := []location{{"personal", filepath.Join(data, "skills"), ""}}
	addProject := func(scope, folder string) {
		for _, name := range packageFolders {
			locations = append(locations, location{scope, filepath.Join(folder, name), folder})
		}
	}
	if root != "" {
		addProject("project", root)
	}
	dir := filepath.Join(data, "projects")
	projects, err := os.ReadDir(dir)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	for _, entry := range projects {
		scope := entry.Name()
		if !slug.MatchString(scope) || scope == "personal" || scope == "project" || scope == "settings" || entry.Type()&os.ModeSymlink == 0 {
			continue
		}
		if root != "" && scope == projectName(root) {
			continue
		}
		folder, err := filepath.EvalSymlinks(filepath.Join(dir, scope))
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		addProject(scope, folder)
	}

	return scan(root, data, locations)
}

func scan(root, data string, locations []location) (*Apps, error) {
	a := &Apps{
		Root: root, Data: data, tools: map[string]operation{}, installed: map[string]installation{},
		projects: map[string]string{}, roots: map[string]string{}, routes: map[string]string{},
	}
	for _, loc := range locations {
		if loc.scope != "personal" {
			a.roots[loc.scope] = loc.project
		}
		if loc.scope == "project" {
			a.projects[projectName(root)] = loc.scope
		} else if loc.scope != "personal" {
			a.projects[loc.scope] = loc.scope
		}
		dirs, err := os.ReadDir(loc.dir)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		for _, pkg := range dirs {
			if !pkg.IsDir() || !slug.MatchString(pkg.Name()) {
				continue
			}
			bindings, err := a.discoverTools(loc, pkg.Name())
			if err != nil {
				return nil, err
			}
			parent := filepath.Join(loc.dir, pkg.Name(), "babas")
			if fi, e := os.Lstat(parent); e != nil || !fi.IsDir() {
				continue
			}
			entries, err := os.ReadDir(parent)
			if err != nil {
				return nil, err
			}
			for _, entry := range entries {
				if !entry.IsDir() || !slug.MatchString(entry.Name()) {
					continue
				}
				dir := filepath.Join(parent, entry.Name())
				if !regular(dir, "index.html") && !regular(dir, "main.tsx") {
					continue
				}
				id := loc.scope + "/" + pkg.Name() + "/" + entry.Name()
				if _, ok := a.installed[id]; ok {
					return nil, fmt.Errorf("duplicate application %s", id)
				}
				title, detail := titled(entry.Name()), pkg.Name()
				binding := bindings[entry.Name()]
				if binding.Title != "" {
					title, detail = binding.Title, binding.Detail
				}
				baba := domain.Baba{
					ToolVersion:  binding.version,
					Consequences: binding.consequences,
					Checkout:     binding.Checkout,
					Origins:      binding.Origins,
					Files:        binding.Files,
					ID:           id, Title: title, Detail: detail, Observer: regular(dir, "baba.js"), Watches: len(binding.Watch) > 0, Views: namedViews(dir),
					Folder: filepath.ToSlash(filepath.Join(loc.folder(), pkg.Name(), "babas", entry.Name())),
				}
				if loc.scope == "project" {
					baba.Project = projectName(root)
				} else if loc.scope != "personal" {
					baba.Project = loc.scope
				}
				scope := loc.scope
				if scope == "project" {
					scope = baba.Project
				}
				baba.Path = "/" + scope + "/" + entry.Name()
				if other, ok := a.routes[baba.Path]; ok {
					return nil, fmt.Errorf("duplicate baba name at %s (%s and %s)", baba.Path, other, id)
				}
				a.routes[baba.Path] = id
				a.installed[id] = withComposition(installation{Baba: baba, dir: dir, root: loc.root(), binding: binding})
			}
		}
	}
	return a, nil
}

// A named view can only supply query fields on its own application path.
func namedViews(dir string) []domain.NamedView {
	if !regular(dir, "views.json") {
		return nil
	}
	data, err := readRoot(dir, "views.json")
	var views []domain.NamedView
	if err != nil || json.Unmarshal(data, &views) != nil {
		return nil
	}
	seen := map[string]bool{}
	for i, v := range views {
		fields, err := url.ParseQuery(v.Query)
		if err != nil || strings.ContainsAny(v.Query, "?#") || strings.TrimSpace(v.Title) == "" || len(v.Title) > 200 || (v.Query != "" && len(fields) == 0) {
			return nil
		}
		query := fields.Encode()
		if len(query) > 7000 || seen[query] {
			return nil
		}
		seen[query] = true
		views[i].Query = query
	}
	return views
}

func regular(dir, path string) bool {
	fi, e := os.Lstat(filepath.Join(dir, path))
	return e == nil && fi.Mode().IsRegular()
}

// IncludeHome binds only the embedded application to the reserved identity.
func (a *Apps) IncludeHome(files fs.FS) error {
	views, err := fs.ReadFile(files, "views.json")
	if err != nil {
		return err
	}
	home := domain.Baba{Path: "/", ID: domain.HomeID, Title: "Baba Voss"}
	if err := json.Unmarshal(views, &home.Views); err != nil {
		return err
	}
	a.home = files
	a.installed[domain.HomeID] = installation{Baba: home}
	return nil
}

func (a *Apps) Resolve(path string) string {
	a.registryMu.RLock()
	defer a.registryMu.RUnlock()
	scope, name, _ := strings.Cut(strings.TrimPrefix(path, "/"), "/")
	project, tree, linked := strings.Cut(scope, "@")
	if !linked {
		if id := a.routes[path]; id != "" || !strings.HasPrefix(path, "/") {
			return id
		}
		app, _ := a.localBaba(a.projects[project], name)
		return app.ID
	}
	id := a.routes["/"+project+"/"+name]
	if !a.installed[id].Checkout || !slug.MatchString(tree) {
		return ""
	}
	return id + "@" + tree
}

func (a *Apps) Projects() map[string]string {
	a.registryMu.RLock()
	defer a.registryMu.RUnlock()
	return maps.Clone(a.projects)
}

func (a *Apps) lookup(id string) (installation, bool) {
	a.registryMu.RLock()
	defer a.registryMu.RUnlock()
	if scope, name, local := strings.Cut(id, "/.local/"); local {
		return a.localBaba(scope, name)
	}
	app, ok := a.installed[id]
	return app, ok
}

// Origins names what a baba may show beside its own files.
func (a *Apps) Origins(id string) []string {
	app, _ := a.lookup(id)
	return app.Origins
}

func (a *Apps) List() []domain.Baba {
	a.registryMu.RLock()
	defer a.registryMu.RUnlock()
	list := []domain.Baba{}
	for _, app := range a.installed {
		list = append(list, app.Baba)
	}
	for scope, root := range a.roots {
		parent := localBabaDir(root)
		if parent == "" {
			continue
		}
		entries, _ := os.ReadDir(parent)
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			if app, ok := a.localBaba(scope, entry.Name()); ok {
				app.Views = namedViews(app.dir)
				list = append(list, app.Baba)
			}
		}
	}
	sort.Slice(list, func(i, j int) bool { return list[i].ID < list[j].ID })
	return list
}

func (a *Apps) Asset(id, path string) ([]byte, error) {
	app, ok := a.lookup(id)
	if !ok || !fs.ValidPath(path) {
		return nil, fs.ErrNotExist
	}
	if id == domain.HomeID {
		if path != "index.html" && !strings.HasPrefix(path, "assets/") {
			return nil, fs.ErrNotExist
		}
		return fs.ReadFile(a.home, path)
	}
	dir := app.dir
	if path == "index.html" && !regular(dir, path) {
		return a.compile(app)
	}
	if path != "index.html" {
		if !strings.HasPrefix(path, "assets/") {
			return nil, fs.ErrNotExist
		}
		dir = filepath.Join(dir, "assets")
		if fi, e := os.Lstat(dir); e != nil || !fi.IsDir() {
			return nil, fs.ErrNotExist
		}
		path = strings.TrimPrefix(path, "assets/")
	}
	return readRoot(dir, path)
}

func readRoot(root, name string) ([]byte, error) {
	r, e := os.OpenRoot(root)
	if e != nil {
		return nil, e
	}
	defer r.Close()
	return r.ReadFile(name)
}
