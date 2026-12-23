// The commands that read a baba and act on it: a view, an action, and several steps with -e.
package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func (s *session) view(ctx context.Context) (int, error) {
	req := contracts.ApiViewRequest{BabaID: s.BabaID, Route: s.Route, Full: s.Flags.Full, HomeDir: s.homeDir}
	code, err := ask(ctx, s, http.MethodPost, "/__api/view", req, "Failed to read "+s.BabaID, func(data contracts.ApiViewResponse) {
		label := fmt.Sprintf("%s (%s)", data.Skill, data.BabaID)
		fmt.Fprintln(s.Stdout, core.FormatViewRead(label, data.Result, data.Notices))
		for _, call := range data.Waiting {
			fmt.Fprintf(s.Stdout, "waiting: %s\n", core.FormatHeldCall(call))
		}
	})
	if failed := (failedRequest{}); errors.As(err, &failed) && failed.status == http.StatusAccepted {
		return exitWaiting, err
	}
	return code, err
}

// fetchOutcome asks for something that acts. A refusal, a conflict, and a wait are answers here, not errors.
func fetchOutcome[T any](ctx context.Context, s *session, path string, body any) (T, []byte, error) {
	var data T
	status, raw, err := apiRequest(ctx, s.voss, http.MethodPost, path, body)
	if err != nil {
		return data, nil, err
	}
	switch status {
	case http.StatusOK, http.StatusAccepted, http.StatusConflict, http.StatusUnprocessableEntity:
	default:
		if message := apiError(raw); message != "" {
			return data, nil, errors.New(message)
		}
	}
	return data, raw, json.Unmarshal(raw, &data)
}

func (s *session) act(ctx context.Context) (int, error) {
	if s.Flags.Gen == nil {
		return 1, fmt.Errorf("Missing --gen <N> for mutating action %q", s.BabaID+" "+s.Action)
	}
	data, raw, err := fetchOutcome[contracts.ApiActResponse](ctx, s, "/__api/act", contracts.ApiActRequest{
		BabaID:  s.BabaID,
		Action:  s.Action,
		Payload: s.Payload,
		Gen:     *s.Flags.Gen,
		Route:   s.Route,
		HomeDir: s.homeDir,
	})
	if err != nil {
		return 1, err
	}
	code := actExitCode(data)
	if s.Flags.JSON {
		return code, writeIndentedRawJSON(s.Stdout, raw)
	}
	fmt.Fprintln(s.Stdout, formatActOutcome(data))
	return code, nil
}

func actExitCode(res contracts.ApiActResponse) int {
	switch {
	case res.OK:
		return 0
	case res.Status == http.StatusConflict:
		return 3
	case res.Status == http.StatusAccepted:
		return exitWaiting
	default:
		return 2
	}
}

func formatActOutcome(res contracts.ApiActResponse) string {
	noticeLine := core.FormatNotices(res.Notices)
	prefix := ""
	if noticeLine != "" {
		prefix = noticeLine + "\n"
	}
	label := fmt.Sprintf("%s (%s)", res.Skill, res.BabaID)

	if res.OK {
		quietPart := ""
		if res.Quiet {
			quietPart = ", quiet"
		}
		summaryPart := ""
		if res.Summary != "" {
			summaryPart = " — " + res.Summary
		}
		header := fmt.Sprintf("200 OK %s (gen %d%s)%s", label, res.Gen, quietPart, summaryPart)
		viewText := ""
		if res.View != nil {
			viewText = "\n" + core.FormatViewRead(label, *res.View, nil)
		}
		return prefix + header + viewText
	}

	if res.Status == http.StatusAccepted && res.Waiting != nil {
		return fmt.Sprintf(
			"%s202 Waiting %s (gen %d): %s\n  do not repeat the act: it continues once they answer, and your next baba command reports how it ended",
			prefix, label, res.Gen, core.FormatHeldCall(*res.Waiting),
		)
	}

	if res.Status == 422 {
		return fmt.Sprintf("%s422 Refused %s (gen %d): %s", prefix, label, res.Gen, res.Reason) + journalInviteLine(res)
	}

	lines := []string{
		fmt.Sprintf("%s409 Conflict %s: expected gen %d, current gen %d", prefix, label, res.ExpectedGen, res.CurrentGen),
	}
	if res.Diff != nil && !res.Diff.Empty {
		lines = append(lines, core.FormatViewDiff(label, res.ExpectedGen, res.CurrentGen, *res.Diff))
	} else if res.ConflictView != nil {
		lines = append(lines, core.FormatView(label, res.CurrentGen, *res.ConflictView))
	}

	return strings.Join(lines, "\n") + journalInviteLine(res)
}

// journalInviteLine asks for testimony on the outcome that completed a friction streak, and only then.
func journalInviteLine(res contracts.ApiActResponse) string {
	if !res.JournalInvite {
		return ""
	}
	return fmt.Sprintf(
		"\nThis keeps happening. If the skill misled you, tell its author in one line: baba %s journal \"<what you expected, what happened>\"",
		res.BabaID,
	)
}

func (s *session) batch(ctx context.Context) (int, error) {
	data, raw, err := fetchOutcome[contracts.ApiBatchResponse](ctx, s, "/__api/batch", contracts.ApiBatchRequest{
		StartGen: s.Flags.Gen,
		HomeDir:  s.homeDir,
		Steps:    s.Steps,
	})
	if err != nil {
		return 1, err
	}
	exitCode := batchExitCode(data)
	if s.Flags.JSON {
		return exitCode, writeIndentedRawJSON(s.Stdout, raw)
	}

	if noticeText := core.FormatNotices(data.Notices); noticeText != "" {
		fmt.Fprintln(s.Stdout, noticeText)
	}
	for _, r := range data.Results {
		if r.Step.Kind == "view" && r.View != nil {
			fmt.Fprintf(s.Stdout, "[step %d] %s\n", r.Index+1, core.FormatViewRead(r.Step.BabaID, *r.View, nil))
		} else if r.Act != nil {
			fmt.Fprintf(s.Stdout, "[step %d] %s\n", r.Index+1, formatActOutcome(*r.Act))
		} else if r.Error != nil {
			fmt.Fprintf(s.Stdout, "[step %d] error (%s): %s\n", r.Index+1, r.Error.Code, r.Error.Message)
		}
	}

	return exitCode, nil
}

func batchExitCode(data contracts.ApiBatchResponse) int {
	if data.OK {
		return 0
	}
	for _, r := range data.Results {
		if r.Status == 409 || (r.Act != nil && !r.Act.OK && r.Act.Status == 409) {
			return 3
		}
		if r.Status == http.StatusAccepted {
			return exitWaiting
		}
	}
	return 2
}
