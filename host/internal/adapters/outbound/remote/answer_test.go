// Reads answers of another machine that break off or reach the largest size a tool may give.
package remote

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestAnswerBreaksOff(t *testing.T) {
	there := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Length", "4096")
		io.WriteString(w, `{"output":"half`)
		w.(http.Flusher).Flush()
		panic(http.ErrAbortHandler)
	}))
	defer there.Close()
	origin, _ := url.Parse(there.URL)
	var printed bytes.Buffer
	err := Command(t.Context(), *origin, []string{"--reaches", "media", "clip", "send"}, &printed)
	// The tool may have run, so the person must not read this as a refusal.
	if err == nil || err.Error() != "The answer of "+there.URL+" broke off, so the outcome is unknown." || printed.Len() != 0 {
		t.Fatal(printed.String(), err)
	}
}

func TestCallerStops(t *testing.T) {
	asked := make(chan struct{})
	there := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// A server learns that its caller left once it has read what was sent.
		io.Copy(io.Discard, r.Body)
		close(asked)
		<-r.Context().Done()
	}))
	defer there.Close()
	origin, _ := url.Parse(there.URL)
	ctx, stop := context.WithCancel(t.Context())
	go func() { <-asked; stop() }()
	if err := Command(ctx, *origin, []string{"tools"}, io.Discard); err == nil {
		t.Fatal("expected a stopped command to fail")
	}
}

// The other machine answers as `Devices.command` does: what the tool printed, as one JSON text.
func answering(result string) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(struct {
			Output string `json:"output"`
		}{result + "\n"})
	}))
}

func TestLargeAnswer(t *testing.T) {
	// A tool may give 6 MB. As JSON inside JSON each quote takes two bytes and each < six.
	for name, result := range map[string]string{
		"plain text":    `"` + strings.Repeat("a", 6<<20-2) + `"`,
		"short strings": `[` + strings.Repeat(`"a",`, (6<<20)/4-1) + `"a"]`,
		"a page":        `"` + strings.Repeat("<", 2<<20) + `"`,
	} {
		t.Run(name, func(t *testing.T) {
			there := answering(result)
			defer there.Close()
			origin, _ := url.Parse(there.URL)
			var printed bytes.Buffer
			err := Command(t.Context(), *origin, []string{"media", "clip", "list"}, &printed)
			if err != nil || printed.String() != result+"\n" {
				t.Fatal(printed.Len(), err)
			}
		})
	}
}

func TestAnswerTooLarge(t *testing.T) {
	there := answering(strings.Repeat("a", 41<<20))
	defer there.Close()
	origin, _ := url.Parse(there.URL)
	var printed bytes.Buffer
	// The command ran, so this must not read as a refusal or as another program.
	if err := Command(t.Context(), *origin, []string{"media", "clip", "list"}, &printed); err == nil || !strings.Contains(err.Error(), "too large") || printed.Len() != 0 {
		t.Fatal(printed.Len(), err)
	}
}

func TestNoAnswer(t *testing.T) {
	there := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { panic(http.ErrAbortHandler) }))
	defer there.Close()
	origin, _ := url.Parse(there.URL)
	// The machine was reached, so the tool may have started.
	if err := Command(t.Context(), *origin, []string{"--reaches", "media", "clip", "send"}, io.Discard); err == nil || !strings.Contains(err.Error(), "outcome is unknown") {
		t.Fatal(err)
	}
}
