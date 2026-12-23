// `baba journal` and `baba diagnose`: what went wrong, in the words of agents and from the audit log.
package cli

import (
	"cmp"
	"context"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func (s *session) diagnose(ctx context.Context) (int, error) {
	path := "/__api/diagnose"
	if s.BabaID != "" {
		path += "?babaId=" + url.QueryEscape(s.BabaID)
	}
	return ask(ctx, s, http.MethodGet, path, nil, "Failed to run diagnostics", func(data contracts.ApiDiagnoseResponse) {
		fmt.Fprintf(s.Stdout, "scope: %s\n", cmp.Or(data.BabaID, "all babas"))
		fmt.Fprintln(s.Stdout, core.FormatDiagnosticReport(data.Report))
	})
}

// agentSession names the agent session running this command, so a journal entry can be traced to its transcript.
func agentSession(getenv func(string) string) string {
	for _, harness := range [][2]string{
		{"claude", "CLAUDE_CODE_SESSION_ID"},
		{"codex", "CODEX_THREAD_ID"},
		{"t3", "T3CODE_THREAD_ID"},
	} {
		if id := strings.TrimSpace(getenv(harness[1])); id != "" {
			return harness[0] + ":" + id
		}
	}
	return ""
}

func (s *session) readJournal(ctx context.Context) (int, error) {
	q := url.Values{"homeDir": {s.homeDir}}
	if s.BabaID != "" {
		q.Set("target", s.BabaID)
	}
	return ask(ctx, s, http.MethodGet, "/__api/journal?"+q.Encode(), nil, "Failed to read the journal", func(data contracts.ApiJournalResponse) {
		fmt.Fprintf(s.Stdout, "journal: %s\n", data.File)
		fmt.Fprintln(s.Stdout, core.FormatJournal(data.Entries))
	})
}

func (s *session) writeJournal(ctx context.Context) (int, error) {
	req := contracts.ApiJournalWriteRequest{Target: s.BabaID, Text: s.Text, HomeDir: s.homeDir, Session: agentSession(os.Getenv)}
	return ask(ctx, s, http.MethodPost, "/__api/journal", req, "Failed to write the journal entry", func(data contracts.ApiJournalWriteResponse) {
		anchor := ""
		if data.Entry.After != nil {
			anchor = " (after " + core.FormatJournalAnchor(*data.Entry.After) + ")"
		}
		fmt.Fprintf(s.Stdout, "journaled for %s%s -> %s\n", data.Entry.Skill, anchor, data.File)
	})
}
