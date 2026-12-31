// Generate command help and typed JSON input from the local tool catalogue.
package player

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type Commands interface {
	Projects() map[string]string
	Tools(string) []domain.Tool
	InvokeCLI(context.Context, string, string, string, json.RawMessage) (json.RawMessage, error)
}

// The words that a command with a consequence begins with.
var consequences = flagsOf(domain.Consequence{Destroys: "-", Reaches: "-", Costs: "-"})

var checkoutKey = regexp.MustCompile("^[a-z0-9]+(-[a-z0-9]+)*$")

// At finds the machine that a command names with `--at`, and the words that the instance there reads.
// Without one the machine is empty and the command is for this instance.
func At(args []string) (machine string, words []string, err error) {
	said := 0
	for said < len(args) && slices.Contains(consequences, args[said]) {
		said++
	}
	if said == len(args) || args[said] != "--at" {
		return "", args, nil
	}
	if said+1 == len(args) || args[said+1] == "" {
		return "", nil, errors.New("expected --at machine")
	}
	return args[said+1], slices.Concat(args[:said], args[said+2:]), nil
}

func Command(ctx context.Context, p Commands, args []string, w io.Writer) error {
	said := 0
	for said < len(args) && slices.Contains(consequences, args[said]) {
		said++
	}
	words, args := args[:said], args[said:]
	scope, tree := "personal", ""
	projects := p.Projects()
	for _, id := range projects {
		if id == "project" {
			scope = id
			break
		}
	}
	if len(args) > 0 && args[0] == "--project" {
		if len(args) < 2 {
			return errors.New("expected --project name[@worktree]")
		}
		project, key, linked := strings.Cut(args[1], "@")
		scope = projects[project]
		if project == "personal" {
			scope = project
		}
		if scope == "" || linked && (!checkoutKey.MatchString(key) || len(key) > 515) {
			return errors.New("unknown project or invalid worktree")
		}
		tree = key
		args = args[2:]
	}
	list := p.Tools(scope)
	if len(args) == 0 || len(args) == 1 && (args[0] == "tools" || args[0] == "--help") {
		fmt.Fprintln(w, "voss [--destroys] [--reaches] [--costs] [--at machine] [--project name[@worktree]] <skill> <group> <method> [--help]")
		for _, t := range list {
			if t.CLI && (tree == "" || t.Checkout) {
				fmt.Fprintf(w, "  %s  %s\n", strings.Join(append(flagsOf(t.Consequence), strings.ReplaceAll(t.Name, ".", " ")), " "), t.Description)
			}
		}
		return nil
	}
	if len(args) < 3 {
		return errors.New("use voss tools for available operations")
	}
	name := strings.Join(args[:3], ".")
	var spec domain.Tool
	for _, t := range list {
		if t.Name == name && t.CLI {
			spec = t
			break
		}
	}
	if len(args) == 4 && args[3] == "--help" {
		if spec.Name == "" || tree != "" && !spec.Checkout {
			return errors.New("tool unavailable")
		}
		fmt.Fprintln(w, spec.Description)
		tell(w, spec.Consequence)
		fmt.Fprint(w, strings.Join(append([]string{"voss"}, flagsOf(spec.Consequence)...), " "), " [--project name[@worktree]] ", strings.Join(args[:3], " "))
		for _, k := range slices.Sorted(maps.Keys(spec.Input)) {
			typ, optional := strings.CutSuffix(spec.Input[k], "?")
			flag := "--" + flagOf(k) + " <" + typ + ">"
			if optional {
				flag = "[" + flag + "]"
			}
			fmt.Fprint(w, " ", flag)
		}
		_, err := fmt.Fprintln(w)
		return err
	}
	if spec.Name != "" && !slices.Equal(words, flagsOf(spec.Consequence)) {
		return begins(spec.Consequence)
	}
	input := map[string]any{}
	for flags := args[3:]; len(flags) > 0; flags = flags[2:] {
		key, ok := strings.CutPrefix(flags[0], "--")
		if !ok || len(flags) < 2 || key == "" {
			return errors.New("expected --field value")
		}
		for name := range spec.Input {
			if flagOf(name) == key {
				key = name
				break
			}
		}
		if _, exists := input[key]; exists {
			return errors.New("duplicate field")
		}
		raw := flags[1]
		switch strings.TrimSuffix(spec.Input[key], "?") {
		case "boolean":
			if raw == "true" || raw == "false" {
				input[key] = raw == "true"
			} else {
				input[key] = nil
			}
		case "number":
			n, err := strconv.ParseFloat(raw, 64)
			if err != nil || !json.Valid([]byte(raw)) {
				input[key] = nil
			} else {
				input[key] = n
			}
		default:
			input[key] = raw
		}
	}
	data, err := json.Marshal(input)
	if err != nil {
		return err
	}
	result, err := p.InvokeCLI(ctx, scope, tree, name, data)
	if err != nil {
		return err
	}
	_, err = fmt.Fprintln(w, string(result))
	return err
}

func flagsOf(c domain.Consequence) (flags []string) {
	for _, fact := range c.Facts() {
		flags = append(flags, fact.Flag)
	}
	return flags
}

func tell(w io.Writer, c domain.Consequence) {
	for _, fact := range c.Facts() {
		fmt.Fprintf(w, "%s: %s\n", fact.Meaning, fact.Sentence)
	}
}

// begins says how a command has to start, so that whoever writes or reads it knows what it leads to.
func begins(c domain.Consequence) error {
	flags := flagsOf(c)
	if len(flags) == 0 {
		return errors.New("Not started. This tool has no such consequence, so begin the command with: voss")
	}
	var text strings.Builder
	fmt.Fprintln(&text, "Not started.")
	tell(&text, c)
	fmt.Fprintf(&text, "To run it, begin the command with: voss %s", strings.Join(flags, " "))
	return errors.New(text.String())
}

// flagOf writes an input such as wasTitle the way a command line does, was-title.
func flagOf(name string) string {
	var flag strings.Builder
	for _, r := range name {
		if unicode.IsUpper(r) {
			flag.WriteByte('-')
		}
		flag.WriteRune(unicode.ToLower(r))
	}
	return flag.String()
}
