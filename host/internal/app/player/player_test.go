// The same URL can acquire a different answer without becoming a write or an agent turn.
package player

import (
	"context"
	"encoding/json"
	"errors"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

type sample struct {
	ports.Applications
	value domain.Observation
	err   error
}

func (s *sample) Resolve(path string) string { return "project/repository/github" }

func (s *sample) Observe(_ context.Context, _ string, _ map[string]any, _ func(string, string) (any, error)) (domain.Observation, error) {
	return s.value, s.err
}

type memory struct {
	ports.Personal
	values map[string]json.RawMessage
}

func (m memory) Save(k, id string, v any) error {
	raw, e := json.Marshal(v)
	m.values[k+id] = raw
	return e
}

func (m memory) Read(k, id string) (json.RawMessage, error) { return m.values[k+id], nil }

func (m memory) Remove(k, id string) error { delete(m.values, k+id); return nil }

func TestRefreshAndReadingAreIndependent(t *testing.T) {
	app := &sample{value: domain.Observation{Title: "First", Attention: []domain.Signal{}}}
	db := memory{values: map[string]json.RawMessage{}}
	p := Player{Applications: app, Data: db}
	const address = "/sample/github?state=open"
	call := func(op string, v json.RawMessage) (any, error) {
		return p.Run(t.Context(), domain.Request{Entry: domain.Entry{URL: address}, Op: op, Value: v})
	}
	if _, e := call("observe", nil); e == nil {
		t.Fatal("unbound observation")
	}
	if err := db.Save("bookmark", address, domain.Entry{URL: address, Title: "Issues"}); err != nil {
		t.Fatal(err)
	}
	if _, e := call("observe", nil); e != nil {
		t.Fatal(e)
	}
	previous := db.values["observation"+address]
	app.err = errors.New("source offline")
	if _, e := call("observe", nil); e == nil {
		t.Fatal("failed observation was accepted")
	}
	if string(previous) != string(db.values["observation"+address]) || db.values["stale"+address] == nil {
		t.Fatal("lost prior result")
	}
	delete(db.values, "stale"+address)
	left, leave := context.WithCancel(t.Context())
	leave()
	if _, e := p.Run(left, domain.Request{Entry: domain.Entry{URL: address}, Op: "observe"}); e == nil || db.values["stale"+address] != nil {
		t.Fatal("leaving marked the view as failed")
	}
	app.err = nil
	app.value = domain.Observation{Title: "Second", Attention: []domain.Signal{{Key: "1", Reason: "Review", URL: address}}}
	if _, e := call("observe", nil); e != nil {
		t.Fatal(e)
	}
	if db.values["stale"+address] != nil {
		t.Fatal("stale after success")
	}
	if v, e := call("seen", previous); e != nil || v != false {
		t.Fatal(v, e)
	}
	current := db.values["observation"+address]
	if v, e := call("seen", current); e != nil || v != true {
		t.Fatal(v, e)
	}
	if string(current) != string(db.values["observation"+address]) {
		t.Fatal("reading cleared the signal")
	}
	app.value.Attention[0].URL = "https://other.invalid"
	if _, e := call("observe", nil); e == nil {
		t.Fatal("external attention target accepted")
	}
}

func TestFrameValues(t *testing.T) {
	id, f, e := parse("/personal/view?selected=47&selected=12&topic=a+b&empty=")
	if e != nil || id != "/personal/view" || f["topic"] != "a b" || f["empty"] != "" {
		t.Fatal(f, e)
	}
	ids := f["selected"].([]string)
	if ids[0] != "47" || ids[1] != "12" {
		t.Fatal(ids)
	}
}

func TestUnsupportedOperationsLeaveLibraryUnchanged(t *testing.T) {
	db := memory{values: map[string]json.RawMessage{}}
	p := Player{Applications: &sample{}, Data: db}
	for _, op := range []string{"threads", "link", "send"} {
		_, err := p.Run(t.Context(), domain.Request{Op: op, Entry: domain.Entry{URL: "/sample/promptware"}})
		if err == nil || err.Error() != "unknown operation" {
			t.Fatalf("%s: %v", op, err)
		}
	}
	if len(db.values) != 0 {
		t.Fatal("unexpected write")
	}
}

type machines struct {
	found []domain.Instance
	err   error
}

func (m machines) Others(context.Context) ([]domain.Instance, error) { return m.found, m.err }

func TestHomeListsOtherInstances(t *testing.T) {
	read := func(p *Player, url string) (any, error) {
		return p.Run(t.Context(), domain.Request{Op: "resource", URL: url, Name: "instances"})
	}
	desk := domain.Instance{Machine: "desk", Origin: "https://desk.example.ts.net"}
	// With the tailnet address off, and without Tailscale, Home has none to show.
	for want, p := range map[int]*Player{0: {}, -1: {Instances: machines{err: errors.New("Tailscale does not answer")}}, 1: {Instances: machines{found: []domain.Instance{desk}}}} {
		p.Applications = &sample{}
		got, err := read(p, "/")
		list, _ := got.([]domain.Instance)
		if err != nil || list == nil || len(list) != max(want, 0) || want == 1 && list[0] != desk {
			t.Fatal(got, err)
		}
		if _, err := read(p, "/personal/view"); err == nil {
			t.Fatal("expected only Home to read the other instances")
		}
	}
}
