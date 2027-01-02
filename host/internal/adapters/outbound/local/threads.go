// Read agent threads from T3 Code's own history, whichever harness ran them. Nothing in it is copied or changed.
package local

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io/fs"
	"math"
	"net/url"
	"os"
	"os/exec"
	"regexp"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/ncruces/go-sqlite3/driver"
)

const (
	threadDays    = 30
	maxThreadDays = 90
	failureLimit  = 2000
	// The reason for a failure stands at the start or the end of its output.
	outputHead, outputTail = 2000, 6000
	// A command left running in the background is not one an agent waits for.
	longestWait = 10 * time.Minute
)

// Threads is the path of T3 Code's database. Empty when there is none.
type Threads string

type threadDay struct {
	Day         string `json:"day"`
	Calls       int    `json:"calls"`
	Seconds     int    `json:"seconds"`
	Compactions int    `json:"compactions"`
}
type threadFailure struct {
	Thread  string `json:"thread"`
	Harness string `json:"harness"`
	Day     string `json:"day"`
	At      string `json:"at"`
	Tool    string `json:"tool"`
	Code    int    `json:"code"`
	// Names of the declared patterns that matched. The command and its output stay in the host.
	Signs           []string `json:"signs"`
	command, output string
}
type threadChange struct {
	Hash  string `json:"hash"`
	Day   string `json:"day"`
	Title string `json:"title"`
}
type threadHistory struct {
	Days     []threadDay       `json:"days"`
	Threads  map[string]string `json:"threads"`
	Failures []threadFailure   `json:"failures"`
	Stops    []threadFailure   `json:"stops"`
	Changes  []threadChange    `json:"changes"`
}

func (t Threads) open() (*sql.DB, error) {
	if t == "" {
		return nil, domain.ErrSourceUnavailable
	}
	if _, err := os.Stat(string(t)); err != nil {
		return nil, domain.ErrSourceUnavailable
	}
	query := "mode=ro"
	// Without a log no other process has the database open, and a read-only reader cannot create one.
	if _, err := os.Stat(string(t) + "-wal"); errors.Is(err, fs.ErrNotExist) {
		query = "immutable=1"
	}
	db, err := driver.Open((&url.URL{Scheme: "file", OmitHost: true, Path: string(t), RawQuery: query + "&_pragma=busy_timeout(2000)&_pragma=query_only(1)"}).String())
	if err == nil {
		db.SetMaxOpenConns(1)
	}
	return db, err
}

