// How the command prints what it learned, for a reader or as JSON.
package cli

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"text/tabwriter"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// printView prints the gen on a line of its own, where the next --since or --gen takes it from.
func (a *app) printView(gen int, text string) {
	a.print("[gen %d]\n%s\n", gen, strings.TrimRight(text, "\n"))
}

func (a *app) printJSON(value any) error {
	encoder := json.NewEncoder(a.deps.Stdout)
	encoder.SetEscapeHTML(false)
	encoder.SetIndent("", "  ")
	return encoder.Encode(value)
}

// printRaw prints an answer of the API as it came, indented.
func (a *app) printRaw(raw []byte) error {
	var out bytes.Buffer
	if err := json.Indent(&out, bytes.TrimSpace(raw), "", "  "); err != nil {
		return err
	}
	out.WriteByte('\n')
	_, err := out.WriteTo(a.deps.Stdout)
	return err
}

func (a *app) printFetched(raw []byte, err error) error {
	if err != nil {
		return err
	}
	return a.printRaw(raw)
}

func (a *app) printRows(rows [][]string) {
	table := tabwriter.NewWriter(a.deps.Stdout, 0, 0, 2, ' ', 0)
	for _, row := range rows {
		for i, cell := range row {
			row[i] = strings.Join(strings.Fields(cell), " ")
		}
		fmt.Fprintln(table, strings.TrimRight(strings.Join(row, "\t"), "\t"))
	}
	_ = table.Flush()
}

func (a *app) printSessions(sessions []ports.SessionSummary, withWorkdir bool) {
	rows := [][]string{{"NAME", "SKILL", "STATUS", "GEN", "TITLE"}}
	if withWorkdir {
		rows[0] = append(rows[0], "WORKDIR")
	}
	for _, session := range sessions {
		status := string(session.Status)
		if session.Closed {
			status += ", closed"
		}
		if session.Status == domain.StatusError {
			status += ": " + session.Error
		}
		row := []string{session.Name, session.Skill, status, strconv.Itoa(session.Gen), session.Title}
		if withWorkdir {
			row = append(row, session.Workdir)
		}
		rows = append(rows, row)
	}
	a.printRows(rows)
}

func (a *app) printSkills(skills []ports.SkillSummary) {
	if len(skills) == 0 {
		a.print("(none built)\n")
		return
	}
	rows := make([][]string, len(skills))
	for i, skill := range skills {
		about := skill.Description
		if skill.Broken != "" {
			about = "broken: " + skill.Broken
		}
		rows[i] = []string{skill.Name, about}
	}
	a.printRows(rows)
}

func (a *app) printStatus(status ports.StatusResponse) {
	how := "login service"
	if status.Ephemeral {
		how = "not a login service"
	}
	a.print("babavoss %s at %s (pid %d, %s)\n", status.Version, status.URL, status.PID, how)
	a.print("%d sessions, %d active, %d MB\n", status.TotalSessions, status.ActiveSessions, status.MemoryBytes>>20)
}

func describeService(status ports.ServiceStatusWire) string {
	switch {
	case !status.Supported:
		return "this machine has no login service that babavoss knows"
	case !status.Installed:
		return "not installed: 'babavoss service install' starts babavoss at login"
	case status.Running:
		return "installed and running: " + status.UnitFile
	default:
		return "installed, not running: " + status.UnitFile
	}
}

func moment(at time.Time) string {
	return at.Local().Format("2006-01-02 15:04:05")
}
