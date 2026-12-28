// Discovery, public assets and the allowlist of project-specific resources.
package local

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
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
	dir string
}

type Apps struct {
	Root, Data string
	installed  map[string]installation
	vaultMu    sync.Mutex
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

func Discover(root, data string) (*Apps, error) {
	a := &Apps{Root: root, Data: data, installed: map[string]installation{}}
	locations := []struct{ scope, dir string }{
		{"project", filepath.Join(root, "examples")},
		{"project", filepath.Join(root, "skills")},
		{"personal", filepath.Join(data, "skills")},
	}
	for _, loc := range locations {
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
					ID: id, Title: title, Detail: detail, Observer: regular(dir, "baba.js"), Views: namedViews(dir),
					Folder: filepath.ToSlash(filepath.Join(filepath.Base(loc.dir), pkg.Name(), "babas", entry.Name())),
				}
				if loc.scope == "project" {
					baba.Project = filepath.Base(filepath.Clean(root))
				}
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

func (a *Apps) List() []domain.Baba {
	list := []domain.Baba{}
	for _, app := range a.installed {
		list = append(list, app.Baba)
	}
	sort.Slice(list, func(i, j int) bool { return list[i].ID < list[j].ID })
	return list
}

func (a *Apps) Asset(id, path string) ([]byte, error) {
	app, ok := a.installed[id]
	if !ok || !fs.ValidPath(path) {
		return nil, fs.ErrNotExist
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
	if _, ok := a.installed[id]; !ok {
		return nil, fs.ErrNotExist
	}
	switch id {
	case prompt:
		if name == "files" {
			return a.files(ctx)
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

func (a *Apps) files(ctx context.Context) (any, error) {
	names, e := command(ctx, a.Root, "git", "ls-files", "-z", "--", "AGENTS.md", "skills", "examples", ".agents/skills")
	if e != nil {
		return nil, e
	}
	result := map[string]string{}
	for _, name := range strings.Split(string(names), "\x00") {
		if !strings.HasSuffix(name, ".md") || !regular(a.Root, name) {
			continue
		}
		b, e := readRoot(a.Root, name)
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
