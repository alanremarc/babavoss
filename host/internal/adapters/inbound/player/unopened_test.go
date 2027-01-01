// Tells a device that its tool ran when only the preview stays out of reach.
package player

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

type closedPorts struct{ openPorts }

func (closedPorts) Open(string, string) error { return errors.New("Tailscale: access denied") }

// An instance with one baba, whose tool starts a preview.
type previewing struct {
	ports.Player
	ran int
}

func (*previewing) List() []domain.Baba {
	return []domain.Baba{{ID: "project/media/clips", Path: "/atlas/clips"}}
}
func (*previewing) Origins(string) []string { return []string{"http://127.0.0.1:*"} }
func (p *previewing) Run(context.Context, domain.Request) (any, error) {
	p.ran++
	return json.RawMessage(`{"url":"http://127.0.0.1:5173/"}`), nil
}

func TestPreviewDoesNotOpen(t *testing.T) {
	p := new(previewing)
	origin := url.URL{Scheme: "https", Host: "desk.example.ts.net"}
	d := &Devices{Origin: origin, Owner: "owner@example.invalid", Network: closedPorts{}, Target: "http://127.0.0.1:1"}
	handler := d.Admit(Handler(p, fstest.MapFS{}, origin, "private", nil, d))
	r := httptest.NewRequest("POST", origin.String()+"/_/page/run", strings.NewReader(`{"op":"invoke","url":"/atlas/clips?clip=42","name":"media.preview.ensure"}`))
	r.Header.Set("Tailscale-User-Login", d.Owner)
	r.Header.Set("X-Voss", "1")
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, r)
	// The address of this machine leads nowhere on the device, so the answer leaves it out.
	want := "The tool already ran. Only its preview could not be opened on this device: Tailscale: access denied\n"
	if w.Code != 502 || w.Body.String() != want || p.ran != 1 {
		t.Fatal(w.Code, w.Body, p.ran)
	}
	if _, open := d.open.Load("5173"); open {
		t.Fatal("the preview counts as open")
	}
}
