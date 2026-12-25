// The commands of one session: read, act, wait, and change what it is.
package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

func sessionPath(ref, operation string) string {
	path := "/__api/sessions/" + url.PathEscape(ref)
	if operation != "" {
		path += "/" + operation
	}
	return path
}

// session handles a command line that starts with a ref: a note, a view, or an act.
func (a *app) session(ctx context.Context) error {
	ref, err := a.refOf(a.in.arg(0))
	if err != nil {
		return err
	}
	rest := a.in.args[1:]
	if len(rest) > 0 && rest[0] == "journal" {
		if err := a.in.only("journal"); err != nil {
			return err
		}
		if len(rest) < 2 {
			return errors.New(`usage: babavoss <ref|skill> journal "<text>"`)
		}
		return a.addJournal(ctx, ref, strings.Join(rest[1:], " "))
	}
	step, err := parseStep(rest, a.in.flag("data"), a.in.has("data"), a.deps.Stdin)
	if err != nil {
		return err
	}
	if step.Action == "" {
		if err := a.in.only("a view", "since"); err != nil {
			return err
		}
		return a.view(ctx, ref, step.Route)
	}
	if err := a.in.only("an act", "gen", "data"); err != nil {
		return err
	}
	return a.act(ctx, ref, []ports.ActStep{step})
}

func (a *app) view(ctx context.Context, ref, route string) error {
	since, err := a.in.number("since")
	if err != nil {
		return err
	}
	c, err := a.connect(ctx)
	if err != nil {
		return err
	}
	query := url.Values{"actor": {domain.ActorAgent}}
	if route != "" {
		query.Set("route", route)
	}
	if since != nil {
		query.Set("since", strconv.Itoa(*since))
	}
	raw, err := c.raw(ctx, http.MethodGet, sessionPath(ref, "view"), query, nil)
	if err != nil {
		return err
	}
	if a.in.has("json") {
		return a.printRaw(raw)
	}
	var view ports.ViewResponse
	if err := json.Unmarshal(raw, &view); err != nil {
		return err
	}
	a.printView(view.Gen, view.Text)
	return nil
}

// batch runs the steps given with -e, which all belong to one session.
func (a *app) batch(ctx context.Context) error {
	var target string
	steps := make([]ports.ActStep, 0, len(a.in.batch))
	for _, line := range a.in.batch {
		words, err := splitWords(line)
		if err != nil {
			return err
		}
		in, err := parse(words)
		if err != nil {
			return fmt.Errorf("in %q: %w", line, err)
		}
		if len(in.batch) > 0 || len(in.args) == 0 {
			return fmt.Errorf(`%q must be "<ref> [route] <action> [key=val ...]"`, line)
		}
		for name := range in.flags {
			if name != "data" {
				return fmt.Errorf("--%s goes beside -e, not in it", name)
			}
		}
		if target == "" {
			target = in.arg(0)
		}
		if in.arg(0) != target {
			return fmt.Errorf("a batch acts on one session, not on %s and %s", target, in.arg(0))
		}
		if in.flag("data") == "-" {
			return errors.New("--data - does not go in -e")
		}
		step, err := parseStep(in.args[1:], in.flag("data"), in.has("data"), nil)
		if err != nil {
			return fmt.Errorf("in %q: %w", line, err)
		}
		if step.Action == "" {
			return fmt.Errorf("%q names no action", line)
		}
		steps = append(steps, step)
	}
	ref, err := a.refOf(target)
	if err != nil {
		return err
	}
	return a.act(ctx, ref, steps)
}

func (a *app) act(ctx context.Context, ref string, steps []ports.ActStep) error {
	ifGen, err := a.in.number("gen")
	if err != nil {
		return err
	}
	c, err := a.connect(ctx)
	if err != nil {
		return err
	}
	request := ports.ActRequest{Steps: steps, IfGen: ifGen, Actor: domain.ActorAgent}
	status, raw, err := c.send(ctx, http.MethodPost, sessionPath(ref, "act"), nil, request)
	if err != nil {
		return err
	}
	switch status {
	case http.StatusOK, http.StatusUnprocessableEntity:
		var answer ports.ActResponse
		if err := json.Unmarshal(raw, &answer); err != nil {
			return err
		}
		if status == http.StatusOK {
			if a.in.has("json") {
				return a.printRaw(raw)
			}
			text := answer.Text
			if answer.Result.Summary != "" {
				text = answer.Result.Summary + "\n" + text
			}
			a.printView(answer.Gen, text)
			return nil
		}
		// Each step is a gen of its own, so the ones before the refused one are saved. Without --gen, only the view can tell.
		saved := len(steps) > 1 && (ifGen == nil || answer.Gen > *ifGen)
		if a.in.has("json") {
			_ = a.printRaw(raw)
		} else if saved && answer.Text != "" {
			a.printView(answer.Gen, answer.Text)
		}
		fmt.Fprintf(a.deps.Stderr, "[gen %d] refused: %s\n", answer.Gen, answer.Result.Reason)
		if saved {
			fmt.Fprintln(a.deps.Stderr, "any steps of the batch before the refused one are saved")
		}
		return silent{exitRefused}
	case http.StatusConflict:
		var answer ports.ConflictResponse
		if err := json.Unmarshal(raw, &answer); err != nil {
			return err
		}
		if a.in.has("json") {
			_ = a.printRaw(raw)
		} else {
			a.printView(answer.CurrentGen, answer.Text)
		}
		fmt.Fprintf(a.deps.Stderr, "conflict: nothing was done, because the session is at gen %d and not at gen %d\n", answer.CurrentGen, answer.ExpectedGen)
		return silent{exitConflict}
	default:
		return answerError(status, raw)
	}
}

