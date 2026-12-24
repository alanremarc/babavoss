// The HTTP client of the command, and how it finds or starts the daemon of this machine.
package cli

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const (
	pingTimeout  = 2 * time.Second
	spawnTimeout = 15 * time.Second
	pollInterval = 40 * time.Millisecond
)

type client struct {
	base  string
	token string
	http  *http.Client
}

func (a *app) isRemote() bool { return a.in.has("host") }

func normalizeHost(host string) string {
	if !strings.Contains(host, "://") {
		host = "http://" + host
	}
	return strings.TrimRight(host, "/")
}

// connect returns a client for the host the command names, or for the daemon here, which it starts when none runs.
func (a *app) connect(ctx context.Context) (*client, error) {
	if a.client != nil {
		return a.client, nil
	}
	if !a.isRemote() {
		found, err := a.findDaemon(ctx)
		if err == nil && found == nil {
			found, err = a.startDaemon(ctx)
		}
		a.client = found
		return found, err
	}

	base := normalizeHost(a.in.flag("host"))
	parsed, err := url.Parse(base)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Host == "" || parsed.User != nil {
		return nil, errors.New("--host must be http(s)://<host>")
	}
	a.client = &client{base: base, token: a.givenToken(), http: &http.Client{}}
	if a.client.token == "" && a.deps.Config != nil {
		// The daemon of this machine, by its address: its own token fits.
		info, err := a.deps.Config.LoadRunInfo(ctx)
		if err == nil && info != nil && parsed.Port() == strconv.Itoa(info.Port) && isLoopback(parsed.Hostname()) {
			a.client.token = info.Token
		}
	}
	return a.client, nil
}

func (a *app) givenToken() string {
	if a.in.has("token") {
		return a.in.flag("token")
	}
	return a.deps.Env("BABAVOSS_TOKEN")
}

func isLoopback(host string) bool {
	ip := net.ParseIP(host)
	return strings.EqualFold(host, "localhost") || (ip != nil && ip.IsLoopback())
}

// findDaemon returns nil when no daemon answers where the last one said it was.
func (a *app) findDaemon(ctx context.Context) (*client, error) {
	if a.deps.Config == nil {
		return nil, nil
	}
	info, err := a.deps.Config.LoadRunInfo(ctx)
	if err != nil {
		return nil, err
	}
	if info == nil || info.Port == 0 {
		return nil, nil
	}
	token := info.Token
	if token == "" || a.in.has("token") {
		token = a.givenToken()
	}
	found := &client{base: "http://127.0.0.1:" + strconv.Itoa(info.Port), token: token, http: &http.Client{}}
	ctx, cancel := context.WithTimeout(ctx, pingTimeout)
	defer cancel()
	var ping ports.PingResponse
	// Another program can have the port by now, so the answer must be the one of that daemon.
	if found.get(ctx, "/__api/ping", nil, &ping) != nil || !ping.OK || (info.PID != 0 && ping.PID != info.PID) {
		return nil, nil
	}
	return found, nil
}

func (a *app) startDaemon(ctx context.Context) (*client, error) {
	if a.deps.SpawnDaemon == nil || a.deps.Config == nil {
		return nil, errors.New("babavoss is not running: start it with 'babavoss serve'")
	}
	if err := a.deps.SpawnDaemon(ctx); err != nil {
		return nil, fmt.Errorf("the daemon did not start: %w", err)
	}
	ctx, cancel := context.WithTimeout(ctx, spawnTimeout)
	defer cancel()
	for {
		if found, err := a.findDaemon(ctx); err != nil || found != nil {
			return found, err
		}
		select {
		case <-ctx.Done():
			return nil, errors.New("the daemon was started but does not answer: see run/babavoss.log in its data directory")
		case <-time.After(pollInterval):
		}
	}
}

