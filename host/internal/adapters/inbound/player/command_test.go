// Sends commands of another device that are too large, or whose caller leaves before the answer.
package player

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)

// A tool that runs for as long as its caller waits.
type waitingCommands struct {
	fakeCommands
	started, left chan struct{}
}

func (c *waitingCommands) InvokeCLI(ctx context.Context, _, _, _ string, _ json.RawMessage) (json.RawMessage, error) {
	close(c.started)
	<-ctx.Done()
	close(c.left)
	return nil, ctx.Err()
}

func TestCommandLimits(t *testing.T) {
	d := &Devices{Origin: url.URL{Scheme: "https", Host: "desk.example.ts.net"}, Owner: "owner@example.invalid", Commands: new(fakeCommands)}
	handler := d.Admit(http.NotFoundHandler())
	send := func(clip string) *httptest.ResponseRecorder {
		words, _ := json.Marshal([]string{"media", "clip", "list", "--clip", clip})
		r := httptest.NewRequest("POST", "http://desk.example.ts.net/_/command", strings.NewReader(string(words)))
		r.Header.Set("Tailscale-User-Login", d.Owner)
		r.Header.Set("X-Voss", "1")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	// The largest input of a tool is 4 MB. It passes, and what is larger than the limit starts nothing.
	if w := send(strings.Repeat("a", 4<<20)); w.Code != 200 || !d.Commands.(*fakeCommands).called || strings.Contains(w.Body.String(), `"error"`) {
		t.Fatal("the largest input of a tool did not pass", w.Code)
	}
	d.Commands = new(fakeCommands)
	if w := send(strings.Repeat("a", 5<<20)); w.Code != 400 || strings.TrimSpace(w.Body.String()) != "invalid command" || d.Commands.(*fakeCommands).called {
		t.Fatal("a command over the limit was read", w.Code)
	}
	for _, words := range []string{``, `{}`, `[1]`, `["tools"`} {
		r := httptest.NewRequest("POST", "http://desk.example.ts.net/_/command", strings.NewReader(words))
		r.Header.Set("Tailscale-User-Login", d.Owner)
		r.Header.Set("X-Voss", "1")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != 400 || d.Commands.(*fakeCommands).called {
			t.Fatalf("%q was taken as a command: %d", words, w.Code)
		}
	}
}

func TestCommandWhoseCallerLeaves(t *testing.T) {
	waiting := &waitingCommands{started: make(chan struct{}), left: make(chan struct{})}
	d := &Devices{Owner: "owner@example.invalid", Commands: waiting}
	there := httptest.NewServer(d.Admit(http.NotFoundHandler()))
	defer there.Close()
	origin, _ := url.Parse(there.URL)
	d.Origin = *origin
	ctx, leave := context.WithCancel(t.Context())
	defer leave()
	r, _ := http.NewRequestWithContext(ctx, "POST", there.URL+"/_/command", strings.NewReader(`["media","clip","list","--clip","042"]`))
	r.Header.Set("Tailscale-User-Login", d.Owner)
	r.Header.Set("X-Voss", "1")
	failed := make(chan error, 1)
	go func() {
		res, err := http.DefaultClient.Do(r)
		if err == nil {
			res.Body.Close()
		}
		failed <- err
	}()
	wait := func(what string, done <-chan struct{}) {
		t.Helper()
		select {
		case <-done:
		case <-time.After(10 * time.Second):
			t.Fatal("timed out waiting for " + what)
		}
	}
	wait("the tool to start", waiting.started)
	leave()
	// The tool hears that nobody waits, so a run that the person stopped does not go on there.
	wait("the tool to hear that its caller left", waiting.left)
	if err := <-failed; err == nil {
		t.Fatal("expected no answer for a caller that left")
	}
}
