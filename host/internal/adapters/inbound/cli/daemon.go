// The commands about the daemon, what it knows across sessions, and the binary itself.
package cli

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const (
	defaultPort = 7777
	defaultHost = "127.0.0.1"
)

func (a *app) overview(ctx context.Context) error {
	workdir, err := a.workdir()
	if err != nil {
		return err
	}
	c, err := a.connect(ctx)
	if err != nil {
		return err
	}
	query := url.Values{}
	if workdir != "" {
		query.Set("workdir", workdir)
	}
	var status ports.StatusResponse
	var sessions ports.SessionsResponse
	var skills ports.SkillsResponse
	if err := errors.Join(
		c.get(ctx, "/__api/status", nil, &status),
		c.get(ctx, "/__api/sessions", query, &sessions),
		c.get(ctx, "/__api/skills", query, &skills),
	); err != nil {
		return err
	}
	if a.in.has("json") {
		return a.printJSON(map[string]any{"status": status, "sessions": sessions.Sessions, "skills": skills.Skills})
	}
	a.printStatus(status)
	a.print("\nsessions here\n")
	if len(sessions.Sessions) == 0 {
		a.print("(none: start one with 'babavoss new <skill>')\n")
	} else {
		a.printSessions(sessions.Sessions, false)
	}
	a.print("\nskills\n")
	a.printSkills(skills.Skills)
	a.print("\n'babavoss <session>' reads a session, 'babavoss help' lists every command\n")
	return nil
}

func (a *app) list(ctx context.Context) error {
	query := url.Values{}
	if !a.in.has("all") {
		workdir, err := a.workdir()
		if err != nil {
			return err
		}
		if workdir != "" {
			query.Set("workdir", workdir)
		}
	}
	raw, err := a.fetch(ctx, "/__api/sessions", query)
	if err != nil || a.in.has("json") {
		return a.printFetched(raw, err)
	}
	var answer ports.SessionsResponse
	if err := json.Unmarshal(raw, &answer); err != nil {
		return err
	}
	if len(answer.Sessions) == 0 {
		if a.in.has("all") {
			a.print("no sessions\n")
		} else {
			a.print("no sessions here: 'babavoss list --all' lists the others\n")
		}
		return nil
	}
	a.printSessions(answer.Sessions, a.in.has("all"))
	return nil
}

func (a *app) skills(ctx context.Context) error {
	workdir, err := a.workdir()
	if err != nil {
		return err
	}
	query := url.Values{}
	if workdir != "" {
		query.Set("workdir", workdir)
	}
	raw, err := a.fetch(ctx, "/__api/skills", query)
	if err != nil || a.in.has("json") {
		return a.printFetched(raw, err)
	}
	var answer ports.SkillsResponse
	if err := json.Unmarshal(raw, &answer); err != nil {
		return err
	}
	a.printSkills(answer.Skills)
	return nil
}

func (a *app) journal(ctx context.Context) error {
	query, err := a.filter("skill", "limit")
	if err != nil {
		return err
	}
	raw, err := a.fetch(ctx, "/__api/journals", query)
	if err != nil || a.in.has("json") {
		return a.printFetched(raw, err)
	}
	var answer ports.JournalsResponse
	if err := json.Unmarshal(raw, &answer); err != nil {
		return err
	}
	if len(answer.Entries) == 0 {
		a.print("no entries\n")
	}
	for _, entry := range answer.Entries {
		about := entry.Skill
		if entry.SessionID != "" {
			about += fmt.Sprintf(" (%s @ gen %d)", entry.SessionID, entry.Gen)
		}
		if entry.Stale {
			about += " [written about an older build]"
		}
		a.print("%s  %s\n  %s\n", moment(entry.TS), about, strings.ReplaceAll(entry.Text, "\n", "\n  "))
	}
	return nil
}

func (a *app) addJournal(ctx context.Context, target, text string) error {
	workdir, err := a.workdir()
	if err != nil {
		return err
	}
	c, err := a.connect(ctx)
	if err != nil {
		return err
	}
	raw, err := c.raw(ctx, http.MethodPost, "/__api/journals", nil, ports.CreateJournalRequest{Target: target, Workdir: workdir, Text: text})
	if err != nil || a.in.has("json") {
		return a.printFetched(raw, err)
	}
	a.print("noted\n")
	return nil
}