// wait ends at the first change past a gen, or past now when no gen is given.
func (a *app) wait(ctx context.Context) error {
	ref, err := a.refOf(a.in.arg(1))
	if err != nil {
		return err
	}
	since, err := a.in.number("since")
	if err != nil {
		return err
	}
	if a.in.has("timeout") {
		timeout, err := parseTimeout(a.in.flag("timeout"))
		if err != nil {
			return err
		}
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, timeout)
		defer cancel()
	}
	c, err := a.connect(ctx)
	if err != nil {
		return err
	}
	query := url.Values{"actor": {domain.ActorAgent}}
	if a.in.has("route") {
		query.Set("route", a.in.flag("route"))
	}
	if since != nil {
		query.Set("since", strconv.Itoa(*since))
	}
	started := since != nil // without a gen, the first view is only where the wait starts
	err = c.stream(ctx, sessionPath(ref, "events"), query, func(kind string, data []byte) (bool, error) {
		switch ports.SessionStreamEventKind(kind) {
		case ports.SessionEventViewChange:
			if !started {
				started = true
				return false, nil
			}
			if a.in.has("json") {
				return true, a.printRaw(data)
			}
			var change ports.SSEViewChangeEvent
			if err := json.Unmarshal(data, &change); err != nil {
				return true, err
			}
			a.printView(change.Gen, change.Text)
			return true, nil
		case ports.SessionEventError:
			var failure ports.SSESessionErrorEvent
			if err := json.Unmarshal(data, &failure); err != nil {
				return true, err
			}
			return true, domain.NewError(failure.Code, "%s", failure.Message)
		default:
			return false, nil
		}
	})
	if errors.Is(err, context.DeadlineExceeded) {
		return fmt.Errorf("nothing changed within %s", a.in.flag("timeout"))
	}
	return err
}

// parseTimeout reads "90s" or "2m", and a bare number as seconds.
func parseTimeout(raw string) (time.Duration, error) {
	if seconds, err := strconv.ParseFloat(raw, 64); err == nil {
		raw = strconv.FormatFloat(seconds, 'f', -1, 64) + "s"
	}
	timeout, err := time.ParseDuration(raw)
	if err != nil || timeout <= 0 {
		return 0, fmt.Errorf("--timeout must be a duration such as 30s or 5m, not %q", raw)
	}
	return timeout, nil
}

func (a *app) create(ctx context.Context) error {
	workdir, err := a.workdir()
	if err != nil {
		return err
	}
	return a.changeSession(ctx, "/__api/sessions", ports.CreateSessionRequest{
		Skill: a.in.arg(1), Workdir: workdir, Name: a.in.flag("name"), Title: a.in.flag("title"),
	})
}

func (a *app) fork(ctx context.Context) error {
	gen, err := a.genArg(2)
	if err != nil {
		return err
	}
	return a.changeRef(ctx, "fork", ports.ForkSessionRequest{Gen: gen, Name: a.in.flag("name")})
}

func (a *app) undo(ctx context.Context) error {
	gen, err := a.genArg(2)
	if err != nil {
		return err
	}
	return a.changeRef(ctx, "undo", ports.UndoSessionRequest{Gen: gen})
}

func (a *app) rename(ctx context.Context) error {
	return a.changeRef(ctx, "rename", ports.RenameSessionRequest{Name: a.in.arg(2)})
}

// change runs reset, reload, or close, which take nothing but the session.
func (a *app) change(ctx context.Context) error {
	return a.changeRef(ctx, a.in.arg(0), nil)
}

func (a *app) genArg(i int) (*int, error) {
	if a.in.arg(i) == "" {
		return nil, nil
	}
	return wholeNumber("the gen", a.in.arg(i))
}

