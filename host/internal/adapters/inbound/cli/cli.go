// Package cli is the babavoss command. It reaches sessions only over HTTP. This file holds its entry and its commands.
package cli

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

// Exit codes. A refusal and a conflict have their own, for an agent to tell them from a failure.
const (
	exitOK       = 0
	exitFailed   = 1
	exitRefused  = 2
	exitConflict = 3
)

// Deps is what the command uses of the machine.
type Deps struct {
	Stdout, Stderr io.Writer
	Stdin          io.Reader
	Env            func(string) string
	Getwd          func() (string, error)
	Config         ports.ConfigStore
	Service        ports.ServiceManager
	Updater        ports.Updater
	SpawnDaemon    func(ctx context.Context) error // starts a daemon that outlives the command
	OpenBrowser    func(url string) error
	Serve          func(ctx context.Context, port int, host string) error // runs the daemon until ctx ends
	Version        string
}

type command struct {
	usage string
	run   func(a *app, ctx context.Context) error
	// flags the command takes besides the global ones.
	flags []string
	// args is how many arguments it needs and takes.
	min, max int
}

// app is one run of the command.
type app struct {
	deps   Deps
	in     input
	client *client
}

// silent ends the command with a code after it has said why.
type silent struct{ code int }

func (s silent) Error() string { return fmt.Sprintf("exit %d", s.code) }

// Run runs one command and returns its exit code.
func Run(ctx context.Context, args []string, deps Deps) int {
	deps = withDefaults(deps)
	err := run(ctx, args, deps)
	if err == nil {
		return exitOK
	}
	if quiet, ok := errors.AsType[silent](err); ok {
		return quiet.code
	}
	fmt.Fprintf(deps.Stderr, "error: %s\n", err)
	return exitFailed
}

func withDefaults(deps Deps) Deps {
	if deps.Stdout == nil {
		deps.Stdout = io.Discard
	}
	if deps.Stderr == nil {
		deps.Stderr = io.Discard
	}
	if deps.Stdin == nil {
		deps.Stdin = strings.NewReader("")
	}
	if deps.Env == nil {
		deps.Env = os.Getenv
	}
	if deps.Getwd == nil {
		deps.Getwd = os.Getwd
	}
	return deps
}

func commands() map[string]command {
	return map[string]command{
		"list":      {usage: "list [--all]", run: (*app).list, flags: []string{"all"}},
		"skills":    {usage: "skills", run: (*app).skills},
		"new":       {usage: "new <skill> [--name <n>] [--title <t>]", run: (*app).create, flags: []string{"name", "title"}, min: 1, max: 1},
		"fork":      {usage: "fork <ref> [gen] [--name <n>]", run: (*app).fork, flags: []string{"name"}, min: 1, max: 2},
		"open":      {usage: "open [ref]", run: (*app).open, max: 1},
		"wait":      {usage: "wait <ref> [--since <gen>] [--route <r>] [--timeout <duration>]", run: (*app).wait, flags: []string{"since", "route", "timeout"}, min: 1, max: 1},
		"rename":    {usage: "rename <ref> <name>", run: (*app).rename, min: 2, max: 2},
		"reset":     {usage: "reset <ref>", run: (*app).change, min: 1, max: 1},
		"reload":    {usage: "reload <ref>", run: (*app).change, min: 1, max: 1},
		"close":     {usage: "close <ref>", run: (*app).change, min: 1, max: 1},
		"rm":        {usage: "rm <ref>", run: (*app).remove, min: 1, max: 1},
		"restore":   {usage: "restore <ref>", run: (*app).change, min: 1, max: 1},
		"snapshots": {usage: "snapshots <ref>", run: (*app).snapshots, min: 1, max: 1},
		"undo":      {usage: "undo <ref> [gen]", run: (*app).undo, min: 1, max: 2},
		"export":    {usage: "export <ref>", run: (*app).export, min: 1, max: 1},
		"import":    {usage: "import [file|-]", run: (*app).importSession, max: 1},
		"journal":   {usage: "journal [--skill <k>] [--session <s>] [--limit <n>]", run: (*app).journal, flags: []string{"skill", "session", "limit"}},
		"audit":     {usage: "audit [--session <s>] [--skill <k>] [--kind <kind>] [--unnamed] [--limit <n>]", run: (*app).audit, flags: []string{"session", "skill", "unnamed", "kind", "limit"}},
		"types":     {usage: "types", run: (*app).types},
		"service":   {usage: "service [status|install|remove|restart]", run: (*app).service, max: 1},
		"update":    {usage: "update [--check]", run: (*app).update, flags: []string{"check"}},
		"serve":     {usage: "serve [--port <p>] [--host <h>]", run: (*app).serve, flags: []string{"port", "host"}},
		"status":    {usage: "status", run: (*app).status},
		"version":   {usage: "version", run: (*app).version},
	}
}

