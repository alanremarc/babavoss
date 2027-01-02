// Package player coordinates navigation, private metadata and observations.
package player

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

type Player struct {
	ports.Applications
	Version string
	Updates ports.PlayerUpdates
	Data    ports.Personal
	// Instances is nil while the tailnet address is off.
	Instances ports.Instances
	// Hostnames are the local names of Voss beside the usual one.
	Hostnames []string
	mu        sync.Mutex
}

// Origins leaves out every port of the names of Voss. The browser sends the cookie of Voss to all of them.
func (p *Player) Origins(id string) []string {
	return slices.DeleteFunc(slices.Clone(p.Applications.Origins(id)), func(origin string) bool {
		_, address, _ := strings.Cut(origin, "://")
		host, _, _ := strings.Cut(address, ":")
		return host == domain.Hostname || slices.Contains(p.Hostnames, host)
	})
}

var key = regexp.MustCompile("^[a-zA-Z0-9_.-]{1,128}$")

func parse(raw string) (string, map[string]any, error) {
	u, e := url.Parse(raw)
	if e != nil || u.IsAbs() || u.Host != "" || strings.Contains(raw, "#") || len(raw) > 8192 {
		return "", nil, errors.New("invalid framing")
	}
	path := u.EscapedPath()
	if !domain.ViewPath.MatchString(path) {
		return "", nil, errors.New("invalid application address")
	}
	q, e := url.ParseQuery(u.RawQuery)
	if e != nil {
		return "", nil, e
	}
	frame := map[string]any{}
	for k, v := range q {
		if len(v) == 1 {
			frame[k] = v[0]
		} else {
			frame[k] = v
		}
	}
	if !strings.Contains(path[1:], "/") {
		path = "/"
	}
	return path, frame, nil
}

func (p *Player) Run(ctx context.Context, r domain.Request) (any, error) {
	if r.Op == "directory" {
		return map[string]any{"projects": p.Projects(), "checkouts": p.Checkouts(ctx)}, nil
	}
	if r.Op == "library" {
		return p.Data.Library()
	}
	path, frame, e := parse(r.URL)
	if e != nil {
		return nil, e
	}
	if len([]rune(r.Title)) > 300 {
		return nil, errors.New("title too long")
	}
	id := domain.HomeID
	if path != "/" {
		id = p.Resolve(path)
		if id == "" && r.Op != "unpin" {
			return nil, errors.New("unknown baba")
		}
	}
	switch r.Op {
	case "visit":
		return true, p.Data.Save(r.Op, r.URL, r.Entry)
	case "pin":
		if r.Previous != "" && r.Previous != r.URL {
			previous, _, err := parse(r.Previous)
			if err != nil || previous != path {
				return nil, errors.New("invalid starting pin")
			}
		}
		r.Title = strings.TrimSpace(r.Title)
		if r.Title == "" {
			return nil, errors.New("enter a view name")
		}
		p.mu.Lock()
		defer p.mu.Unlock()
		return true, p.Data.Pin(r.Previous, r.Entry)
	case "unpin":
		p.mu.Lock()
		defer p.mu.Unlock()
		return true, p.Data.Remove("bookmark", r.URL)
	case "storage.get", "storage.set":
		if !key.MatchString(r.Name) {
			return nil, errors.New("invalid preference name")
		}
		if r.Op == "storage.get" {
			return p.Data.Read("storage/"+id, r.Name)
		}
		if len(r.Value) > 65536 {
			return nil, errors.New("preference too large")
		}
		return true, p.Data.Save("storage/"+id, r.Name, r.Value)
	case "projectFolder":
		if id != domain.HomeID || strings.Contains(r.URL, "?") {
			return nil, errors.New("invalid project address")
		}
		project, tree, _ := strings.Cut(strings.TrimPrefix(r.URL, "/"), "@")
		return p.ProjectFolder(ctx, project, tree)
	case "folder", "chooseProject", "addProject":
		if id != domain.HomeID {
			return nil, errors.New("Only Home can register a project")
		}
		if r.Op != "addProject" {
			var path string
			if json.Unmarshal(r.Value, &path) != nil {
				return nil, errors.New("Expected a folder")
			}
			if r.Op == "folder" {
				return p.Folder(path)
			}
			return p.ChooseProject(ctx, path)
		}
		var project struct{ Selection, Name string }
		if json.Unmarshal(r.Value, &project) != nil || project.Selection == "" {
			return nil, errors.New("Choose a project folder first")
		}
		return true, p.AddProject(project.Selection, project.Name)
	case "changes":
		return p.Changes(ctx, id, r.Version)
	case "state":
		return p.State(ctx, id, r.Name)
	case "invoke":
		return p.fromBaba(ctx, "browser", id, r.Name, r.Version, r.Value)
	case "resource":
		if id == domain.HomeID {
			switch r.Name {
			case "environment":
				records, err := p.Data.Library()
				if err != nil {
					return nil, err
				}
				return map[string]any{"apps": p.List(), "projects": p.Projects(), "checkouts": p.Checkouts(ctx), "records": records}, nil
			case "version":
				return p.Version, nil
			case "updates":
				if p.Updates == nil {
					return nil, errors.New("release check unavailable")
				}
				return p.Updates.CheckVoss(ctx, p.Version)
			case "instances":
				others := []domain.Instance{}
				if p.Instances != nil {
					// Without Tailscale there is none to show, which is no failure of Home.
					if found, err := p.Instances.Others(ctx); err == nil && found != nil {
						others = found
					}
				}
				return others, nil
			}
			return nil, errors.New("unknown Home resource")
		}
		return nil, errors.New("only Home can read player resources")
	case "observe":
		p.mu.Lock()
		defer p.mu.Unlock()
		pin, err := p.Data.Read("bookmark", r.URL)
		if err != nil {
			return nil, err
		}
		if len(pin) == 0 || string(pin) == "null" {
			return nil, errors.New("view is no longer pinned")
		}
		result, err := p.Observe(ctx, id, frame, func(name, version string) (any, error) {
			return p.fromBaba(ctx, "observer", id, name, version, json.RawMessage("{}"))
		})
		if err == nil {
			for i := range result.Attention {
				signal := &result.Attention[i]
				if strings.HasPrefix(signal.URL, "./") {
					signal.URL = path[:strings.LastIndex(path, "/")+1] + signal.URL[2:]
				}
				if _, _, e := parse(signal.URL); e != nil || signal.Reason == "" || signal.Key == "" {
					err = errors.New("invalid attention signal")
					break
				}
			}
		}
		if err != nil {
			// Leaving during a refresh says nothing about the view itself.
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			if e := p.Data.Save("stale", r.URL, err.Error()); e != nil {
				return nil, e
			}
			return nil, err
		}
		if e := p.Data.Save("observation", r.URL, result); e != nil {
			return nil, e
		}
		return result, p.Data.Remove("stale", r.URL)
	case "seen":
		// Only the result actually shown is marked seen.
		p.mu.Lock()
		defer p.mu.Unlock()
		now, err := p.Data.Read("observation", r.URL)
		if err != nil {
			return nil, err
		}
		var obs domain.Observation
		if json.Unmarshal(r.Value, &obs) != nil {
			return nil, errors.New("invalid observation")
		}
		b, _ := json.Marshal(obs)
		if string(b) != string(now) {
			return false, nil
		}
		return true, p.Data.Save("seen", r.URL, obs)
	}
	return nil, errors.New("unknown operation")
}
