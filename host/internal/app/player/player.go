// Package player coordinates navigation, private metadata, observations and explicit handoffs.
package player

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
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
	T3   ports.Conversations
	Base string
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
	switch r.Op {
	case "library":
		return p.Data.Library()
	case "threads":
		return p.T3.Threads(ctx)
	}
	id, frame, e := parse(r.URL)
	if e != nil {
		return nil, e
	}
	if len(r.Title) > 300 || len(r.Collection) > 120 {
		return nil, errors.New("title or collection too long")
	}
	switch r.Op {
	case "visit", "bookmark":
		return true, p.Data.Save(r.Op, r.URL, r.Entry)
	case "forget":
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
	case "link":
		threads, err := p.T3.Threads(ctx)
		if err != nil {
			return nil, err
		}
		for _, thread := range threads {
			if thread.ID == r.Thread {
				return true, p.Data.Save("link", r.URL+"#"+r.Thread, r.Entry)
			}
		}
		return nil, errors.New("thread outside this project")
	case "send":
		if strings.TrimSpace(r.Message) == "" || len(r.Message) > 16000 {
			return nil, errors.New("enter a question of up to 16000 bytes")
		}
		if r.Thread != "" && !key.MatchString(r.Thread) {
			return nil, errors.New("invalid thread")
		}
		if strings.HasPrefix(r.Thread, "-") {
			return nil, errors.New("invalid thread")
		}
		id, err := p.T3.Send(ctx, r.Thread, r.Message+"\n\nView: "+p.Base+r.URL)
		if err != nil {
			return nil, err
		}
		r.Thread = id
		if e := p.Data.Save("link", r.URL+"#"+id, r.Entry); e != nil {
			return nil, fmt.Errorf("sent but link failed: %w", e)
		}
		return r.Entry, nil
	}
	return nil, errors.New("unknown operation")
}
