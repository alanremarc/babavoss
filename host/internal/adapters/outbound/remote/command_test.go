// Sends commands to a stand-in for the Voss of another machine.
package remote

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestCommand(t *testing.T) {
	there := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var words []string
		if r.Method != "POST" || r.URL.Path != "/_/command" || r.Header.Get("X-Voss") != "1" || r.Header.Get("Origin") != "" || json.NewDecoder(r.Body).Decode(&words) != nil {
			t.Error("not asked as a command line", r.Method, r.URL.Path, r.Header)
		}
		switch strings.Join(words, " ") {
		case "":
			io.WriteString(w, `{"output":"help\n"}`)
		case "media clip list":
			io.WriteString(w, `{"output":"half\n","error":"Not started."}`)
		case "guest":
			http.Error(w, "This Voss opens for the devices of its owner only.", http.StatusForbidden)
		case "old":
			http.Error(w, "", http.StatusMethodNotAllowed)
		default:
			io.WriteString(w, "<html>")
		}
	}))
	origin, _ := url.Parse(there.URL)
	var printed bytes.Buffer
	run := func(words ...string) error { printed.Reset(); return Command(t.Context(), *origin, words, &printed) }
	if err := run(); err != nil || printed.String() != "help\n" {
		t.Fatal(printed.String(), err)
	}
	if err := run("media", "clip", "list"); err == nil || err.Error() != "Not started." || printed.String() != "half\n" {
		t.Fatal("expected what was printed and the failure of the command", printed.String(), err)
	}
	for words, reason := range map[string]string{"guest": "owner only", "old": "Update it", "page": "none of Voss"} {
		if err := run(words); err == nil || !strings.Contains(err.Error(), reason) || printed.Len() != 0 {
			t.Fatalf("%s: expected %q, got %v", words, reason, err)
		}
	}
	there.Close()
	if err := run(); err == nil || !strings.Contains(err.Error(), "No Voss answers at "+there.URL) {
		t.Fatal(err)
	}
}

func TestCommandStaysAtTheMachine(t *testing.T) {
	elsewhere := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("the words of a command went on to another address")
	}))
	defer elsewhere.Close()
	there := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, elsewhere.URL+"/_/command", http.StatusTemporaryRedirect)
	}))
	defer there.Close()
	origin, _ := url.Parse(there.URL)
	var printed bytes.Buffer
	if err := Command(t.Context(), *origin, []string{"tools"}, &printed); err == nil || !strings.Contains(err.Error(), "refused") || printed.Len() != 0 {
		t.Fatal(printed.String(), err)
	}
}
