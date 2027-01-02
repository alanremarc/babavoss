// Read a small T3 Code database: one project's days, failures and patterns, and nothing about the others.
package local

import (
	"encoding/json"
	"errors"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/ncruces/go-sqlite3/driver"
)

const threadTables = `
CREATE TABLE projection_projects(project_id TEXT, workspace_root TEXT);
CREATE TABLE orchestration_v2_projection_threads(thread_id TEXT, project_id TEXT, title TEXT, default_provider TEXT, deleted_at TEXT);
CREATE TABLE orchestration_v2_projection_runs(run_id TEXT, provider TEXT);
CREATE TABLE orchestration_v2_projection_nodes(node_id TEXT, started_at TEXT, completed_at TEXT);
CREATE TABLE orchestration_v2_projection_turn_items(thread_id TEXT, run_id TEXT, node_id TEXT, type TEXT, status TEXT, updated_at TEXT, payload_json TEXT);
INSERT INTO projection_projects VALUES('p','/work/voss'),('q','/work/other');
INSERT INTO orchestration_v2_projection_threads VALUES('t','p','Port the reader','claudeAgent',NULL),('u','q','Elsewhere','codex',NULL),('gone','p','','codex','2027-01-02T10:00:00.000Z');
INSERT INTO orchestration_v2_projection_runs VALUES('r','codex');`

func threadFixture(t *testing.T) (Threads, func(thread, run, kind, status string, at time.Time, took time.Duration, payload string)) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "state.sqlite")
	db, err := driver.Open("file:" + path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	if _, err = db.Exec(threadTables); err != nil {
		t.Fatal(err)
	}
	count := 0
	return Threads(path), func(thread, run, kind, status string, at time.Time, took time.Duration, payload string) {
		t.Helper()
		count++
		stamp := func(at time.Time) string { return at.UTC().Format("2006-01-02T15:04:05.000Z") }
		if _, err := db.Exec("INSERT INTO orchestration_v2_projection_nodes VALUES(?,?,?)", count, stamp(at.Add(-took)), stamp(at)); err != nil {
			t.Fatal(err)
		}
		if _, err := db.Exec("INSERT INTO orchestration_v2_projection_turn_items VALUES(?,?,?,?,?,?,?)", thread, run, count, kind, status, stamp(at), payload); err != nil {
			t.Fatal(err)
		}
	}
}

func TestThreadHistory(t *testing.T) {
	threads, add := threadFixture(t)
	now := time.Now()
	noon := time.Date(now.Year(), now.Month(), now.Day()-1, 12, 0, 0, 0, time.Local)
	add("t", "", "command_execution", "completed", noon, 30*time.Second, `{"input":"make","output":"ok"}`)
	// A command left in the background counts for ten minutes.
	add("t", "r", "command_execution", "failed", noon.Add(time.Hour), 3*time.Hour, `{"input":"cd x; ls secret","output":"Exit code 2\nls: secret: No such file or directory\r\n"}`)
	add("t", "", "dynamic_tool", "failed", noon.Add(2*time.Hour), 0, `{"toolName":"Read","output":"never allowed","toolNonExecutionKind":"denied"}`)
	add("t", "", "compaction", "completed", noon, 0, `{}`)
	add("t", "", "run_interrupt_request", "completed", noon, 0, `{}`)
	add("t", "", "command_execution", "failed", noon.AddDate(0, 0, -9), 0, `{"output":"too old"}`)
	add("u", "", "command_execution", "failed", noon, 0, `{"output":"another project"}`)

	source := domain.Source{
		Output:  map[string]string{"missing": "no such file or directory$", "blocked": "^blocked: "},
		Command: map[string]string{"lookup": `;\s*ls\b`},
	}
	h, err := threads.history(t.Context(), "/work/voss", source, json.RawMessage(`{"days":7}`))
	if err != nil {
		t.Fatal(err)
	}
	if len(h.Days) != 7 || h.Days[6].Day != now.Format(time.DateOnly) || h.Days[5] != (threadDay{noon.Format(time.DateOnly), 3, 630, 1}) {
		t.Fatal(h.Days)
	}
	if len(h.Failures) != 2 || len(h.Stops) != 1 || len(h.Threads) != 1 || h.Threads["t"] != "Port the reader" {
		t.Fatal(h)
	}
	tool, command := h.Failures[0], h.Failures[1]
	slices.Sort(command.Signs)
	if tool.Tool != "Read" || tool.Harness != "claudeAgent" || !slices.Equal(tool.Signs, []string{"blocked"}) {
		t.Fatal(tool)
	}
	if command.Harness != "codex" || command.Code != 2 || !slices.Equal(command.Signs, []string{"lookup", "missing"}) {
		t.Fatal(command)
	}
	// The handler sees names of patterns, never what they matched.
	raw, _ := json.Marshal(h.Failures)
	var fields []map[string]any
	if json.Unmarshal(raw, &fields) != nil || fields[1]["command"] != nil || fields[1]["output"] != nil {
		t.Fatal(string(raw))
	}
}

func TestThreadHistoryRefusals(t *testing.T) {
	threads, _ := threadFixture(t)
	for _, input := range []string{`{"days":0}`, `{"days":91}`, `{"days":"week"}`} {
		if _, err := threads.history(t.Context(), "/", domain.Source{}, json.RawMessage(input)); !errors.Is(err, domain.ErrInvalidInput) {
			t.Fatal(input, err)
		}
	}
	for _, missing := range []Threads{"", Threads(filepath.Join(t.TempDir(), "none.sqlite"))} {
		if _, err := missing.history(t.Context(), "/", domain.Source{}, json.RawMessage(`{}`)); !errors.Is(err, domain.ErrSourceUnavailable) {
			t.Fatal(err)
		}
	}
}