func (a *app) changeRef(ctx context.Context, operation string, body any) error {
	ref, err := a.refOf(a.in.arg(1))
	if err != nil {
		return err
	}
	return a.changeSession(ctx, sessionPath(ref, operation), body)
}

// changeSession posts a change whose answer is the session.
func (a *app) changeSession(ctx context.Context, path string, body any) error {
	c, err := a.connect(ctx)
	if err != nil {
		return err
	}
	raw, err := c.raw(ctx, http.MethodPost, path, nil, body)
	if err != nil {
		return err
	}
	if a.in.has("json") {
		return a.printRaw(raw)
	}
	var session ports.SessionSummary
	if err := json.Unmarshal(raw, &session); err != nil {
		return err
	}
	a.printSessions([]ports.SessionSummary{session}, false)
	a.print("%s\n", session.URL)
	return nil
}

func (a *app) remove(ctx context.Context) error {
	ref, err := a.refOf(a.in.arg(1))
	if err != nil {
		return err
	}
	c, err := a.connect(ctx)
	if err != nil {
		return err
	}
	raw, err := c.raw(ctx, http.MethodDelete, sessionPath(ref, ""), nil, nil)
	if err != nil {
		return err
	}
	if a.in.has("json") {
		return a.printRaw(raw)
	}
	a.print("deleted %s (babavoss restore %s brings it back)\n", ref, ref)
	return nil
}

func (a *app) snapshots(ctx context.Context) error {
	ref, err := a.refOf(a.in.arg(1))
	if err != nil {
		return err
	}
	c, err := a.connect(ctx)
	if err != nil {
		return err
	}
	raw, err := c.raw(ctx, http.MethodGet, sessionPath(ref, "snapshots"), nil, nil)
	if err != nil {
		return err
	}
	if a.in.has("json") {
		return a.printRaw(raw)
	}
	var answer ports.SnapshotsResponse
	if err := json.Unmarshal(raw, &answer); err != nil {
		return err
	}
	if len(answer.Snapshots) == 0 {
		a.print("no snapshots\n")
		return nil
	}
	rows := [][]string{{"GEN", "REASON", "SCHEMA", "KEPT"}}
	for _, snapshot := range answer.Snapshots {
		rows = append(rows, []string{strconv.Itoa(snapshot.Gen), string(snapshot.Reason), snapshot.Schema, moment(snapshot.CreatedAt)})
	}
	a.printRows(rows)
	return nil
}

// export always prints JSON, which is what import reads.
func (a *app) export(ctx context.Context) error {
	ref, err := a.refOf(a.in.arg(1))
	if err != nil {
		return err
	}
	c, err := a.connect(ctx)
	if err != nil {
		return err
	}
	raw, err := c.raw(ctx, http.MethodGet, sessionPath(ref, "export"), nil, nil)
	if err != nil {
		return err
	}
	return a.printRaw(raw)
}

func (a *app) importSession(ctx context.Context) error {
	source := io.Reader(a.deps.Stdin)
	if name := a.in.arg(1); name != "" && name != "-" {
		if !filepath.IsAbs(name) {
			here, err := a.deps.Getwd()
			if err != nil {
				return err
			}
			name = filepath.Join(here, name)
		}
		file, err := os.Open(name)
		if err != nil {
			return err
		}
		defer file.Close()
		source = file
	}
	var exported domain.ExportedSession
	if err := json.NewDecoder(source).Decode(&exported); err != nil {
		return fmt.Errorf("this is no exported session: %w", err)
	}
	return a.changeSession(ctx, "/__api/sessions/import", exported)
}

func (a *app) open(ctx context.Context) error {
	ref := a.in.arg(1)
	if ref != "" {
		var err error
		if ref, err = a.refOf(ref); err != nil {
			return err
		}
	}
	workdir, err := a.workdir()
	if err != nil {
		return err
	}
	c, err := a.connect(ctx)
	if err != nil {
		return err
	}
	address := c.base + "/"
	query := url.Values{}
	if ref != "" {
		var session ports.SessionSummary
		if err := c.get(ctx, sessionPath(ref, ""), nil, &session); err != nil {
			return err
		}
		address += session.Name
	} else if workdir != "" {
		query.Set("workdir", workdir)
	}
	shown := address
	if c.token != "" && !c.opensFreely(ctx) {
		query.Set("token", c.token) // the page keeps it and takes it out of the address
	}
	if len(query) > 0 {
		address += "?" + query.Encode()
	}
	if a.in.has("json") {
		err = a.printJSON(map[string]string{"url": shown})
	} else {
		a.print("%s\n", shown)
	}
	if err != nil || a.deps.OpenBrowser == nil {
		return err
	}
	return a.deps.OpenBrowser(address)
}
