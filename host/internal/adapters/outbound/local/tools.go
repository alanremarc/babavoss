// Bounded read commands for Git and GitHub.
package local

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"time"
)

func command(ctx context.Context, root, exe string, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, exe, args...)
	cmd.Dir = root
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
	b, e := command(ctx, a.Root, "gh", "api", "--hostname", "github.com", "--method", "GET", "repos/alanremarc/babavoss"+suffix)
	if e != nil {
		return nil, e
	}
	if !json.Valid(b) {
		return nil, errors.New("invalid GitHub response")
	}
	return json.RawMessage(b), nil
}
