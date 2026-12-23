// The commands on one whole baba: close, reload, reset, undo, rename, and avatar.
package cli

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// change asks for one change of the baba the command names. verb is the last part of the address, and failure what
// could not be done to it.
func change[T any](ctx context.Context, s *session, verb string, body any, failure string, show func(T)) (int, error) {
	path := fmt.Sprintf("/__api/babas/%s/%s", url.PathEscape(s.BabaID), verb)
	return ask(ctx, s, http.MethodPost, path, body, "Failed to "+failure+" "+s.BabaID, show)
}

func (s *session) closeBaba(ctx context.Context) (int, error) {
	return change(ctx, s, "close", contracts.ApiHomeRequest{HomeDir: s.homeDir}, "close", func(data contracts.ApiCloseBabaResponse) {
		fmt.Fprintf(s.Stdout, "closed %s (gen %d, saved=%t)\n", data.BabaID, data.Gen, data.Saved)
	})
}

func (s *session) reload(ctx context.Context) (int, error) {
	return change(ctx, s, "reload", contracts.ApiHomeRequest{HomeDir: s.homeDir}, "reload", func(data contracts.ApiReloadBabaResponse) {
		fmt.Fprintf(s.Stdout, "reloaded %s (%s, gen %d, sha=%s)\n", data.BabaID, data.Skill, data.Gen, data.BundleSha256)
		if data.UpdateFailed != "" {
			fmt.Fprintln(s.Stdout, "Runs its old code. "+data.UpdateFailed)
		}
	})
}

func (s *session) reset(ctx context.Context) (int, error) {
	return change(ctx, s, "reset", contracts.ApiHomeRequest{HomeDir: s.homeDir}, "reset", func(data contracts.ApiResetBabaResponse) {
		fmt.Fprintf(s.Stdout, "reset %s (%s, gen %d)\n", data.BabaID, data.Skill, data.Gen)
		if data.CanUndo {
			fmt.Fprintf(s.Stdout, "undo: baba undo %s\n", data.BabaID)
		}
	})
}

func (s *session) undo(ctx context.Context) (int, error) {
	return change(ctx, s, "undo", contracts.ApiHomeRequest{HomeDir: s.homeDir}, "undo the reset of", func(data contracts.ApiUndoResetResponse) {
		fmt.Fprintf(s.Stdout, "undid the reset of %s (%s, gen %d)\n", data.BabaID, data.Skill, data.Gen)
		if data.CanUndo {
			fmt.Fprintf(s.Stdout, "work done since the reset is kept: baba undo %s returns to it\n", data.BabaID)
		}
	})
}

func (s *session) rename(ctx context.Context) (int, error) {
	req := contracts.ApiRenameBabaRequest{Name: s.Text, HomeDir: s.homeDir}
	return change(ctx, s, "rename", req, "rename", func(data contracts.ApiRenameBabaResponse) {
		fmt.Fprintf(s.Stdout, "renamed %s to %q\n", data.BabaID, data.Name)
	})
}

func (s *session) avatar(ctx context.Context) (int, error) {
	req := contracts.ApiAvatarBabaRequest{HomeDir: s.homeDir}
	if s.Text != "" {
		svg, err := os.ReadFile(s.Text)
		if err != nil {
			return 1, err
		}
		if req.SVG = string(svg); strings.TrimSpace(req.SVG) == "" {
			return 1, fmt.Errorf("%s is empty", s.Text)
		}
	}
	return change(ctx, s, "avatar", req, "change the avatar of", func(data contracts.ApiAvatarBabaResponse) {
		fmt.Fprintf(s.Stdout, "%s (%s) has a new avatar\n", data.Name, data.BabaID)
		if data.Problem != "" {
			fmt.Fprintln(s.Stdout, "note:", data.Problem)
		}
	})
}
