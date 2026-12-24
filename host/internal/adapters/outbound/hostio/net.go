// host.net: one HTTP request.
package hostio

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

const netTimeout = 30 * time.Second

func (e *Executor) request(ctx context.Context, params domain.NetParams) (domain.NetResult, error) {
	none := domain.NetResult{}
	target, err := url.Parse(params.URL)
	if err != nil || (target.Scheme != "http" && target.Scheme != "https") || target.Host == "" {
		return none, domain.NewError(domain.E_INVALID, "host.net needs an http:// or https:// URL")
	}
	limited, cancel := context.WithTimeout(ctx, netTimeout)
	defer cancel()

	var body io.Reader
	if params.Body != nil {
		body = strings.NewReader(*params.Body)
	}
	method := strings.ToUpper(strings.TrimSpace(params.Method)) // empty is GET
	req, err := http.NewRequestWithContext(limited, method, params.URL, body)
	if err != nil {
		return none, domain.NewError(domain.E_INVALID, "%v", err)
	}
	for name, value := range params.Headers {
		if strings.EqualFold(name, "Host") {
			req.Host = value
		}
		req.Header.Set(name, value)
	}

	result, err := e.send(req)
	if err != nil && ctx.Err() == nil && errors.Is(err, context.DeadlineExceeded) {
		return none, domain.NewError(domain.E_TIMEOUT, "%s did not answer within %s", target.Host, netTimeout)
	}
	return result, err
}

func (e *Executor) send(req *http.Request) (domain.NetResult, error) {
	resp, err := e.httpClient.Do(req)
	if err != nil {
		return domain.NetResult{}, err
	}
	defer resp.Body.Close()
	body, err := readUpTo(resp.Body, e.maxPayload, "the answer of "+req.URL.Host)
	if err != nil {
		return domain.NetResult{}, err
	}
	headers := make(map[string]string, len(resp.Header))
	for name, values := range resp.Header {
		headers[strings.ToLower(name)] = strings.Join(values, ", ")
	}
	return domain.NetResult{Status: resp.StatusCode, Headers: headers, Body: string(body)}, nil
}
