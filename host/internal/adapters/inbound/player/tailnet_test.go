// Asks as Tailscale does: from loopback, with the caller's login in a header.
package player

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

type openPorts map[string]string

func (o openPorts) Open(port, target string) error { o[port] = target; return nil }
func (o openPorts) Shut(ended func(string) bool) {
	for port := range o {
		if ended(port) {
			delete(o, port)
		}
	}
}

func TestDevices(t *testing.T) {
	preview := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Tailscale-User-Login") != "" {
			t.Error("the preview learned who asks")
		}
		w.Header().Set("Location", "http://"+r.Host+"/next")
		io.WriteString(w, r.Host+" "+r.Header.Get("Origin")+" "+r.URL.String())
	}))
	defer preview.Close()
	local := strings.TrimPrefix(preview.URL, "http://")
	port := local[strings.LastIndex(local, ":")+1:]
	ports := openPorts{}
	d := &Devices{Origin: url.URL{Scheme: "https", Host: "desk.example.ts.net"}, Owner: "owner@example.invalid", Network: ports, Target: "http://127.0.0.1:1"}
	handler := d.Admit(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { io.WriteString(w, "voss") }))
	ask := func(host, login string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", "http://"+host+"/a?b=c", nil)
		r.Header.Set("Origin", "https://"+host)
		if login != "" {
			r.Header.Set("Tailscale-User-Login", login)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	for _, login := range []string{"", "guest@example.invalid"} {
		if w := ask("desk.example.ts.net", login); w.Code != 403 {
			t.Fatalf("%q got in", login)
		}
	}
	if w := ask("desk.example.ts.net", d.Owner); w.Body.String() != "voss" {
		t.Fatal(w.Body)
	}
	there := "desk.example.ts.net:" + port
	if w := ask(there, d.Owner); w.Body.String() != "voss" {
		t.Fatal("a port that no tool named was passed on")
	}

	// A command line of the owner's device runs here. A page cannot send one, whoever is signed in.
	d.Commands = new(fakeCommands)
	send := func(words string, change func(*http.Request)) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "http://desk.example.ts.net/_/command", strings.NewReader(words))
		r.Header.Set("Tailscale-User-Login", d.Owner)
		r.Header.Set("X-Voss", "1")
		change(r)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}
	asIs := func(*http.Request) {}
	if w := send(`["--project","atlas","media","clip","list","--clip","042"]`, asIs); strings.TrimSpace(w.Body.String()) != `{"output":"[\"studio\",\"\",\"media.clip.list\",{\"clip\":\"042\"}]\n"}` {
		t.Fatal(w.Code, w.Body)
	}
	if w := send(`["media","clip","send","--clip","042"]`, asIs); w.Code != 200 || !strings.Contains(w.Body.String(), `"error":"Not started.`) {
		t.Fatal("expected the refusal of the command line", w.Code, w.Body)
	}
	for reason, change := range map[string]func(*http.Request){
		"a guest":               func(r *http.Request) { r.Header.Set("Tailscale-User-Login", "guest@example.invalid") },
		"a page":                func(r *http.Request) { r.Header.Set("Origin", "https://desk.example.ts.net") },
		"a form":                func(r *http.Request) { r.Header.Del("X-Voss") },
		"the port of a preview": func(r *http.Request) { r.Host = there },
		"a reading request":     func(r *http.Request) { r.Method = "GET" },
	} {
		if w := send(`["tools"]`, change); w.Code != 403 {
			t.Fatalf("%s sent a command: %d %s", reason, w.Code, w.Body)
		}
	}
	if w := send(`"tools"`, asIs); w.Code != 400 {
		t.Fatal(w.Code, w.Body)
	}

	// An address counts as a whole text, or as its beginning. A text about one stays as it is.
	about := `"note":"see \"http://127.0.0.1:` + port + `/\" and http://127.0.0.1:` + port + `"`
	answer := json.RawMessage(`{"url":"` + preview.URL + `/deck","all":["` + preview.URL + `"],` + about + `}`)
	if got, err := d.addresses(answer, []string{"https://media.example"}); err != nil || string(got) != string(answer) || len(ports) != 0 {
		t.Fatal("expected only declared origins to open", string(got), err)
	}
	got, err := d.addresses(answer, []string{"http://127.0.0.1:*"})
	want := `{"url":"https://` + there + `/deck","all":["https://` + there + `"],` + about + `}`
	if err != nil || string(got) != want || ports[port] != d.Target {
		t.Fatal(string(got), err, ports)
	}
	if shown := d.origins([]string{"http://127.0.0.1:*", "https://media.example"}); strings.Join(shown, " ") != "https://desk.example.ts.net:* https://media.example" {
		t.Fatal(shown)
	}
	w := ask(there, d.Owner)
	if w.Body.String() != local+" "+preview.URL+" /a?b=c" || w.Header().Get("Location") != "https://"+there+"/next" {
		t.Fatal("the preview was not asked as on this computer", w.Body, w.Header())
	}
	if w := ask(there, "guest@example.invalid"); w.Code != 403 {
		t.Fatal("a guest reached a preview")
	}

	// The next preview makes room for itself.
	preview.Close()
	if w := ask(there, d.Owner); w.Code != 502 {
		t.Fatal(w.Code)
	}
	next := httptest.NewServer(http.NotFoundHandler())
	defer next.Close()
	if _, err := d.addresses(json.RawMessage(`{"url":"`+next.URL+`"}`), []string{next.URL}); err != nil || len(ports) != 1 || ports[port] != "" {
		t.Fatal("the port of an ended preview is still open", ports, err)
	}
}
