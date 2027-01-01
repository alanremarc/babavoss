// Asks a preview as browsers do: from its own page, from Voss, from another site and from a program.
package player

import (
	"bufio"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestPreviewSites(t *testing.T) {
	var heard atomic.Int32
	preview := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		heard.Add(1)
		if r.Header.Get("Upgrade") == "" {
			io.WriteString(w, r.Method+" "+r.Header.Get("Origin"))
			return
		}
		c, both, err := http.NewResponseController(w).Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer c.Close()
		io.WriteString(c, "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n")
		line, _ := both.ReadString('\n')
		io.WriteString(c, r.Header.Get("Origin")+" heard "+line)
	}))
	defer preview.Close()
	_, port, _ := net.SplitHostPort(strings.TrimPrefix(preview.URL, "http://"))
	d := &Devices{Origin: url.URL{Scheme: "https", Host: "desk.example.ts.net"}, Owner: "owner@example.invalid", Network: openPorts{}, Target: "http://127.0.0.1:1"}
	if _, err := d.addresses(json.RawMessage(`{"url":"`+preview.URL+`"}`), []string{preview.URL}); err != nil {
		t.Fatal(err)
	}
	voss := httptest.NewServer(d.Admit(http.NotFoundHandler()))
	defer voss.Close()

	own, home, sibling, other := "https://desk.example.ts.net:"+port, "https://desk.example.ts.net", "https://laptop.example.ts.net", "https://other.example"
	for _, c := range []struct {
		name, method, site, mode, dest, origin string
		passes                                 bool
	}{
		{"an address typed by the person", "GET", "none", "navigate", "document", "", true},
		{"a link of another site", "GET", "cross-site", "navigate", "document", "", true},
		{"a frame of Voss", "GET", "same-site", "navigate", "iframe", "", true},
		{"a picture in Voss", "GET", "same-site", "no-cors", "image", "", true},
		{"a form of Voss", "POST", "same-site", "navigate", "iframe", home, true},
		{"a request of another preview here", "POST", "same-site", "cors", "empty", home + ":1", true},
		{"a socket of Voss", "GET", "same-site", "websocket", "websocket", home, true},
		{"a script of the preview", "GET", "same-origin", "no-cors", "script", "", true},
		{"a form of the preview", "POST", "same-origin", "navigate", "document", own, true},
		{"a form of a preview that hides its origin", "POST", "same-origin", "navigate", "document", "null", true},
		{"a socket of the preview", "GET", "same-origin", "websocket", "websocket", own, true},
		{"a program", "POST", "", "", "", "", true},
		{"a socket of a program", "GET", "", "websocket", "", "", true},
		{"an older browser at the preview", "POST", "", "", "", own, true},
		{"an older browser at Voss", "POST", "", "", "", home, true},
		{"a socket of an older browser", "GET", "", "websocket", "", own, true},

		{"a form of another site", "POST", "cross-site", "navigate", "document", other, false},
		{"a form of another site without an origin", "POST", "cross-site", "navigate", "document", "", false},
		{"a question before a request of another site", "OPTIONS", "cross-site", "cors", "empty", other, false},
		{"a script request of another site", "GET", "cross-site", "no-cors", "empty", "", false},
		{"a picture in another site", "GET", "cross-site", "no-cors", "image", "", false},
		{"a frame of another site", "GET", "cross-site", "navigate", "iframe", "", false},
		{"a socket of another site", "GET", "cross-site", "websocket", "websocket", other, false},
		{"a form of another machine", "POST", "same-site", "navigate", "document", sibling, false},
		{"a socket of another machine", "GET", "same-site", "websocket", "websocket", sibling, false},
		{"a hidden origin on the same site", "POST", "same-site", "navigate", "document", "null", false},
		{"this machine without encryption on the same site", "POST", "same-site", "cors", "empty", "http://desk.example.ts.net", false},
		{"an unknown relation", "GET", "elsewhere", "no-cors", "image", "", false},
		{"another site in an older browser", "POST", "", "", "", other, false},
		{"a hidden origin in an older browser", "POST", "", "", "", "null", false},
		{"this machine without encryption", "POST", "", "", "", "http://desk.example.ts.net", false},
		{"a longer name that begins alike", "POST", "", "", "", home + ".other.example", false},
		{"a socket of another site in an older browser", "GET", "", "websocket", "", other, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			before := heard.Load()
			r, _ := http.NewRequest(c.method, voss.URL+"/deck", nil)
			r.Host = strings.TrimPrefix(own, "https://")
			r.Header.Set("Tailscale-User-Login", d.Owner)
			for name, value := range map[string]string{"Sec-Fetch-Site": c.site, "Sec-Fetch-Mode": c.mode, "Sec-Fetch-Dest": c.dest, "Origin": c.origin} {
				if value != "" {
					r.Header.Set(name, value)
				}
			}
			socket := c.mode == "websocket"
			if socket {
				r.Header.Set("Connection", "Upgrade")
				r.Header.Set("Upgrade", "websocket")
			}
			conn, err := net.Dial("tcp", strings.TrimPrefix(voss.URL, "http://"))
			if err != nil {
				t.Fatal(err)
			}
			defer conn.Close()
			conn.SetDeadline(time.Now().Add(5 * time.Second))
			if err := r.Write(conn); err != nil {
				t.Fatal(err)
			}
			from := bufio.NewReader(conn)
			w, err := http.ReadResponse(from, r)
			if err != nil {
				t.Fatal(err)
			}
			defer w.Body.Close()
			if !c.passes {
				if w.StatusCode != 403 || heard.Load() != before {
					t.Fatal("it reached the preview", w.Status)
				}
				return
			}
			// The preview takes its own pages for local ones, and learns of Voss as it is.
			origin := c.origin
			if origin == own {
				origin = preview.URL
			}
			if socket {
				if w.StatusCode != 101 {
					t.Fatal(w.Status)
				}
				io.WriteString(conn, "hello\n")
				if line, err := from.ReadString('\n'); line != origin+" heard hello\n" {
					t.Fatal(line, err)
				}
				return
			}
			if body, err := io.ReadAll(w.Body); w.StatusCode != 200 || string(body) != c.method+" "+origin {
				t.Fatal(w.Status, string(body), err)
			}
		})
	}
}
