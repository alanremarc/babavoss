// Bounded commands for Git, GitHub and the programs of a project.
package local

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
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

func githubSnapshot(ctx context.Context, s domain.Source, input json.RawMessage) (json.RawMessage, error) {
	path := s.Endpoint
	if strings.Contains(path, "{id}") {
		var arg struct{ ID uint64 }
		if json.Unmarshal(input, &arg) != nil || arg.ID == 0 || arg.ID > 1<<53-1 {
			return nil, domain.ErrInvalidInput
		}
		path = strings.ReplaceAll(path, "{id}", strconv.FormatUint(arg.ID, 10))
	}
	cmd := exec.CommandContext(ctx, "gh", "api", "--hostname", "github.com", "--method", "GET", "repos/"+s.Repo+path)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	data, err := bounded(stdout, 5<<20)
	if err != nil {
		stdout.Close()
	}
	wait := cmd.Wait()
	if err != nil {
		return nil, err
	}
	if wait != nil || !json.Valid(data) {
		return nil, domain.ErrSourceUnavailable
	}
	return data, nil
}

// commandResult runs a declared program in the project. Its input arrives on standard input, never as an argument.
func commandResult(ctx context.Context, root string, run []string, input json.RawMessage) (json.RawMessage, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, run[0], run[1:]...)
	cmd.Dir = root
	cmd.Stdin = bytes.NewReader(input)
	// A program that leaves a child behind must not hold the call open.
	cmd.WaitDelay = time.Second
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	data, err := bounded(stdout, 5<<20)
	if err != nil {
		cancel()
	}
	wait := cmd.Wait()
	if err != nil {
		return nil, err
	}
	if wait != nil || !json.Valid(data) {
		return nil, domain.ErrSourceUnavailable
	}
	return data, nil
}
