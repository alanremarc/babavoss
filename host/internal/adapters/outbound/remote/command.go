// Carries the words of a command line to the Voss of another machine and brings back what it printed.
package remote

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// Command runs a command at the instance behind `origin`, which decides who may ask and what the words mean.
func Command(ctx context.Context, origin url.URL, words []string, w io.Writer) error {
	if words == nil {
		words = []string{}
	}
	body, err := json.Marshal(words)
	if err != nil {
		return err
	}
	// Longer than the longest run of a tool, so the answer of a slow one still arrives.
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "POST", origin.String()+"/_/command", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Voss", "1")
	// The words go to the machine that was named and no further, so a redirect is an answer and not a way on.
	client := *http.DefaultClient
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, err := client.Do(req)
	if err != nil {
		// Only a machine that was never reached has started nothing for sure.
		if dial, ok := errors.AsType[*net.OpError](err); ok && dial.Op == "dial" {
			return fmt.Errorf("No Voss answers at %s. It needs voss tailnet on there, and Tailscale connected on both machines.", origin.String())
		}
		return fmt.Errorf("No answer came from %s, so the outcome is unknown.", origin.String())
	}
	defer res.Body.Close()
	// The largest answer of a tool is 6 MB. Written as one text inside the answer, a sign of it can take six bytes.
	const most = 40 << 20
	said, err := io.ReadAll(io.LimitReader(res.Body, most+1))
	if err != nil {
		return fmt.Errorf("The answer of %s broke off, so the outcome is unknown.", origin.String())
	}
	if len(said) > most {
		return fmt.Errorf("The answer of %s is too large to bring here. The command ran there.", origin.String())
	}
	switch res.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound, http.StatusMethodNotAllowed:
		return fmt.Errorf("The Voss at %s takes no commands from other machines yet. Update it.", origin.String())
	default:
		return fmt.Errorf("%s refused: %s", origin.String(), strings.TrimSpace(string(said)))
	}
	var answer struct{ Output, Error string }
	if err := json.Unmarshal(said, &answer); err != nil {
		return fmt.Errorf("%s gave an answer that is none of Voss.", origin.String())
	}
	if _, err := io.WriteString(w, answer.Output); err != nil {
		return err
	}
	if answer.Error != "" {
		return errors.New(answer.Error)
	}
	return nil
}
