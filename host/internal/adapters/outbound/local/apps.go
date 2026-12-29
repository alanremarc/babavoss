// Discovery, public assets and the allowlist of project-specific resources.
package local

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type installation struct {
	domain.Baba
	dir string
}

type Apps struct {
	Root, Data  string
	installed   map[string]installation
	routes      map[string]string
	home        fs.FS
	projects    map[string]string
	vaultMu     sync.Mutex
	registryMu  sync.RWMutex
	selectionMu sync.Mutex
	pending     *pendingProject
}

var slug = regexp.MustCompile("^[a-z0-9]+(-[a-z0-9]+)*$")

const (
	prompt = "project/repository/promptware"
	github = "project/repository/github"
	deploy = "project/repository/deployment"
	ideas  = "project/asombro/ideas"
)

var catalogue = map[string][2]string{
	prompt: {"Promptware", "Project files"},
	github: {"Repository pulse", "GitHub"},
	deploy: {"Deployment", "GitHub Actions"},
	ideas:  {"Asombro", "Private notebook"},
}

type location struct{ scope, dir string }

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
	locations := []location{{"personal", filepath.Join(data, "skills")}}
	addProject := func(scope, folder string) {
		for _, name := range []string{"examples", "skills"} {
			locations = append(locations, location{scope, filepath.Join(folder, name)})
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
	a := &Apps{Root: root, Data: data, installed: map[string]installation{}, projects: map[string]string{}, routes: map[string]string{}}
	for _, loc := range locations {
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
				if !regular(dir, "index.html") {
					continue
				}
				id := loc.scope + "/" + pkg.Name() + "/" + entry.Name()
				if _, ok := a.installed[id]; ok {
					return nil, fmt.Errorf("duplicate application %s", id)
				}
				title, detail := entry.Name(), pkg.Name()
				if meta, ok := catalogue[id]; ok {
					if loc.dir != filepath.Join(root, "examples") {
						return nil, errors.New("reserved example identity")
					}
					title, detail = meta[0], meta[1]
				}
				baba := domain.Baba{
					Checkout: id == prompt,
					Retain:   id == prompt || id == github || id == deploy,
					ID:       id, Title: title, Detail: detail, Observer: regular(dir, "baba.js"), Views: namedViews(dir),
					Folder: filepath.ToSlash(filepath.Join(filepath.Base(loc.dir), pkg.Name(), "babas", entry.Name())),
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
				a.installed[id] = installation{baba, dir}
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
	home := domain.Baba{Path: "/", ID: domain.HomeID, Title: "Baba Voss", Retain: true}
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
		return a.routes[path]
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
	app, ok := a.installed[id]
	return app, ok
}

func (a *Apps) List() []domain.Baba {
	a.registryMu.RLock()
	defer a.registryMu.RUnlock()
	list := []domain.Baba{}
	for _, app := range a.installed {
		list = append(list, app.Baba)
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

func (a *Apps) Resource(ctx context.Context, id, name string, value json.RawMessage) (any, error) {
	base, tree, linked := strings.Cut(id, "@")
	app, ok := a.lookup(base)
	if !ok || (linked && !app.Checkout) {
		return nil, fs.ErrNotExist
	}
	switch base {
	case prompt:
		switch name {
		case "files":
			if !linked {
				return files(ctx, a.Root)
			}
			if tree == "" {
				return nil, fs.ErrNotExist
			}
			root, err := a.ProjectFolder(ctx, app.Project, tree)
			if err != nil {
				return nil, err
			}
			return files(ctx, root)
		case "skillBabas":
			return a.skillBabas(tree), nil
		}
	case github:
		switch name {
		case "issues":
			return a.gh(ctx, "/issues?state=all&per_page=100")
		case "commits":
			return a.gh(ctx, "/commits?per_page=100")
		case "repo":
			return a.gh(ctx, "")
		}
	case deploy:
		switch name {
		case "workflows":
			out := map[string]string{}
			for _, k := range []string{"ci", "release", "site"} {
				b, e := readRoot(a.Root, ".github/workflows/"+k+".yml")
				if e != nil {
					return nil, e
				}
				out[k] = string(b)
			}
			return out, nil
		case "runs":
			return a.gh(ctx, "/actions/runs?per_page=50")
		case "jobs":
			var run uint64
			if json.Unmarshal(value, &run) == nil && run > 0 {
				return a.gh(ctx, fmt.Sprintf("/actions/runs/%d/jobs", run))
			}
		}
	case ideas:
		return a.vault(name, value)
	}
	return nil, errors.New("operation unavailable for this application")
}

type skillBaba struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Path  string `json:"path"`
}

func (a *Apps) skillBabas(tree string) map[string][]skillBaba {
	bySkill := make(map[string][]skillBaba)
	for _, app := range a.List() {
		if !strings.HasPrefix(app.ID, "project/") {
			continue
		}
		if app.Checkout && tree != "" {
			app.Path = strings.Replace(app.Path, "/"+app.Project+"/", "/"+app.Project+"@"+tree+"/", 1)
		}
		skill := path.Join(path.Dir(path.Dir(app.Folder)), "SKILL.md")
		bySkill[skill] = append(bySkill[skill], skillBaba{app.ID, app.Title, app.Path})
	}
	return bySkill
}

func files(ctx context.Context, root string) (any, error) {
	names, e := command(ctx, root, "git", "ls-files", "-z", "--", "AGENTS.md", "skills", "examples", ".agents/skills")
	if e != nil {
		return nil, e
	}
	result := map[string]string{}
	for _, name := range strings.Split(string(names), "\x00") {
		if !strings.HasSuffix(name, ".md") || !regular(root, name) {
			continue
		}
		b, e := readRoot(root, name)
		if e != nil {
			return nil, e
		}
		result[name] = string(b)
	}
	return result, nil
}

func readRoot(root, name string) ([]byte, error) {
	r, e := os.OpenRoot(root)
	if e != nil {
		return nil, e
	}
	defer r.Close()
	return r.ReadFile(name)
}
