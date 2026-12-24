// `baba list` and `baba tools`: what the voss has, and what this folder can make.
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

func (s *session) tools(ctx context.Context) (int, error) {
	path := "/__api/tools?folder=" + url.QueryEscape(s.folder)
	return ask(ctx, s, http.MethodGet, path, nil, "Failed to list tools", func(data contracts.ApiToolsResponse) {
		fmt.Fprintf(s.Stdout, "studio: http://localhost:%d/\n", s.voss.Port)
		if len(data.Tools) == 0 {
			fmt.Fprintln(s.Stdout, "  (no tools discovered)")
			return
		}
		for _, tool := range data.Tools {
			fmt.Fprintln(s.Stdout, toolLine(tool))
		}
	})
}

// toolLine says which firmware a folder can use and, in its own words, when to make a baba from it, or why it is broken.
func toolLine(tool contracts.ApiToolSummary) string {
	line := "  " + tool.Name
	if what := strings.TrimSpace(tool.Description); what != "" {
		line += " — " + what
	}
	if tool.Broken != "" {
		line += "  (broken) " + strings.Join(strings.Fields(tool.Broken), " ") + "  " + tool.Path
	}
	return line
}

func (s *session) list(ctx context.Context) (int, error) {
	path := "/__api/babas?folder=" + url.QueryEscape(s.folder)
	if s.Flags.All {
		path += "&all=1"
	}
	return ask(ctx, s, http.MethodGet, path, nil, "Failed to list babas", func(data contracts.ApiBabasResponse) {
		if notices := core.FormatNotices(data.Notices); notices != "" {
			fmt.Fprintln(s.Stdout, notices)
		}
		fmt.Fprintf(s.Stdout, "studio: http://localhost:%d/\n", s.voss.Port)
		if len(data.Babas) == 0 {
			fmt.Fprintln(s.Stdout, "  (no open babas — open one in Baba Studio or run `baba open <tool>`)")
			return
		}
		for _, p := range data.Babas {
			fmt.Fprintf(
				s.Stdout,
				"  %s  %s  [%s]  gen=%d  %s  %s\n",
				p.BabaID,
				p.Tool,
				p.Status,
				p.Gen,
				p.Route,
				p.StudioURL,
			)
			for _, line := range describeBaba(p, s.folder, time.Now()) {
				fmt.Fprintf(s.Stdout, "      %s\n", line)
			}
		}
	})
}

// describeBaba says what a list row cannot: what the baba is called, who changed it last, and what folder other than here it points at, and
// what keeps it from running.
func describeBaba(p contracts.ApiBabaSummary, here string, now time.Time) []string {
	parts := make([]string, 0, 3)
	if p.Name != "" {
		parts = append(parts, p.Name)
	}
	parts = append(parts, "at "+p.Address)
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
	lines := []string{strings.Join(parts, "  ")}
	if p.Folder != here {
		lines = append(lines, "in "+p.Folder)
	}
	if p.RunsElsewhere {
		lines = append(lines, "runs in another voss on this computer")
	}
	if p.Waits != "" {
		lines = append(lines, waitsLine(p.Waits))
	}
	return lines
}

func waitsLine(why string) string { return "Waits. " + why }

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
