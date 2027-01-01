// Follows links to the earlier address, and asks it for everything that it must refuse.
package player

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestLegacyAddress(t *testing.T) {
	const earlier, origin = "127.0.0.1:7788", "http://voss.localhost:7788"
	endpoint, err := url.Parse(origin)
	if err != nil {
		t.Fatal(err)
	}
	handler := Legacy(earlier, *endpoint, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		io.WriteString(w, r.Host+r.URL.Path)
	}))
	ask := func(method, host, target string, header ...string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, target, nil)
		r.Host = host
		for i := 0; i < len(header); i += 2 {
			r.Header.Set(header[i], header[i+1])
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w
	}

	// A link keeps its path and its query to the letter. Nothing else of the request counts.
	claims := []string{"X-Forwarded-Host", "evil.example", "Forwarded", "host=evil.example", "Referer", "http://evil.example/", "X-Original-URL", "//evil.example"}
	for _, method := range []string{"GET", "HEAD"} {
		for _, target := range []string{
			"/settings", "/atlas@feature/clips", "/atlas/clips?clip=42&at=12.5&q=a%20b+%26&q=", "/?",
			"/?next=http://evil.example/&u=//evil.example", "/atlas?q=%0d%0aLocation:%20http://evil.example",
		} {
			w := ask(method, earlier, target, claims...)
			if got := w.Header()["Location"]; w.Code != 307 || len(got) != 1 || got[0] != origin+target {
				t.Errorf("%s %s: %d %q", method, target, w.Code, got)
			}
		}
	}
	// The address of another server in the request line changes nothing.
	if w := ask("GET", earlier, "http://evil.example/atlas/clips?a=b"); w.Header().Get("Location") != origin+"/atlas/clips?a=b" {
		t.Error(w.Header())
	}

	// The installer of 0.99.0 takes Voss for healthy by these three answers. The page leads on and does nothing else.
	front := ask("GET", earlier, "/", append(claims, "Cookie", "voss_127.0.0.1_7788=old")...)
	page := front.Body.String()
	if front.Code != 200 || front.Header().Get("Location") != "" || !strings.Contains(page, `<meta http-equiv="refresh" content="0; url=`+origin+`/">`) || !strings.Contains(page, `<a href="`+origin+`/">`) || strings.Contains(page, "<script") || strings.Contains(page, "evil") {
		t.Error(front.Code, front.Header(), page)
	}
	if c := front.Result().Cookies(); len(c) != 1 || c[0].MaxAge != -1 {
		t.Error("the front page keeps the earlier cookie", front.Header())
	}
	if w := ask("GET", earlier, "/_/api/apps", "X-Voss", "1", "Authorization", "Bearer private", "Cookie", "voss_127.0.0.1_7788=old"); w.Code != 401 || w.Header().Get("Set-Cookie") != "" {
		t.Error(w.Code, w.Header())
	}
	if w := ask("GET", earlier, "/_/health"); w.Code != 200 || w.Body.String() != "voss.localhost:7788/_/health" {
		t.Error(w.Code, w.Body)
	}
	for _, c := range [][2]string{
		{"POST", "/"}, {"PUT", "/atlas/clips"}, {"OPTIONS", "/"}, {"POST", "/_/health"}, {"POST", "/_/access"}, {"HEAD", "/_/access"}, {"POST", "/_/login"},
		{"POST", "/_/logout"}, {"POST", "/_/api/run"}, {"POST", "/_/page/run"}, {"GET", "/_/api/run"}, {"POST", "/_/api/apps"}, {"GET", "/_/app/handle/assets/a.js"},
		{"GET", "/_/sdk.js"}, {"GET", "/_/health/"}, {"GET", "//evil.example/a"}, {"GET", "/%2f%2fevil.example"}, {"GET", "/a/b/c"}, {"GET", `/\evil.example`},
	} {
		r := httptest.NewRequest(c[0], "/", nil)
		r.Host, r.URL.Path, r.URL.RawPath = earlier, c[1], ""
		r.Header.Set("Authorization", "Bearer private")
		r.Header.Set("X-Voss", "1")
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != 403 || w.Header().Get("Location") != "" || w.Header().Get("Set-Cookie") != "" {
			t.Errorf("%v: %d %v", c, w.Code, w.Header())
		}
	}

	// The browser drops the earlier cookie of this instance, and keeps what another program set.
	w := ask("GET", earlier, "/atlas", "Cookie", "theme=dark; voss_127.0.0.1_7788=old; voss_127.0.0.1_7799=another")
	if c := w.Result().Cookies(); len(c) != 1 || c[0].Name != "voss_127.0.0.1_7788" || c[0].Value != "" || c[0].MaxAge != -1 || c[0].Path != "/" || c[0].Domain != "" {
		t.Error(w.Header())
	}
	if w := ask("GET", earlier, "/atlas", "Cookie", "theme=dark"); w.Header().Get("Set-Cookie") != "" {
		t.Error(w.Header())
	}

	// Every other name goes on to Voss, which knows its own.
	for _, host := range []string{"voss.localhost:7788", "127.0.0.1", "127.0.0.1:7789", "localhost:7788", "evil.example", ""} {
		if w := ask("GET", host, "/atlas"); w.Code != 200 || w.Header().Get("Location") != "" || !strings.HasSuffix(w.Body.String(), "/atlas") {
			t.Errorf("%q: %d %v", host, w.Code, w.Header())
		}
	}
}
