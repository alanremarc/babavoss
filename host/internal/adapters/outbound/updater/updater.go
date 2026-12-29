// Package updater finds newer releases of the binary on GitHub, and puts one in the place of the installed binary.
package updater

import (
	"bufio"
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const (
	defaultRepo   = "alanremarc/babavoss"
	defaultAPI    = "https://api.github.com"
	checkTimeout  = 15 * time.Second
	updateTimeout = 10 * time.Minute
	checksumsFile = "checksums.txt"
)

var _ ports.Updater = (*Client)(nil)

// Options replace what is otherwise taken from GitHub and this machine.
type Options struct {
	Repo            string // "owner/name"
	APIBaseURL      string
	DownloadBaseURL string // holds v<version>/<file>; default: the release downloads of Repo
	ExecutablePath  string // the binary to replace; default: this program
	GOOS            string
	GOARCH          string
	HTTPClient      *http.Client
}

// Client asks for releases and installs them.
type Client struct {
	opts Options
}

// New creates a Client.
func New(opts Options) *Client {
	opts.Repo = cmp.Or(opts.Repo, defaultRepo)
	opts.APIBaseURL = strings.TrimRight(cmp.Or(opts.APIBaseURL, defaultAPI), "/")
	opts.DownloadBaseURL = strings.TrimRight(cmp.Or(opts.DownloadBaseURL, "https://github.com/"+opts.Repo+"/releases/download"), "/")
	opts.GOOS = cmp.Or(opts.GOOS, runtime.GOOS)
	opts.GOARCH = cmp.Or(opts.GOARCH, runtime.GOARCH)
	opts.HTTPClient = cmp.Or(opts.HTTPClient, http.DefaultClient)
	return &Client{opts: opts}
}

type githubRelease struct {
	TagName     string    `json:"tag_name"`
	HTMLURL     string    `json:"html_url"`
	PublishedAt time.Time `json:"published_at"`
	Assets      []struct {
		Name string `json:"name"`
	} `json:"assets"`
}

func (c *Client) latest(ctx context.Context) (*githubRelease, error) {
	ctx, cancel := context.WithTimeout(ctx, checkTimeout)
	defer cancel()
	body, err := c.get(ctx, c.opts.APIBaseURL+"/repos/"+c.opts.Repo+"/releases/latest")
	if err != nil {
		return nil, fmt.Errorf("ask for the latest release: %w", err)
	}
	defer body.Close()
	var release githubRelease
	if err := json.NewDecoder(io.LimitReader(body, 2<<20)).Decode(&release); err != nil {
		return nil, fmt.Errorf("read the latest release: %w", err)
	}
	return &release, nil
}

// CheckVoss reads metadata only. Older releases shipped just the legacy executable.
func (c *Client) CheckVoss(ctx context.Context, currentVersion string) (string, error) {
	current, ok := parseVersion(currentVersion)
	if !ok {
		return "", errors.New("unknown player version")
	}
	release, err := c.latest(ctx)
	if err != nil {
		return "", err
	}
	latest, ok := parseVersion(release.TagName)
	if !ok || len(latest.prerelease) > 0 {
		return "", errors.New("invalid stable release")
	}
	if latest.compare(current) <= 0 {
		return "", nil
	}
	var binary, checksums bool
	for _, asset := range release.Assets {
		switch asset.Name {
		case "voss-" + c.opts.GOOS + "-" + c.opts.GOARCH:
			binary = true
		case checksumsFile:
			checksums = true
		}
	}
	if !binary || !checksums {
		return "", nil
	}
	return strings.TrimPrefix(release.TagName, "v"), nil
}

// Check returns the latest release when it is newer than currentVersion. A build without a version, such as "dev", is
// older than every release.
func (c *Client) Check(ctx context.Context, currentVersion string) (*ports.ReleaseInfo, error) {
	release, err := c.latest(ctx)
	if err != nil {
		return nil, err
	}
	latest, ok := parseVersion(release.TagName)
	if !ok {
		return nil, fmt.Errorf("the latest release has the tag %q, which is no version", release.TagName)
	}
	if current, ok := parseVersion(currentVersion); ok && latest.compare(current) <= 0 {
		return nil, nil
	}
	return &ports.ReleaseInfo{Version: strings.TrimPrefix(release.TagName, "v"), URL: release.HTMLURL, PublishedAt: release.PublishedAt}, nil
}

// Update installs the latest release when it is newer than currentVersion. The binary is replaced in one step, and only by
// a download that has the published checksum.
func (c *Client) Update(ctx context.Context, currentVersion string) (*ports.ReleaseInfo, error) {
	release, err := c.Check(ctx, currentVersion)
	if release == nil || err != nil {
		return nil, err
	}
	executable, err := c.executable()
	if err != nil {
		return nil, fmt.Errorf("find the installed binary: %w", err)
	}
	ctx, cancel := context.WithTimeout(ctx, updateTimeout)
	defer cancel()
	from := c.opts.DownloadBaseURL + "/v" + release.Version + "/"
	name := "babavoss-" + c.opts.GOOS + "-" + c.opts.GOARCH
	want, err := c.checksum(ctx, from+checksumsFile, name)
	if err != nil {
		return nil, err
	}
	if err := c.install(ctx, from+name, want, executable); err != nil {
		return nil, fmt.Errorf("install %s %s: %w", name, release.Version, err)
	}
	return release, nil
}

// executable is the file to replace. A link to it stays a link.
func (c *Client) executable() (string, error) {
	path := c.opts.ExecutablePath
	if path == "" {
		var err error
		if path, err = os.Executable(); err != nil {
			return "", err
		}
	}
	return filepath.EvalSymlinks(path)
}

// checksum reads the SHA-256 of one file from a list as sha256sum writes it.
func (c *Client) checksum(ctx context.Context, url, name string) (string, error) {
	body, err := c.get(ctx, url)
	if err != nil {
		return "", fmt.Errorf("download the checksums: %w", err)
	}
	defer body.Close()
	lines := bufio.NewScanner(body)
	for lines.Scan() {
		if fields := strings.Fields(lines.Text()); len(fields) == 2 && strings.TrimPrefix(fields[1], "*") == name {
			return strings.ToLower(fields[0]), nil
		}
	}
	if err := lines.Err(); err != nil {
		return "", fmt.Errorf("read the checksums: %w", err)
	}
	return "", domain.NewError(domain.E_NOT_FOUND, "the release has no binary %s", name)
}

func (c *Client) install(ctx context.Context, url, want, executable string) (err error) {
	body, err := c.get(ctx, url)
	if err != nil {
		return err
	}
	defer body.Close()
	// Beside the binary, since a rename does not cross file systems.
	temp, err := os.CreateTemp(filepath.Dir(executable), ".babavoss-update-*")
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = temp.Close()
			_ = os.Remove(temp.Name())
		}
	}()

	hash := sha256.New()
	if _, err := io.Copy(io.MultiWriter(temp, hash), body); err != nil {
		return err
	}
	if got := hex.EncodeToString(hash.Sum(nil)); got != want {
		return fmt.Errorf("the download has the checksum %s, and the release says %s", got, want)
	}
	if err := errors.Join(temp.Chmod(0o755), temp.Sync(), temp.Close()); err != nil {
		return err
	}
	return os.Rename(temp.Name(), executable)
}

func (c *Client) get(ctx context.Context, url string) (io.ReadCloser, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "babavoss")
	resp, err := c.opts.HTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		_ = resp.Body.Close()
		return nil, fmt.Errorf("%s answered %s", url, resp.Status)
	}
	return resp.Body, nil
}
