// Fixed read operations for GitHub and an explicit, project-bound T3 handoff.
package local

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

func command(ctx context.Context, root, exe, in string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, exe, args...)
	cmd.Dir = root
	cmd.Stdin = strings.NewReader(in)
	b, e := cmd.Output()
	if e != nil {
		if errors.Is(e, exec.ErrNotFound) {
			return nil, fmt.Errorf("%s is not installed", exe)
		}
		if ctx.Err() != nil {
			return nil, fmt.Errorf("%s timed out", exe)
		}
		return nil, fmt.Errorf("%s request failed. Check access and connection", exe)
	}
	return b, nil
}

func (a *Apps) gh(ctx context.Context, suffix string) (any, error) {
	b, e := command(ctx, a.Root, "gh", "", "api", "--hostname", "github.com", "--method", "GET", "repos/alanremarc/babavoss"+suffix)
	if e != nil {
		return nil, e
	}
	if !json.Valid(b) {
		return nil, errors.New("invalid GitHub response")
	}
	return json.RawMessage(b), nil
}

type T3 struct{ Root string }

func (t T3) list(ctx context.Context) ([]domain.Thread, error) {
	raw, e := command(ctx, t.Root, "t3", "", "thread", "list", "--project", ".", "--json")
	if e != nil {
		return nil, e
	}
	var out []domain.Thread
	e = json.Unmarshal(raw, &out)
	return out, e
}

func (t T3) Threads(ctx context.Context) ([]domain.Thread, error) { return t.list(ctx) }

func (t T3) Send(ctx context.Context, id, msg string) (string, error) {
	args := []string{"thread", "start", ".", "-", "--json"}
	if id != "" {
		entries, err := t.list(ctx)
		if err != nil {
			return "", err
		}
		found := false
		for _, v := range entries {
			if v.ID == id {
				found = true
				break
			}
		}
		if !found {
			return "", errors.New("thread outside this project")
		}
		args = []string{"thread", "send", id, "-", "--json"}
	}
	raw, e := command(ctx, t.Root, "t3", msg, args...)
	if e != nil {
		return "", fmt.Errorf("%w. Verify delivery before retrying", e)
	}
	if id != "" {
		return id, nil
	}
	var result domain.Thread
	if json.Unmarshal(raw, &result) != nil || result.ID == "" {
		return "", errors.New("check T3 before retrying. No thread ID returned")
	}
	return result.ID, nil
}