func (a *app) audit(ctx context.Context) error {
	query, err := a.filter("skill", "kind", "limit")
	if err != nil {
		return err
	}
	if a.in.has("unnamed") {
		query.Set("unnamedOnly", "1")
	}
	raw, err := a.fetch(ctx, "/__api/audit/events", query)
	if err != nil || a.in.has("json") {
		return a.printFetched(raw, err)
	}
	var answer ports.AuditEventsResponse
	if err := json.Unmarshal(raw, &answer); err != nil {
		return err
	}
	if len(answer.Events) == 0 {
		a.print("no events\n")
		return nil
	}
	rows := make([][]string, 0, len(answer.Events))
	for _, event := range answer.Events {
		rows = append(rows, []string{
			moment(event.TS), event.SessionName, string(event.Kind), event.Actor, describeEvent(event),
			strconv.FormatInt(event.LatencyMS, 10) + "ms",
		})
	}
	a.printRows(rows)
	return nil
}

// filter makes a query of the flags that have the name of a field, and of --session.
func (a *app) filter(names ...string) (url.Values, error) {
	query := url.Values{}
	if _, err := a.in.number("limit"); err != nil {
		return nil, err
	}
	for _, name := range names {
		if a.in.has(name) {
			query.Set(name, a.in.flag(name))
		}
	}
	if a.in.has("session") {
		ref, err := a.refOf(a.in.flag("session"))
		if err != nil {
			return nil, err
		}
		query.Set("sessionId", ref)
	}
	return query, nil
}

func (a *app) fetch(ctx context.Context, path string, query url.Values) ([]byte, error) {
	c, err := a.connect(ctx)
	if err != nil {
		return nil, err
	}
	return c.raw(ctx, http.MethodGet, path, query, nil)
}

// status tells of the daemon without starting one.
func (a *app) status(ctx context.Context) error {
	if !a.isRemote() {
		found, err := a.findDaemon(ctx)
		if err != nil {
			return err
		}
		if found == nil {
			if a.in.has("json") {
				return a.printJSON(map[string]bool{"running": false})
			}
			a.print("babavoss is not running: the next command that needs it starts it\n")
			return nil
		}
		a.client = found
	}
	raw, err := a.fetch(ctx, "/__api/status", nil)
	if err != nil || a.in.has("json") {
		return a.printFetched(raw, err)
	}
	var status ports.StatusResponse
	if err := json.Unmarshal(raw, &status); err != nil {
		return err
	}
	a.printStatus(status)
	return nil
}

func (a *app) service(ctx context.Context) error {
	action := a.in.arg(1)
	if action == "" {
		action = "status"
	}
	var status ports.ServiceStatusWire
	var err error
	switch action {
	case "status", "install", "remove", "restart":
		if a.isRemote() {
			status, err = a.remoteService(ctx, action)
		} else {
			status, err = a.localService(ctx, action)
		}
	default:
		return errors.New("usage: babavoss service [status|install|remove|restart]")
	}
	if err != nil {
		return err
	}
	if a.in.has("json") {
		return a.printJSON(status)
	}
	a.print("%s\n", describeService(status))
	return nil
}

func (a *app) remoteService(ctx context.Context, action string) (ports.ServiceStatusWire, error) {
	c, err := a.connect(ctx)
	if err != nil {
		return ports.ServiceStatusWire{}, err
	}
	if action == "status" {
		var status ports.StatusResponse
		err := c.get(ctx, "/__api/status", nil, &status)
		return status.Service, err
	}
	var status ports.ServiceStatusWire
	err = c.call(ctx, http.MethodPost, "/__api/service", nil, ports.ServiceActionRequest{Action: ports.ServiceAction(action)}, &status)
	return status, err
}

