// Package player coordinates navigation, private metadata and observations.
package player

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"regexp"
	"strings"
	"sync"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

type Player struct {
	ports.Applications
	Data ports.Personal
	mu   sync.Mutex
}

var address = regexp.MustCompile("^/b/([a-z0-9-]+/[a-z0-9-]+/[a-z0-9-]+)$")
var key = regexp.MustCompile("^[a-zA-Z0-9_.-]{1,128}$")

func parse(raw string) (string, map[string]any, error) {
	u, e := url.Parse(raw)
	if e != nil || u.IsAbs() || u.Host != "" || u.Fragment != "" || len(raw) > 8192 || !strings.HasPrefix(raw, "/b/") {
		return "", nil, errors.New("invalid framing")
	}
	match := address.FindStringSubmatch(u.EscapedPath())
	if match == nil {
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
	return match[1], frame, nil
}

func (p *Player) Run(ctx context.Context, r domain.Request) (any, error) {
	if r.Op == "library" {
		return p.Data.Library()
	}
	id, frame, e := parse(r.URL)
	if e != nil {
		return nil, e
	}
	if len([]rune(r.Title)) > 300 {
		return nil, errors.New("title too long")
	}
	switch r.Op {
	case "visit":
		return true, p.Data.Save(r.Op, r.URL, r.Entry)
	case "pin":
		if r.Previous != "" {
			previous, _, err := parse(r.Previous)
			if err != nil || previous != id {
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
	case "resource":
		return p.Resource(ctx, id, r.Name, r.Value)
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
		result, err := p.Observe(ctx, id, frame)
		if err == nil {
			for _, signal := range result.Attention {
				if _, _, e := parse(signal.URL); e != nil || signal.Reason == "" || signal.Key == "" {
					err = errors.New("invalid attention signal")
					break
				}
			}
		}
		if err != nil {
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
