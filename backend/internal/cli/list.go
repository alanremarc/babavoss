// `baba list` and `baba skills`: what the home has.
package cli

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func (s *session) skills(ctx context.Context) (int, error) {
	path := "/__api/skills?homeDir=" + url.QueryEscape(s.homeDir)
	return ask(ctx, s, http.MethodGet, path, nil, "Failed to list skills", func(data contracts.ApiSkillsResponse) {
		fmt.Fprintf(s.Stdout, "studio: http://localhost:%d/\n", s.voss.Port)
		if len(data.Skills) == 0 {
			fmt.Fprintln(s.Stdout, "  (no skills discovered)")
			return
		}
		for _, skill := range data.Skills {
			kind := "script"
			if skill.HasUI {
				kind = "visual"
			}
			note := ""
			if skill.BundleSha256 == "" {
				note = "  not built"
			}
			fmt.Fprintf(s.Stdout, "  %s  %s  paths=[%s]%s\n", skill.Name, kind, strings.Join(declaredWords(skill.Paths), ","), note)
		}
	})
}

// declaredWords lists which kinds of paths a blueprint declares.
func declaredWords(paths contracts.DeclaredPaths) []string {
	words := make([]string, 0, 3)
	for _, kind := range []struct {
		word  string
		globs []string
	}{{"read", paths.Read}, {"write", paths.Write}, {"watch", paths.Watch}} {
		if len(kind.globs) > 0 {
			words = append(words, kind.word)
		}
	}
	return words
}

func (s *session) list(ctx context.Context) (int, error) {
	path := "/__api/babas?homeDir=" + url.QueryEscape(s.homeDir)
	if s.Flags.All {
		path += "&all=1"
	}
	return ask(ctx, s, http.MethodGet, path, nil, "Failed to list babas", func(data contracts.ApiBabasResponse) {
		if notices := core.FormatNotices(data.Notices); notices != "" {
			fmt.Fprintln(s.Stdout, notices)
		}
		fmt.Fprintf(s.Stdout, "studio: http://localhost:%d/\n", s.voss.Port)
		if len(data.Babas) == 0 {
			fmt.Fprintln(s.Stdout, "  (no open babas — open one in Baba Studio or run `baba open <skill>`)")
			return
		}
		for _, p := range data.Babas {
			fmt.Fprintf(
				s.Stdout,
				"  %s  %s  [%s]  gen=%d  %s  %s\n",
				p.BabaID,
				p.Skill,
				p.Status,
				p.Gen,
				p.Route,
				p.StudioURL,
			)
			for _, line := range describeBaba(p, time.Now()) {
				fmt.Fprintf(s.Stdout, "      %s\n", line)
			}
		}
	})
}

// describeBaba says what a list row cannot: what the baba is called, who changed it last, and what keeps it from running or updating.
func describeBaba(p contracts.ApiBabaSummary, now time.Time) []string {
	parts := make([]string, 0, 3)
	if p.Name != "" {
		parts = append(parts, p.Name)
	}
	if p.Address != "" {
		parts = append(parts, "at "+p.Address)
	}
	if p.Title != "" {
		parts = append(parts, strconv.Quote(p.Title))
	}
	if c := p.Change; c != nil {
		change := fmt.Sprintf("last change: %s by %s", c.Action, c.By)
		if at, err := time.Parse(time.RFC3339, c.At); err == nil {
			change += ", " + formatAge(now.Sub(at))
		}
		if summary := strings.Join(strings.Fields(c.Summary), " "); summary != "" {
			change += " (" + summary + ")"
		}
		parts = append(parts, change)
	}
	lines := make([]string, 0, 3)
	if len(parts) > 0 {
		lines = append(lines, strings.Join(parts, "  "))
	}
	if p.RunsElsewhere {
		lines = append(lines, "runs in another voss on this computer")
	}
	if p.UpdateFailed != "" {
		lines = append(lines, "Runs its old code. "+p.UpdateFailed)
	}
	return lines
}

func formatAge(age time.Duration) string {
	switch {
	case age < time.Minute:
		return "just now"
	case age < time.Hour:
		return fmt.Sprintf("%dm ago", int(age.Minutes()))
	case age < 48*time.Hour:
		return fmt.Sprintf("%dh ago", int(age.Hours()))
	default:
		return fmt.Sprintf("%dd ago", int(age.Hours()/24))
	}
}