// localService needs no daemon, which may be what is to be installed.
func (a *app) localService(ctx context.Context, action string) (ports.ServiceStatusWire, error) {
	service := a.deps.Service
	if service == nil {
		return ports.ServiceStatusWire{}, errors.New("this machine has no login service that babavoss knows")
	}
	var status ports.ServiceStatus
	var err error
	switch action {
	case "install":
		status, err = service.Install(ctx)
	case "remove":
		status, err = service.Remove(ctx)
	case "restart":
		if err = service.Restart(ctx); err == nil {
			status, err = service.Inspect(ctx)
		}
	default:
		status, err = service.Inspect(ctx)
	}
	return ports.ServiceStatusWire(status), err
}

func (a *app) update(ctx context.Context) error {
	if a.isRemote() {
		return errors.New("babavoss update only updates the local binary; --host is not supported")
	}
	if a.deps.Updater == nil {
		return errors.New("this build does not update itself")
	}
	look := a.deps.Updater.Update
	if a.in.has("check") {
		look = a.deps.Updater.Check
	}
	release, err := look(ctx, a.deps.Version)
	if err != nil {
		return err
	}
	if a.in.has("json") {
		answer := map[string]any{"current": a.deps.Version, "updated": release != nil && !a.in.has("check")}
		if release != nil {
			answer["latest"], answer["url"] = release.Version, release.URL
		}
		if err := a.printJSON(answer); err != nil {
			return err
		}
	} else if release == nil {
		a.print("babavoss %s is the newest version\n", a.deps.Version)
	} else if a.in.has("check") {
		a.print("babavoss %s is out, and you have %s: 'babavoss update' installs it\n%s\n", release.Version, a.deps.Version, release.URL)
	} else {
		a.print("babavoss is now %s\n", release.Version)
	}
	if release == nil || a.in.has("check") {
		return nil
	}
	return a.restartDaemon(ctx)
}

// restartDaemon brings the new binary into use. A daemon without the login service only stops: the next command starts it.
func (a *app) restartDaemon(ctx context.Context) error {
	if a.deps.Service != nil {
		if status, err := a.deps.Service.Inspect(ctx); err == nil && status.Installed {
			return a.deps.Service.Restart(ctx)
		}
	}
	found, err := a.findDaemon(ctx)
	if err != nil || found == nil {
		return err
	}
	return found.call(ctx, http.MethodPost, "/__api/shutdown", nil, nil, nil)
}

// serve runs the daemon. Its --host is the address to listen on, not a daemon to talk to.
func (a *app) serve(ctx context.Context) error {
	if a.deps.Serve == nil {
		return errors.New("this build cannot serve")
	}
	port := defaultPort
	name, raw := "$BABAVOSS_PORT", a.deps.Env("BABAVOSS_PORT")
	if a.in.has("port") {
		name, raw = "--port", a.in.flag("port")
	}
	if raw != "" {
		value, err := wholeNumber(name, raw)
		if err != nil {
			return err
		}
		if port = *value; port > 65535 {
			return fmt.Errorf("%s must be 65535 at most", name)
		}
	}
	host := defaultHost
	if a.in.has("host") {
		host = a.in.flag("host")
	}
	return a.deps.Serve(ctx, port, host)
}

func describeEvent(event domain.AuditEvent) string {
	var words []string
	add := func(format string, args ...any) { words = append(words, fmt.Sprintf(format, args...)) }
	switch event.Kind {
	case domain.EventView:
		add("%s @ gen %d, %d bytes", event.Route, event.Gen, event.ViewBytes)
		if event.DiffBytes > 0 {
			add("(%d as a difference)", event.DiffBytes)
		}
	case domain.EventAct:
		add("%s %s", event.Route, event.Action)
		if event.Status != 0 {
			add("%d", event.Status)
		}
		add("gen %d -> %d", event.GenBefore, event.GenAfter)
	case domain.EventCall:
		add("%s", event.CallName)
		if event.Unnamed {
			add("[unnamed]")
		}
		if event.Label != "" {
			add("%q", event.Label)
		}
		add("%s", event.Target)
		if event.Outcome != domain.OutcomeOK {
			add("%s", event.Outcome)
		}
	case domain.EventVM:
		add("%s -> %s", event.FromStatus, event.ToStatus)
	}
	if event.Summary != "" {
		add("— %s", event.Summary)
	}
	if event.Reason != "" {
		add("— %s", event.Reason)
	}
	return strings.Join(words, " ")
}
