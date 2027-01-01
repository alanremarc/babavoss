// Measures on a fake clock how long a command waits for another machine.
package remote

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/url"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// A body that stays open without another byte until the caller gives up.
type silent struct{ ctx context.Context }

func (s silent) Read([]byte) (int, error) { <-s.ctx.Done(); return 0, s.ctx.Err() }

func TestDeadline(t *testing.T) {
	const most = 90 * time.Second
	origin := url.URL{Scheme: "https", Host: "desk.example.invalid"}
	after := func(wait time.Duration) transport {
		return func(r *http.Request) (*http.Response, error) {
			select {
			case <-r.Context().Done():
				return nil, r.Context().Err()
			case <-time.After(wait):
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"output":"late\n"}`))}, nil
			}
		}
	}
	for name, c := range map[string]struct {
		there  transport
		waited time.Duration
		said   string
		failed string
	}{
		"just in time": {after(most - time.Nanosecond), most - time.Nanosecond, "late\n", ""},
		// The tool may have run in both cases, so neither reads as a refusal.
		"no answer": {after(2 * most), most, "", "No answer came from https://desk.example.invalid, so the outcome is unknown."},
		"half an answer": {func(r *http.Request) (*http.Response, error) {
			body := io.MultiReader(strings.NewReader(`{"output":"half`), silent{r.Context()})
			return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(body)}, nil
		}, most, "", "The answer of https://desk.example.invalid broke off, so the outcome is unknown."},
	} {
		t.Run(name, func(t *testing.T) {
			before := http.DefaultClient.Transport
			http.DefaultClient.Transport = c.there
			defer func() { http.DefaultClient.Transport = before }()
			synctest.Test(t, func(t *testing.T) {
				var printed bytes.Buffer
				began, failed := time.Now(), ""
				if err := Command(t.Context(), origin, []string{"--reaches", "media", "clip", "send"}, &printed); err != nil {
					failed = err.Error()
				}
				if waited := time.Since(began); waited != c.waited || printed.String() != c.said || failed != c.failed {
					t.Fatalf("after %v: %q %q", waited, printed.String(), failed)
				}
			})
		})
	}
}