func (c *client) request(ctx context.Context, method, path string, query url.Values, body any) (*http.Request, error) {
	var content io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		content = bytes.NewReader(raw)
	}
	address := c.base + path
	if len(query) > 0 {
		address += "?" + query.Encode()
	}
	request, err := http.NewRequestWithContext(ctx, method, address, content)
	if err != nil {
		return nil, err
	}
	request.Header.Set("Accept", "application/json")
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if c.token != "" {
		request.Header.Set("Authorization", "Bearer "+c.token)
	}
	return request, nil
}

// send returns the status and body of an answer, whatever the status is.
func (c *client) send(ctx context.Context, method, path string, query url.Values, body any) (int, []byte, error) {
	request, err := c.request(ctx, method, path, query, body)
	if err != nil {
		return 0, nil, err
	}
	answer, err := c.http.Do(request)
	if err != nil {
		return 0, nil, c.unreachable(err)
	}
	defer answer.Body.Close()
	raw, err := io.ReadAll(answer.Body)
	return answer.StatusCode, raw, err
}

func (c *client) unreachable(err error) error {
	if inner, ok := errors.AsType[*url.Error](err); ok {
		err = inner.Err // the address is said once
	}
	return fmt.Errorf("%s does not answer: %w", c.base, err)
}

// opensFreely reports whether a browser gets the pages of the host without a token.
func (c *client) opensFreely(ctx context.Context) bool {
	open := &client{base: c.base, http: c.http}
	status, _, err := open.send(ctx, http.MethodGet, "/", nil, nil)
	return err == nil && status != http.StatusUnauthorized
}

// call sends a request that has one good answer, and reads it into a value.
func (c *client) call(ctx context.Context, method, path string, query url.Values, body, into any) error {
	raw, err := c.raw(ctx, method, path, query, body)
	if err != nil || into == nil {
		return err
	}
	if err := json.Unmarshal(raw, into); err != nil {
		return fmt.Errorf("%s gave an answer that is not Baba Voss's: %w", c.base, err)
	}
	return nil
}

func (c *client) raw(ctx context.Context, method, path string, query url.Values, body any) ([]byte, error) {
	status, raw, err := c.send(ctx, method, path, query, body)
	if err != nil {
		return nil, err
	}
	if status < 200 || status > 299 {
		return nil, answerError(status, raw)
	}
	return raw, nil
}

func (c *client) get(ctx context.Context, path string, query url.Values, into any) error {
	return c.call(ctx, http.MethodGet, path, query, nil, into)
}

func answerError(status int, raw []byte) error {
	var failure ports.ErrorResponse
	if json.Unmarshal(raw, &failure) == nil && failure.Code != "" {
		return domain.NewError(failure.Code, "%s", failure.Message)
	}
	return fmt.Errorf("the host answered with status %d", status)
}

// stream reads the events of an SSE answer until handle says it is done or the stream ends.
func (c *client) stream(ctx context.Context, path string, query url.Values, handle func(kind string, data []byte) (done bool, err error)) error {
	request, err := c.request(ctx, http.MethodGet, path, query, nil)
	if err != nil {
		return err
	}
	request.Header.Set("Accept", "text/event-stream")
	answer, err := c.http.Do(request)
	if err != nil {
		return c.unreachable(err)
	}
	defer answer.Body.Close()
	if answer.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(answer.Body)
		return answerError(answer.StatusCode, raw)
	}
	lines := bufio.NewReader(answer.Body)
	kind := ""
	var data []byte
	for {
		line, err := lines.ReadString('\n')
		if err != nil {
			if ctx.Err() != nil {
				return ctx.Err()
			}
			return errors.New("the stream ended: the session is gone or the daemon stopped")
		}
		line = strings.TrimRight(line, "\r\n")
		field, value, _ := strings.Cut(line, ":")
		value = strings.TrimPrefix(value, " ")
		switch {
		case line == "":
			if kind != "" {
				if done, err := handle(kind, data); done || err != nil {
					return err
				}
			}
			kind, data = "", nil
		case field == "event":
			kind = value
		case field == "data":
			if data != nil {
				data = append(data, '\n')
			}
			data = append(data, value...)
		}
	}
}
