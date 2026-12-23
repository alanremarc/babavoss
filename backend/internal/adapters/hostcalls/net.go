// host.net: one HTTP request, without following redirects.
package hostcalls

import (
	"context"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

const defaultNetTimeout = 30 * time.Second

func (r *Runner) request(ctx context.Context, params netWireParams) (contracts.NetResult, error) {
	timeout := defaultNetTimeout
	if params.TimeoutMs > 0 {
		timeout = time.Duration(params.TimeoutMs) * time.Millisecond
	}

	reqCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	method := strings.TrimSpace(params.Method)
	if method == "" {
		method = http.MethodGet
	}

	var bodyReader io.Reader
	if params.Body != nil {
		bodyReader = strings.NewReader(*params.Body)
	}

	req, err := http.NewRequestWithContext(reqCtx, method, params.URL, bodyReader)
	if err != nil {
		return contracts.NetResult{}, err
	}
	for k, v := range params.Headers {
		req.Header.Set(k, v)
	}

	resp, err := r.httpClient.Do(req)
	if err != nil {
		return contracts.NetResult{}, err
	}
	defer resp.Body.Close()

	bodyBytes, err := io.ReadAll(resp.Body)
	if err != nil {
		return contracts.NetResult{}, err
	}

	headers := make(map[string]string, len(resp.Header))
	for k, vals := range resp.Header {
		headers[strings.ToLower(k)] = strings.Join(vals, ", ")
	}

	return contracts.NetResult{
		Status:  resp.StatusCode,
		Headers: headers,
		Body:    string(bodyBytes),
	}, nil
}
