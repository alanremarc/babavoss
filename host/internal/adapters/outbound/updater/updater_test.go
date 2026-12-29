// Tests against a server that stands in for GitHub, with a binary in a temporary directory.
package updater

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

const newBinary = "the new binary"

// release serves v1.10.0, with a list of checksums, and an installed binary behind a link.
func release(t *testing.T, tag, checksums string) (client *Client, binary string) {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/repos/o/r/releases/latest":
			fmt.Fprintf(w, `{"tag_name":%q,"html_url":"https://example.test/r","published_at":"2026-01-02T03:04:05Z"}`, tag)
		case "/dl/v1.10.0/checksums.txt":
			fmt.Fprint(w, checksums)
		case "/dl/v1.10.0/babavoss-linux-arm64":
			fmt.Fprint(w, newBinary)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(server.Close)
	dir := t.TempDir()
	binary = filepath.Join(dir, "lib", "babavoss")
	if err := os.Mkdir(filepath.Dir(binary), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(binary, []byte("the old binary"), 0o700); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(dir, "babavoss")
	if err := os.Symlink(binary, link); err != nil {
		t.Fatal(err)
	}
	return New(Options{
		Repo: "o/r", APIBaseURL: server.URL + "/api/", DownloadBaseURL: server.URL + "/dl", ExecutablePath: link,
		GOOS: "linux", GOARCH: "arm64", HTTPClient: server.Client(),
	}), binary
}

func sumOf(content string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(content))) }

func wantBinary(t *testing.T, binary, content string) {
	t.Helper()
	got, err := os.ReadFile(binary)
	if err != nil || string(got) != content {
		t.Errorf("binary = %q, %v", got, err)
	}
	if entries, _ := os.ReadDir(filepath.Dir(binary)); len(entries) != 1 {
		t.Errorf("left beside the binary: %v", entries)
	}
}

func TestCheck(t *testing.T) {
	client, _ := release(t, "v1.10.0", "")
	for current, newer := range map[string]bool{"1.9.9": true, "v1.9.0": true, "1.10.0-rc.1": true, "dev": true, "": true, "1.10.0": false, "v1.10.0+local": false, "1.10.1-rc.1": false, "2.0.0": false} {
		got, err := client.Check(context.Background(), current)
		if err != nil || (got != nil) != newer {
			t.Errorf("check from %q = %+v, %v", current, got, err)
		}
		if got != nil && (got.Version != "1.10.0" || got.URL != "https://example.test/r" || !got.PublishedAt.Equal(time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC))) {
			t.Errorf("release = %+v", got)
		}
	}
	odd, _ := release(t, "../../evil", "")
	if _, err := odd.Check(context.Background(), "dev"); err == nil || !strings.Contains(err.Error(), "no version") {
		t.Errorf("a tag that is no version: %v", err)
	}
	client.opts.Repo = "o/none"
	if _, err := client.Check(context.Background(), "dev"); err == nil || !strings.Contains(err.Error(), "404") {
		t.Errorf("a repository without a release: %v", err)
	}
}

func TestUpdate(t *testing.T) {
	good := sumOf("another") + "  babavoss-darwin-arm64\n" + sumOf(newBinary) + "  babavoss-linux-arm64\n"
	client, binary := release(t, "v1.10.0", good)
	if got, err := client.Update(context.Background(), "1.10.0"); got != nil || err != nil {
		t.Fatalf("update of the newest = %+v, %v", got, err)
	}
	wantBinary(t, binary, "the old binary")

	got, err := client.Update(context.Background(), "1.9.0")
	if err != nil || got == nil || got.Version != "1.10.0" {
		t.Fatalf("update = %+v, %v", got, err)
	}
	wantBinary(t, binary, newBinary)
	if info, _ := os.Stat(binary); info.Mode().Perm() != 0o755 {
		t.Errorf("mode = %v", info.Mode())
	}
	if info, err := os.Lstat(client.opts.ExecutablePath); err != nil || info.Mode()&os.ModeSymlink == 0 {
		t.Error("the link to the binary was replaced")
	}
}

func TestADownloadThatDoesNotFitIsNotInstalled(t *testing.T) {
	client, binary := release(t, "v1.10.0", sumOf("something else")+" *babavoss-linux-arm64\n")
	if _, err := client.Update(context.Background(), "1.9.0"); err == nil || !strings.Contains(err.Error(), "checksum") {
		t.Errorf("a wrong checksum: %v", err)
	}
	wantBinary(t, binary, "the old binary")

	client, binary = release(t, "v1.10.0", sumOf(newBinary)+"  babavoss-linux-amd64\n")
	if _, err := client.Update(context.Background(), "1.9.0"); !errors.Is(err, domain.ErrNotFound) {
		t.Errorf("no binary for this system: %v", err)
	}
	wantBinary(t, binary, "the old binary")
}

func TestVersionOrder(t *testing.T) {
	ordered := []string{"0.9.9", "1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0", "1.0.1", "1.2.0", "1.10.0"}
	for i, left := range ordered {
		for j, right := range ordered {
			a, okA := parseVersion(left)
			b, okB := parseVersion(right)
			if order := a.compare(b); !okA || !okB || (order < 0) != (i < j) || (order > 0) != (i > j) {
				t.Errorf("%s against %s = %d", left, right, order)
			}
		}
	}
	for _, text := range []string{"dev", "1.2", "1.2.3.4", "v", "1.2.x"} {
		if _, ok := parseVersion(text); ok {
			t.Errorf("%q was read as a version", text)
		}
	}
}

func TestPlayerReleaseRequiresCompatibleAssets(t *testing.T) {
	for _, tc := range []struct {
		current, tag, asset, want string
		bad                       bool
	}{
		{"1.9.9+dev", "v1.10.0", "voss-linux-arm64", "1.10.0", false},
		{"1.10.0+dev", "v1.10.0", "voss-linux-arm64", "", false},
		{"2.0.0", "v1.10.0", "voss-linux-arm64", "", false},
		{"1.0.0", "v1.10.0", "babavoss-linux-arm64", "", false},
		{"1.0.0", "v1.10.0", "voss-linux-amd64", "", false},
		{"1.0.0", "bad", "voss-linux-arm64", "", true},
		{"dev", "v1.10.0", "voss-linux-arm64", "", true},
	} {
		server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.URL.Path != "/repos/alanremarc/babavoss/releases/latest" || r.Method != "GET" {
				t.Errorf("unexpected request %s %s", r.Method, r.URL)
			}
			fmt.Fprintf(w, `{"tag_name":%q,"assets":[{"name":"checksums.txt"},{"name":%q}]}`, tc.tag, tc.asset)
		}))
		client := New(Options{APIBaseURL: server.URL, GOOS: "linux", GOARCH: "arm64"})
		got, err := client.CheckVoss(t.Context(), tc.current)
		server.Close()
		if got != tc.want || (err != nil) != tc.bad {
			t.Errorf("%+v: got %q with error %v", tc, got, err)
		}
	}
}
