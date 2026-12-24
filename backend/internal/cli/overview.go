// `baba` alone: where an agent is, which babas run, what can start more, and how to act.
package cli

import (
	"context"
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

type overviewVossJSON struct {
	Address string `json:"address"`
	URL     string `json:"url"`
}

type overviewCommandJSON struct {
	Run  string `json:"run"`
	Does string `json:"does"`
}

type overviewJSON struct {
	// Voss is null while none runs.
	Voss    *overviewVossJSON      `json:"voss"`
	Folder  string                 `json:"folder"`
	Notices []contracts.BabaNotice `json:"notices"`
	// Babas are those that run or wait, the ones of this folder first.
	Babas []contracts.ApiBabaSummary `json:"babas"`
	// Asleep counts the other babas of this folder.
	Asleep   int                        `json:"asleep"`
	Tools    []contracts.ApiToolSummary `json:"tools"`
	Commands []overviewCommandJSON      `json:"commands"`
}

var howToAct = []overviewCommandJSON{
	{"baba <name>", "read a baba: its state, its gen, and the actions it offers now"},
	{"baba <name> <action> key=value --gen <gen>", "run an action on the state you read at that gen"},
	{"baba new <tool>", "start a baba"},
	{"baba open <name>", "show a baba to the person, in the browser"},
}

var howToStart = []overviewCommandJSON{{"baba voss start", "start the voss"}}

// overview starts nothing. That no voss runs is an answer, and no failure.
func (s *session) overview(ctx context.Context) (int, error) {
	if s.voss = s.runningVoss(ctx); s.voss == nil {
		return s.overviewWithoutVoss()
	}
	status, _, err := fetch[contracts.ApiStatusResponse](ctx, s, http.MethodGet, "/__api/status", nil, "Failed to read voss status")
	if err != nil {
		return 1, err
	}
	here := url.QueryEscape(s.folder)
	tools, _, err := fetch[contracts.ApiToolsResponse](ctx, s, http.MethodGet, "/__api/tools?folder="+here, nil, "Failed to list tools")
	if err != nil {
		return 1, err
	}
	babas, _, err := fetch[contracts.ApiBabasResponse](ctx, s, http.MethodGet, "/__api/babas?folder="+here+"&all=1", nil, "Failed to list babas")
	if err != nil {
		return 1, err
	}

	seen := overviewJSON{
		Voss:     &overviewVossJSON{Address: status.Address, URL: fmt.Sprintf("http://localhost:%d/", s.voss.Port)},
		Folder:   s.folder,
		Notices:  babas.Notices,
		Babas:    []contracts.ApiBabaSummary{},
		Tools:    tools.Tools,
		Commands: howToAct,
	}
	for _, baba := range babas.Babas {
		switch {
		case baba.Status != contracts.BabaAsleep || baba.Open && baba.Waits != "":
			seen.Babas = append(seen.Babas, baba)
		case baba.Folder == s.folder && !baba.RunsElsewhere:
			seen.Asleep++
		}
	}
	if s.Flags.JSON {
		return 0, writeJSON(s.Stdout, seen)
	}
	s.showOverview(seen)
	return 0, nil
}

func (s *session) overviewWithoutVoss() (int, error) {
	if s.Flags.JSON {
		return 0, writeJSON(s.Stdout, overviewJSON{
			Folder: s.folder, Notices: []contracts.BabaNotice{}, Babas: []contracts.ApiBabaSummary{}, Tools: []contracts.ApiToolSummary{}, Commands: howToStart,
		})
	}
	fmt.Fprintf(s.Stdout, "You are in the folder %s. No voss runs, so no baba does.\n", s.folder)
	fmt.Fprintln(s.Stdout, "The voss is the program that runs tools. It keeps each session with a tool as a baba.")
	fmt.Fprintln(s.Stdout, "\nStart the voss with `baba voss start`, then run `baba` again to see the babas and the tools.")
	return 0, nil
}

func (s *session) showOverview(seen overviewJSON) {
	say := func(format string, args ...any) { fmt.Fprintf(s.Stdout, format+"\n", args...) }
	if notices := core.FormatNotices(seen.Notices); notices != "" {
		say("%s\n", notices)
	}
	say("You are at the voss %s, in the folder %s.", seen.Voss.Address, s.folder)
	say("A baba is one session with a tool. It keeps its state, and you and the person use the same one.")

	if len(seen.Babas) == 0 {
		say("\nNo baba runs.")
	} else {
		say("\nBabas that run, those of this folder first:")
	}
	for _, baba := range seen.Babas {
		line := fmt.Sprintf("  %s  %s  [%s]", callName(baba), baba.Tool, baba.Status)
		if baba.Title != "" {
			line += fmt.Sprintf("  %q", baba.Title)
		}
		if baba.Folder != s.folder {
			line += "  in " + baba.Folder
		}
		say("%s", line)
		if baba.Waits != "" {
			say("      %s", waitsLine(baba.Waits))
		}
	}
	if seen.Asleep > 0 {
		say("Asleep in this folder: %d. `baba list --all` shows them, and reading one wakes it.", seen.Asleep)
	}

	usable, broken := []string{}, 0
	for _, tool := range seen.Tools {
		if tool.Broken != "" {
			broken++
			continue
		}
		usable = append(usable, toolLine(tool))
	}
	if len(usable) == 0 {
		say("\nNo tool can start a baba in this folder.")
	} else {
		say("\nTools that can start a baba here:\n%s", strings.Join(usable, "\n"))
	}
	if broken > 0 {
		say("Broken: %d. `baba tools` says why.", broken)
	}

	say("\nHow to act:")
	for _, command := range seen.Commands {
		say("  %-44s%s", command.Run, command.Does)
	}
	say("`baba --help` lists every command.")
}

// callName is what a command can call a baba: its name, as its address writes it where the two differ.
func callName(baba contracts.ApiBabaSummary) string {
	word := baba.Address[strings.LastIndexByte(baba.Address, '/')+1:]
	if strings.EqualFold(word, baba.Name) || word == "" {
		return baba.Name
	}
	return word
}