const help = `babavoss — durable sessions of a skill's program, for a person and their agents

  babavoss                                  daemon, sessions here, and skills
  babavoss list [--all]                     sessions of this directory, or all
  babavoss skills                           skills you can start
  babavoss new <skill> [--name <n>] [--title <t>]
  babavoss open [ref]                       open in the browser

Read and act (a ref is a session's name, id, or http(s)://<host>/<name>)
  babavoss <ref> [route] [--since <gen>]    the view, or only what changed since a gen
  babavoss <ref> [route] <action> [key=val ... | --data '{...}'] [--gen <N>]
  babavoss -e "<ref> [route] <action> ..." -e "..." [--gen <N>]
  babavoss wait <ref> [--since <gen>] [--route <r>] [--timeout <duration>]

Sessions
  babavoss rename <ref> <name>              babavoss reset|reload|close|rm <ref>
  babavoss restore <ref>                    bring a deleted session back, within 7 days
  babavoss snapshots <ref>                  babavoss undo <ref> [gen]
  babavoss fork <ref> [gen] [--name <n>]
  babavoss export <ref>                     babavoss import [file|-]

Skill authors
  babavoss types                            print babavoss.d.ts
  babavoss <ref|skill> journal "<text>"     note a friction
  babavoss journal [--skill <k>] [--session <s>] [--limit <n>]
  babavoss audit [--session <s>] [--skill <k>] [--kind <kind>] [--unnamed] [--limit <n>]

Daemon
  babavoss status | version | help
  babavoss service [status|install|remove|restart]
  babavoss update [--check]
  babavoss serve [--port <p>] [--host <h>]

Everywhere
  --host <url>  --token <tok> (or $BABAVOSS_TOKEN)  --json  --workdir <dir>

Exit codes: 0 done, 1 failed, 2 refused by the program (422), 3 the session moved past --gen (409)
`

func run(ctx context.Context, args []string, deps Deps) error {
	in, err := parse(args)
	if err != nil {
		return err
	}
	a := &app{deps: deps, in: in}
	first := in.arg(0)
	if first == "help" || in.has("help") {
		_, err := io.WriteString(deps.Stdout, help)
		return err
	}
	if in.has("version") {
		return a.version(ctx)
	}
	if len(in.batch) > 0 {
		if first != "" {
			return fmt.Errorf("-e takes the whole step, so nothing goes beside it: %q", first)
		}
		if err := in.only("-e", "gen"); err != nil {
			return err
		}
		return a.batch(ctx)
	}
	if first == "" {
		if err := in.only("babavoss"); err != nil {
			return err
		}
		return a.overview(ctx)
	}
	known, isCommand := commands()[first]
	if !isCommand {
		return a.session(ctx)
	}
	if err := in.only(first, known.flags...); err != nil {
		return fmt.Errorf("%w\nusage: babavoss %s", err, known.usage)
	}
	if count := len(in.args) - 1; count < known.min || count > known.max {
		return fmt.Errorf("usage: babavoss %s", known.usage)
	}
	return known.run(a, ctx)
}

// workdir is the directory the command is about. One that nobody named means nothing to a host elsewhere.
func (a *app) workdir() (string, error) {
	named := a.in.flag("workdir")
	if named == "" && a.isRemote() {
		return "", nil
	}
	here, err := a.deps.Getwd()
	if named != "" && filepath.IsAbs(named) {
		return filepath.Clean(named), nil
	}
	if err != nil {
		return "", err
	}
	return filepath.Join(here, named), nil
}

func (a *app) print(format string, args ...any) {
	fmt.Fprintf(a.deps.Stdout, format, args...)
}

func (a *app) types(context.Context) error {
	_, err := io.WriteString(a.deps.Stdout, ports.TypesDTS)
	return err
}

func (a *app) version(context.Context) error {
	if a.in.has("json") {
		return a.printJSON(map[string]string{"version": a.deps.Version})
	}
	a.print("babavoss %s\n", a.deps.Version)
	return nil
}

// refOf reads the address of a session. A full address also decides which host the command talks to.
func (a *app) refOf(target string) (string, error) {
	address, err := domain.ParseAddress(target)
	if err != nil {
		return "", err
	}
	if address.IsRemote() {
		if a.in.has("host") && normalizeHost(a.in.flag("host")) != address.BaseURL {
			return "", fmt.Errorf("%s is on another host than --host", target)
		}
		a.in.flags["host"] = address.BaseURL
	}
	return address.Ref, nil
}
