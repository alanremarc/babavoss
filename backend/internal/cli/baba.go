// The commands on one whole baba: close, reload, reset, undo, snapshots, rename, and avatar.
package cli

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"time"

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
		fmt.Fprintf(s.Stdout, "reloaded %s (%s, gen %d, version=%s)\n", data.BabaID, data.Skill, data.Gen, data.Version)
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
	req := contracts.ApiUndoRequest{Gen: s.SnapshotGen, HomeDir: s.homeDir}
	return change(ctx, s, "undo", req, "undo", func(data contracts.ApiUndoResponse) {
		fmt.Fprintf(s.Stdout, "put back the snapshot of gen %d in %s (%s, gen %d)\n", data.Snapshot.Gen, data.BabaID, data.Skill, data.Gen)
		if !data.Snapshot.Found {
			fmt.Fprintf(s.Stdout, "The version that wrote it (%s) could not be found. The code the baba has now (%s) accepted it.\n", shortVersion(data.Snapshot.Version), shortVersion(data.Version))
		}
		if data.UpdateFailed != "" {
			fmt.Fprintln(s.Stdout, "Runs its old code. "+data.UpdateFailed)
		}
		if data.CanUndo {
			fmt.Fprintf(s.Stdout, "the state before is kept: baba undo %s returns to it\n", data.BabaID)
		}
	})
}

func (s *session) snapshots(ctx context.Context) (int, error) {
	path := fmt.Sprintf("/__api/babas/%s/snapshots?homeDir=%s", url.PathEscape(s.BabaID), url.QueryEscape(s.homeDir))
	return ask(ctx, s, http.MethodGet, path, nil, "Failed to list the snapshots of "+s.BabaID, func(data contracts.ApiSnapshotsResponse) {
		if len(data.Snapshots) == 0 {
			fmt.Fprintf(s.Stdout, "%s has no snapshots\n", data.BabaID)
			return
		}
		for _, one := range data.Snapshots {
			fmt.Fprintln(s.Stdout, snapshotLine(one, time.Now()))
		}
		fmt.Fprintf(s.Stdout, "put one back: baba undo %s <gen>\n", data.BabaID)
	})
}

// snapshotLine says what a snapshot is of, why it was taken, and whether the version that opens it exactly is there.
func snapshotLine(one contracts.ApiSnapshot, now time.Time) string {
	why := map[contracts.SnapshotReason]string{
		contracts.SnapshotBeforeReset:   "before a reset",
		contracts.SnapshotBeforeUndo:    "before an undo",
		contracts.SnapshotBeforeVersion: "before the first write of a new version",
	}[one.Reason]
	when := one.TakenAt
	if at, err := time.Parse(time.RFC3339, one.TakenAt); err == nil {
		when = formatAge(now.Sub(at))
	}
	line := fmt.Sprintf("  gen=%d  %s  %s  version=%s", one.Gen, when, cmp.Or(why, string(one.Reason)), shortVersion(one.Version))
	if !one.Found {
		line += "  (not found now)"
	}
	return line
}

// shortVersion is a version as a person reads it.
func shortVersion(version string) string {
	return cmp.Or(version[:min(len(version), 7)], "unknown")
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
