// How a command asks the voss over HTTP, and prints an answer as JSON.
package cli

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

var apiClient = &http.Client{Timeout: 60 * time.Second}

// apiRequest sends one request to a voss and returns the status and body of its answer.
func apiRequest(
	ctx context.Context,
	info *contracts.VossInfo,
	method string,
	path string,
	body any,
) (int, []byte, error) {
	var reqBody io.Reader
	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return 0, nil, err
		}
		reqBody = bytes.NewReader(encoded)
	}

	reqURL := fmt.Sprintf("http://127.0.0.1:%d%s", info.Port, path)
	req, err := http.NewRequestWithContext(ctx, method, reqURL, reqBody)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Authorization", "Bearer "+info.Token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	res, err := apiClient.Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer res.Body.Close()

	raw, err := io.ReadAll(res.Body)
	if err != nil {
		return res.StatusCode, nil, err
	}
	return res.StatusCode, raw, nil
}

// apiError is the message of an error answer, or "".
func apiError(raw []byte) string {
	var answer struct {
		Error contracts.HostErrorShape `json:"error"`
	}
	if json.Unmarshal(raw, &answer) != nil {
		return ""
	}
	return answer.Error.Message
}

// failedRequest is an answer other than 200. It reads as what the voss said.
type failedRequest struct {
	status  int
	message string
}

func (e failedRequest) Error() string { return e.message }

// fetch asks the voss of a session. failure is what to say when the voss refuses without a reason.
func fetch[T any](ctx context.Context, s *session, method, path string, body any, failure string) (T, []byte, error) {
	var data T
	status, raw, err := apiRequest(ctx, s.voss, method, path, body)
	if err != nil {
		return data, nil, err
	}
	if status != http.StatusOK {
		return data, nil, failedRequest{status: status, message: cmp.Or(apiError(raw), failure)}
	}
	return data, raw, json.Unmarshal(raw, &data)
}

// ask is fetch for a command that prints the answer: as JSON when the person wants that, or else through show.
func ask[T any](ctx context.Context, s *session, method, path string, body any, failure string, show func(T)) (int, error) {
	data, raw, err := fetch[T](ctx, s, method, path, body, failure)
	if err != nil {
		return 1, err
	}
	if s.Flags.JSON {
		return 0, writeIndentedRawJSON(s.Stdout, raw)
	}
	show(data)
	return 0, nil
}

func writeJSON(w io.Writer, v any) error {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		return err
	}
	_, err := w.Write(buf.Bytes())
	return err
}

func writeIndentedRawJSON(w io.Writer, raw []byte) error {
	var buf bytes.Buffer
	if err := json.Indent(&buf, bytes.TrimSpace(raw), "", "  "); err != nil {
		return err
	}
	buf.WriteByte('\n')
	_, err := w.Write(buf.Bytes())
	return err
}