// T3 Code empties a deleted thread and keeps its row with the time.
func (t Threads) deleted(ctx context.Context) ([]string, error) {
	db, err := t.open()
	if err != nil {
		return nil, err
	}
	defer db.Close()
	rows, err := db.QueryContext(ctx, "SELECT thread_id FROM orchestration_v2_projection_threads WHERE deleted_at IS NOT NULL")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var ids []string
	for rows.Next() {
		var id string
		if err = rows.Scan(&id); err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	return ids, rows.Err()
}

const threadScope = " t.project_id IN (SELECT project_id FROM projection_projects WHERE workspace_root=?) AND i.updated_at>=? "
const threadItems = " FROM orchestration_v2_projection_threads t JOIN orchestration_v2_projection_turn_items i ON i.thread_id=t.thread_id "

func (t Threads) history(ctx context.Context, root string, source domain.Source, input json.RawMessage) (threadHistory, error) {
	h := threadHistory{Threads: map[string]string{}, Failures: []threadFailure{}, Stops: []threadFailure{}}
	in := struct{ Days int }{threadDays}
	if json.Unmarshal(input, &in) != nil || in.Days < 1 || in.Days > maxThreadDays {
		return h, domain.ErrInvalidInput
	}
	db, err := t.open()
	if err != nil {
		return h, err
	}
	defer db.Close()
	now := time.Now()
	first := time.Date(now.Year(), now.Month(), now.Day()-in.Days+1, 0, 0, 0, 0, time.Local)
	index := map[string]int{}
	for d := first; !d.After(now); d = d.AddDate(0, 0, 1) {
		day := d.Format(time.DateOnly)
		index[day] = len(h.Days)
		h.Days = append(h.Days, threadDay{Day: day})
	}
	since := first.UTC().Format("2006-01-02T15:04:05.000Z")
	if err = countCalls(ctx, db, root, since, index, h.Days); err != nil {
		return h, err
	}
	rows, err := db.QueryContext(ctx, `SELECT t.thread_id,t.title,i.updated_at,i.type,COALESCE(r.provider,t.default_provider),
		COALESCE(json_extract(i.payload_json,'$.toolName'),''),
		COALESCE(json_extract(i.payload_json,'$.input'),json_extract(i.payload_json,'$.fileName'),''),
		COALESCE(json_extract(i.payload_json,'$.output'),json_extract(i.payload_json,'$.diffStr'),''),
		COALESCE(json_extract(i.payload_json,'$.exitCode'),0),
		json_extract(i.payload_json,'$.toolNonExecutionKind') IS NOT NULL`+threadItems+`
		LEFT JOIN orchestration_v2_projection_runs r ON r.run_id=i.run_id
		WHERE`+threadScope+`AND (i.status='failed' AND i.type IN ('command_execution','dynamic_tool','file_change') OR i.type='run_interrupt_request')
		ORDER BY i.updated_at DESC LIMIT ?`, root, since, failureLimit)
	if err != nil {
		return h, err
	}
	defer rows.Close()
	for rows.Next() {
		f := threadFailure{Signs: []string{}}
		var title, kind string
		var withheld bool
		if err = rows.Scan(&f.Thread, &title, &f.At, &kind, &f.Harness, &f.Tool, &f.command, &f.output, &f.Code, &withheld); err != nil {
			return h, err
		}
		at, err := time.Parse(time.RFC3339, f.At)
		if err != nil {
			continue
		}
		f.Day = at.Local().Format(time.DateOnly)
		h.Threads[f.Thread] = title
		if kind == "run_interrupt_request" {
			h.Stops = append(h.Stops, f)
			continue
		}
		if kind == "file_change" && f.Tool == "" {
			f.Tool = "Edit"
		}
		if lead := exitLine.FindStringSubmatch(f.output); lead != nil {
			f.output = strings.TrimPrefix(f.output, lead[0])
			if f.Code == 0 {
				f.Code, _ = strconv.Atoi(lead[1])
			}
		}
		if withheld {
			f.output = "Blocked: " + f.output
		}
		h.Failures = append(h.Failures, f)
	}
	if err = rows.Err(); err != nil {
		return h, err
	}
	if err = sign(h.Failures, source); err != nil {
		return h, err
	}
	h.Changes, err = instructionChanges(ctx, root, first)
	return h, err
}

// Harnesses word the exit code differently and always lead with it.
var exitLine = regexp.MustCompile(`^(?:Error: )?(?:Duration: \w+\n)?(?:Command )?[Ee]xit(?:ed with)? code (-?\d+)\.?\s*(?:Command output:)?\s*`)

// sign compares every failure with the patterns its tool declared, a share per processor.
func sign(failures []threadFailure, source domain.Source) error {
	output, err := source.Patterns(source.Output)
	if err != nil {
		return err
	}
	command, err := source.Patterns(source.Command)
	if err != nil {
		return err
	}
	var wait sync.WaitGroup
	for share := range slices.Chunk(failures, max(1, len(failures)/runtime.GOMAXPROCS(0)+1)) {
		wait.Go(func() {
			for i := range share {
				f := &share[i]
				text := strings.ReplaceAll(ends(f.output, outputHead, outputTail), "\r\n", "\n")
				for name, pattern := range output {
					if pattern.MatchString(text) {
						f.Signs = append(f.Signs, name)
					}
				}
				for name, pattern := range command {
					if pattern.MatchString(f.command) {
						f.Signs = append(f.Signs, name)
					}
				}
			}
		})
	}
	wait.Wait()
	return nil
}

// Ten minutes is the widest step that every time zone's midnight falls on, so SQL can add up most of the rows.
func countCalls(ctx context.Context, db *sql.DB, root, since string, index map[string]int, days []threadDay) error {
	rows, err := db.QueryContext(ctx, `SELECT substr(i.updated_at,1,15)||'0:00Z',i.type='compaction',COUNT(*),
		COALESCE(SUM(MAX(0,MIN(?,(julianday(n.completed_at)-julianday(n.started_at))*86400))),0)`+threadItems+`
		LEFT JOIN orchestration_v2_projection_nodes n ON n.node_id=i.node_id AND i.type='command_execution'
		WHERE`+threadScope+`AND i.type IN ('command_execution','dynamic_tool','file_change','file_search','web_search','compaction')
		GROUP BY 1,2`, longestWait.Seconds(), root, since)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var slot string
		var compaction bool
		var count int
		var seconds float64
		if err = rows.Scan(&slot, &compaction, &count, &seconds); err != nil {
			return err
		}
		at, err := time.Parse(time.RFC3339, slot)
		if err != nil {
			continue
		}
		i, ok := index[at.Local().Format(time.DateOnly)]
		if !ok {
			continue
		}
		if compaction {
			days[i].Compactions += count
			continue
		}
		days[i].Calls += count
		days[i].Seconds += int(math.Round(seconds))
	}
	return rows.Err()
}

// title names a thread for the person and is empty when T3 Code does not know it.
func (t Threads) title(ctx context.Context, db *sql.DB, id string) string {
	var title string
	_ = db.QueryRowContext(ctx, "SELECT title FROM orchestration_v2_projection_threads WHERE thread_id=?", id).Scan(&title)
	return title
}

// Instructions are what a recurring failure can change, so their commits stand beside it.
func instructionChanges(ctx context.Context, root string, since time.Time) ([]threadChange, error) {
	list := []threadChange{}
	cmd := exec.CommandContext(ctx, "git", "-c", "core.fsmonitor=false", "log", "--since="+since.Format(time.RFC3339), "--max-count=500", "--format=%h%x09%cI%x09%s", "--",
		":(glob)**/AGENTS.md", ":(glob)**/CLAUDE.md", ":(glob)**/GEMINI.md", ":(glob)**/SKILL.md")
	cmd.Dir = root
	out, err := cmd.Output()
	if err != nil {
		// A project without history still has threads.
		return list, ctx.Err()
	}
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		part := strings.SplitN(line, "\t", 3)
		if len(part) != 3 {
			continue
		}
		at, err := time.Parse(time.RFC3339, part[1])
		if err != nil {
			continue
		}
		list = append(list, threadChange{part[0], at.Local().Format(time.DateOnly), part[2]})
	}
	return list, nil
}

func ends(text string, head, tail int) string {
	if len(text) <= head+tail {
		return text
	}
	return text[:head] + "\n" + text[len(text)-tail:]
}
