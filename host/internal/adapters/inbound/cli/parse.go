// The command line as data: flags, arguments, batch steps, and the values of a payload.
package cli

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/ports"
)

// input is a parsed command line.
type input struct {
	args  []string
	flags map[string]string
	batch []string // the steps given with -e
}

var (
	globalFlags = []string{"host", "token", "json", "workdir"}
	valueFlags  = []string{"host", "token", "workdir", "name", "title", "since", "gen", "data", "route", "timeout", "skill", "session", "kind", "limit", "port"}
	plainFlags  = []string{"json", "all", "unnamed", "check", "help", "version"}
)

// parse splits arguments and flags, which can come in any order. After "--" everything is an argument.
func parse(args []string) (input, error) {
	in := input{flags: map[string]string{}}
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if arg == "--" {
			in.args = append(in.args, args[i+1:]...)
			break
		}
		switch arg {
		case "-h":
			arg = "--help"
		case "-v":
			arg = "--version"
		}
		if arg == "-e" {
			if i++; i == len(args) {
				return in, errors.New(`-e needs a step: -e "<ref> [route] <action> [key=val ...]"`)
			}
			in.batch = append(in.batch, args[i])
			continue
		}
		if !strings.HasPrefix(arg, "-") || arg == "-" {
			in.args = append(in.args, arg)
			continue
		}
		name, value, inline := strings.Cut(strings.TrimPrefix(arg, "--"), "=")
		_, twice := in.flags[name]
		switch {
		case !strings.HasPrefix(arg, "--"):
			return in, fmt.Errorf("unknown flag %s", arg)
		case twice:
			return in, fmt.Errorf("--%s is given twice", name)
		case slices.Contains(plainFlags, name) && !inline:
			in.flags[name] = "true"
		case slices.Contains(plainFlags, name):
			return in, fmt.Errorf("--%s takes no value", name)
		case !slices.Contains(valueFlags, name):
			return in, fmt.Errorf("unknown flag --%s", name)
		case inline:
			in.flags[name] = value
		default:
			if i++; i == len(args) {
				return in, fmt.Errorf("--%s needs a value", name)
			}
			in.flags[name] = args[i]
		}
	}
	return in, nil
}

func (in input) arg(i int) string {
	if i < len(in.args) {
		return in.args[i]
	}
	return ""
}

func (in input) flag(name string) string { return in.flags[name] }

func (in input) has(name string) bool {
	_, given := in.flags[name]
	return given
}

// only rejects flags that a command does not take, rather than leaving them without effect.
func (in input) only(command string, allowed ...string) error {
	var unknown []string
	for name := range in.flags {
		if !slices.Contains(globalFlags, name) && !slices.Contains(allowed, name) {
			unknown = append(unknown, "--"+name)
		}
	}
	if len(unknown) > 0 {
		slices.Sort(unknown)
		return fmt.Errorf("%s does not take %s", command, strings.Join(unknown, ", "))
	}
	return nil
}

// number reads a flag that is a gen or a count. It returns nil when the flag is not given.
func (in input) number(name string) (*int, error) {
	if !in.has(name) {
		return nil, nil
	}
	return wholeNumber("--"+name, in.flag(name))
}

func wholeNumber(what, raw string) (*int, error) {
	value, err := strconv.Atoi(raw)
	if err != nil || value < 0 {
		return nil, fmt.Errorf("%s must be a whole number of 0 or more, not %q", what, raw)
	}
	return &value, nil
}

// parseStep reads "[route] <action> [key=val ...]" with the value of --data. The action is empty when there is none.
func parseStep(args []string, data string, hasData bool, stdin io.Reader) (ports.ActStep, error) {
	var step ports.ActStep
	if len(args) > 0 && strings.HasPrefix(args[0], "/") {
		step.Route, args = args[0], args[1:]
	}
	if len(args) == 0 {
		if hasData {
			return step, errors.New("--data needs an action")
		}
		return step, nil
	}
	step.Action, args = args[0], args[1:]
	if strings.Contains(step.Action, "=") {
		return step, fmt.Errorf("%q comes before any action", step.Action)
	}
	if hasData {
		if len(args) > 0 {
			return step, errors.New("a payload is key=val pairs or --data, not both")
		}
		if data == "-" {
			raw, err := io.ReadAll(stdin)
			if err != nil {
				return step, err
			}
			data = string(raw)
		}
		if !json.Valid([]byte(data)) {
			return step, errors.New("--data must be JSON")
		}
		step.Payload = json.RawMessage(data)
		return step, nil
	}
	if len(args) == 0 {
		return step, nil
	}
	payload := map[string]any{}
	for _, pair := range args {
		key, value, ok := strings.Cut(pair, "=")
		if !ok || key == "" {
			return step, fmt.Errorf("%q must be key=val", pair)
		}
		if _, twice := payload[key]; twice {
			return step, fmt.Errorf("%s is given twice", key)
		}
		payload[key] = coerce(value)
	}
	step.Payload = payload
	return step, nil
}

// maxExact is the largest number up to which a program can tell every whole number apart.
const maxExact = 1 << 53

// coerce reads a value as JSON where it is JSON, and as a string otherwise. A whole number too large for a program to hold
// exactly, such as an id, stays a string.
func coerce(value string) any {
	raw := json.RawMessage(value)
	if value == "" || strings.TrimSpace(value) != value || !json.Valid(raw) {
		return value
	}
	if number, err := strconv.ParseFloat(value, 64); err == nil {
		if !strings.ContainsAny(value, ".eE") && (number > maxExact || number < -maxExact) {
			return value
		}
	}
	return raw
}

// splitWords splits a step as a shell would: at white space, except in quotes or after a backslash.
func splitWords(line string) ([]string, error) {
	var words []string
	var word strings.Builder
	started := false
	var quote rune
	escaped := false
	for _, r := range line {
		switch {
		case escaped:
			if quote == '"' && r != '"' && r != '\\' {
				word.WriteRune('\\')
			}
			word.WriteRune(r)
			escaped = false
		case r == '\\' && quote != '\'':
			escaped, started = true, true
		case quote != 0 && r == quote:
			quote = 0
		case quote != 0:
			word.WriteRune(r)
		case r == '\'' || r == '"':
			quote, started = r, true
		case r == ' ' || r == '\t' || r == '\n':
			if started {
				words = append(words, word.String())
				word.Reset()
				started = false
			}
		default:
			word.WriteRune(r)
			started = true
		}
	}
	if quote != 0 || escaped {
		return nil, fmt.Errorf("a quote does not end in %q", line)
	}
	if started {
		words = append(words, word.String())
	}
	return words, nil
}
