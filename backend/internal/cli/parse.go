// Reads the arguments of the baba command: commands, flags, key=value payloads, and the steps of -e.
package cli

import (
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// commandKind identifies the parsed top-level CLI command.
type commandKind string

const (
	commandOverview  commandKind = "overview"
	commandHelp      commandKind = "help"
	commandVersion   commandKind = "version"
	commandService   commandKind = "service"
	commandVoss      commandKind = "voss"
	commandTools     commandKind = "tools"
	commandList      commandKind = "list"
	commandNew       commandKind = "new"
	commandFork      commandKind = "fork"
	commandOpen      commandKind = "open"
	commandGive      commandKind = "give"
	commandClose     commandKind = "close"
	commandReload    commandKind = "reload"
	commandUndo      commandKind = "undo"
	commandSnapshots commandKind = "snapshots"
	commandReset     commandKind = "reset"
	commandRename    commandKind = "rename"
	commandAvatar    commandKind = "avatar"
	commandDiagnose  commandKind = "diagnose"
	commandJournal   commandKind = "journal"
	commandBatch     commandKind = "batch"
	commandView      commandKind = "view"
	commandAct       commandKind = "act"
)

// flags holds global and command-shared CLI flags.
type flags struct {
	JSON    bool
	Full    bool
	All     bool
	Gen     *int
	DataDir string
	Port    *int
	Folder  string
}

// command is the structured result of parsing CLI arguments.
type command struct {
	Kind       commandKind
	Subcommand string
	Foreground bool
	BabaID     string
	Text       string
	Route      string
	Action     string
	Payload    any
	Steps      []contracts.ApiBatchStep
	// SnapshotGen names a snapshot, or is nil: to undo that is the newest one, and to fork the present state.
	SnapshotGen *int
	Flags       flags
}

var scalarNumberRe = regexp.MustCompile(`^-?\d+(?:\.\d+)?$`)

// tokenizeExpression splits a shell-like -e expression into tokens respecting single/double quotes and backslash escapes.
func tokenizeExpression(expr string) []string {
	tokens := make([]string, 0)
	var current strings.Builder
	var quote rune
	escaped := false

	for _, ch := range expr {
		if escaped {
			current.WriteRune(ch)
			escaped = false
			continue
		}
		if ch == '\\' && quote != '\'' {
			escaped = true
			continue
		}
		if quote != 0 {
			if ch == quote {
				quote = 0
			} else {
				current.WriteRune(ch)
			}
			continue
		}
		if ch == '\'' || ch == '"' {
			quote = ch
			continue
		}
		if unicode.IsSpace(ch) {
			if current.Len() > 0 {
				tokens = append(tokens, current.String())
				current.Reset()
			}
			continue
		}
		current.WriteRune(ch)
	}

	if current.Len() > 0 {
		tokens = append(tokens, current.String())
	}

	return tokens
}

func parseScalarValue(raw string) any {
	switch raw {
	case "true":
		return true
	case "false":
		return false
	case "null":
		return nil
	}

	if scalarNumberRe.MatchString(raw) {
		if n, err := strconv.ParseFloat(raw, 64); err == nil {
			return n
		}
	}

	if (strings.HasPrefix(raw, "{") && strings.HasSuffix(raw, "}")) ||
		(strings.HasPrefix(raw, "[") && strings.HasSuffix(raw, "]")) {
		var parsed any
		if err := json.Unmarshal([]byte(raw), &parsed); err == nil {
			return parsed
		}
	}

	return raw
}

// parsePayloadTokens parses JSON object/array payloads, key=value pairs, or single scalar values.
func parsePayloadTokens(tokens []string) (any, error) {
	if len(tokens) == 0 {
		return nil, nil
	}

	if len(tokens) == 1 {
		single := tokens[0]
		if strings.HasPrefix(single, "{") || strings.HasPrefix(single, "[") {
			var parsed any
			if err := json.Unmarshal([]byte(single), &parsed); err != nil {
				return nil, fmt.Errorf("Invalid JSON payload: %s", single)
			}
			return parsed, nil
		}
	}

	obj := make(map[string]any, len(tokens))
	matchedKv := false

	for _, token := range tokens {
		eq := strings.IndexByte(token, '=')
		if eq > 0 {
			matchedKv = true
			key := token[:eq]
			val := token[eq+1:]
			obj[key] = parseScalarValue(val)
		} else if len(tokens) == 1 {
			return parseScalarValue(token), nil
		} else {
			return nil, fmt.Errorf("Expected key=value pair or JSON payload, got %q", token)
		}
	}

	if matchedKv {
		return obj, nil
	}
	return nil, nil
}

// parseBabaInvocation parses a single baba view or act invocation into an ApiBatchStep.
func parseBabaInvocation(tokens []string, full bool) (contracts.ApiBatchStep, error) {
	if len(tokens) == 0 || tokens[0] == "" {
		return contracts.ApiBatchStep{}, errors.New("Missing babaId in expression")
	}

	babaID := tokens[0]
	if len(tokens) == 1 {
		return contracts.ApiBatchStep{
			Kind:   "view",
			BabaID: babaID,
			Route:  "/",
			Full:   full,
		}, nil
	}

	second := tokens[1]
	if strings.HasPrefix(second, "/") {
		if len(tokens) == 2 {
			return contracts.ApiBatchStep{
				Kind:   "view",
				BabaID: babaID,
				Route:  second,
				Full:   full,
			}, nil
		}

		payload, err := parsePayloadTokens(tokens[3:])
		if err != nil {
			return contracts.ApiBatchStep{}, err
		}
		return contracts.ApiBatchStep{
			Kind:    "act",
			BabaID:  babaID,
			Action:  tokens[2],
			Route:   second,
			Payload: payload,
		}, nil
	}

	payload, err := parsePayloadTokens(tokens[2:])
	if err != nil {
		return contracts.ApiBatchStep{}, err
	}
	return contracts.ApiBatchStep{
		Kind:    "act",
		BabaID:  babaID,
		Action:  second,
		Payload: payload,
	}, nil
}

func parseNonNegativeInt(raw, flagName string) (int, error) {
	parsed, err := strconv.Atoi(raw)
	if err != nil || parsed < 0 {
		return 0, fmt.Errorf("Invalid %s value: %s", flagName, raw)
	}
	return parsed, nil
}

// parseArgs parses argv (excluding executable name) into a structured command.
func parseArgs(argv []string) (command, error) {
	var set flags
	foreground := false
	showHelp := false
	showVersion := false
	var batchExpressions []string
	var positional []string

	i := 0
	next := func(missing string) (string, error) {
		i++
		if i >= len(argv) || argv[i] == "" {
			return "", errors.New("Missing " + missing)
		}
		return argv[i], nil
	}
	for ; i < len(argv); i++ {
		arg := argv[i]
		switch arg {
		case "--help", "-h":
			showHelp = true
		case "--version", "-v":
			showVersion = true
		case "--json":
			set.JSON = true
		case "--full":
			set.Full = true
		case "--all":
			set.All = true
		case "--foreground":
			foreground = true
		case "--gen":
			value, err := next("value for --gen")
			if err != nil {
				return command{}, err
			}
			parsed, err := parseNonNegativeInt(value, "--gen")
			if err != nil {
				return command{}, err
			}
			set.Gen = &parsed
		case "--data":
			value, err := next("value for --data")
			if err != nil {
				return command{}, err
			}
			set.DataDir = value
		case "--port":
			value, err := next("value for --port")
			if err != nil {
				return command{}, err
			}
			parsed, err := strconv.Atoi(value)
			if err != nil || parsed < 0 || parsed > 65535 {
				return command{}, fmt.Errorf("Invalid --port value: %s", value)
			}
			set.Port = &parsed
		case "--folder":
			value, err := next("value for --folder")
			if err != nil {
				return command{}, err
			}
			set.Folder = value
		case "-e":
			value, err := next("expression for -e")
			if err != nil {
				return command{}, err
			}
			batchExpressions = append(batchExpressions, value)
		default:
			positional = append(positional, arg)
		}
	}

	if showHelp {
		return command{Kind: commandHelp, Flags: set}, nil
	}
	if showVersion {
		return command{Kind: commandVersion, Flags: set}, nil
	}

	if len(batchExpressions) > 0 {
		steps := make([]contracts.ApiBatchStep, 0, len(batchExpressions))
		for _, expr := range batchExpressions {
			tokens := tokenizeExpression(expr)
			stepFull := set.Full
			filtered := make([]string, 0, len(tokens))

			for j := 0; j < len(tokens); j++ {
				tok := tokens[j]
				if tok == "--full" {
					stepFull = true
					continue
				}
				if tok == "--gen" {
					if j+1 >= len(tokens) || tokens[j+1] == "" {
						return command{}, errors.New("Missing value for --gen in -e expression")
					}
					parsed, err := parseNonNegativeInt(tokens[j+1], "--gen")
					if err != nil {
						return command{}, err
					}
					if set.Gen == nil {
						set.Gen = &parsed
					}
					j++
					continue
				}
				filtered = append(filtered, tok)
			}

			step, err := parseBabaInvocation(filtered, stepFull)
			if err != nil {
				return command{}, err
			}
			steps = append(steps, step)
		}

		return command{
			Kind:  commandBatch,
			Steps: steps,
			Flags: set,
		}, nil
	}

	if len(positional) == 0 {
		return command{Kind: commandOverview, Flags: set}, nil
	}

	head := positional[0]
	switch head {
	case "list":
		return command{Kind: commandList, Flags: set}, nil

	case "tools":
		return command{Kind: commandTools, Flags: set}, nil

	case "service":
		sub := "status"
		if len(positional) > 1 && positional[1] != "" {
			sub = positional[1]
		}
		if sub != "status" && sub != "install" && sub != "remove" {
			return command{}, fmt.Errorf("Unknown service subcommand: %s. Expected status | install | remove", sub)
		}
		return command{
			Kind:       commandService,
			Subcommand: sub,
			Flags:      set,
		}, nil

	case "voss":
		sub := ""
		if len(positional) > 1 {
			sub = positional[1]
		}
		if sub != "start" && sub != "stop" && sub != "status" && sub != "restart" {
			if sub == "" {
				sub = "(missing)"
			}
			return command{}, fmt.Errorf("Unknown voss subcommand: %s. Expected start | stop | status | restart", sub)
		}
		return command{
			Kind:       commandVoss,
			Subcommand: sub,
			Foreground: foreground,
			Flags:      set,
		}, nil

	case "open":
		if len(positional) > 2 {
			return command{}, errors.New("Usage: baba open [babaId]")
		}
		cmd := command{Kind: commandOpen, Flags: set}
		if len(positional) == 2 {
			cmd.BabaID = positional[1]
		}
		return cmd, nil

	case "new":
		if len(positional) != 2 || positional[1] == "" {
			return command{}, errors.New("Usage: baba new <tool or file> [--folder <dir>]. `baba tools` lists the tools of this folder")
		}
		return command{Kind: commandNew, Text: positional[1], Flags: set}, nil

	case "give":
		if len(positional) != 3 || positional[1] == "" || positional[2] == "" {
			return command{}, errors.New("Usage: baba give <babaId> <file>. `baba new <file>` starts a baba from a file")
		}
		return command{Kind: commandGive, BabaID: positional[1], Text: positional[2], Flags: set}, nil

	case "close", "reload", "reset", "snapshots":
		if len(positional) < 2 || positional[1] == "" {
			return command{}, fmt.Errorf("Usage: baba %s <babaId>", head)
		}
		return command{Kind: commandKind(head), BabaID: positional[1], Flags: set}, nil

	case "undo", "fork":
		if len(positional) < 2 || len(positional) > 3 || positional[1] == "" {
			return command{}, fmt.Errorf("Usage: baba %s <babaId> [gen]", head)
		}
		cmd := command{Kind: commandKind(head), BabaID: positional[1], Flags: set}
		if len(positional) == 3 {
			gen, err := strconv.Atoi(positional[2])
			if err != nil || gen < 0 {
				return command{}, fmt.Errorf("Not a gen: %s. `baba snapshots %s` lists them", positional[2], positional[1])
			}
			cmd.SnapshotGen = &gen
		}
		return cmd, nil

	case "rename":
		if len(positional) < 3 || positional[1] == "" {
			return command{}, errors.New(`Usage: baba rename <babaId> "<name>" ("" brings back the name from birth)`)
		}
		return command{
			Kind:   commandRename,
			BabaID: positional[1],
			Text:   strings.Join(positional[2:], " "),
			Flags:  set,
		}, nil

	case "avatar":
		if len(positional) < 2 || len(positional) > 3 || positional[1] == "" {
			return command{}, errors.New("Usage: baba avatar <babaId> [file.svg] (without a file it draws a new one)")
		}
		cmd := command{Kind: commandAvatar, BabaID: positional[1], Flags: set}
		if len(positional) == 3 {
			cmd.Text = positional[2]
		}
		return cmd, nil

	case "diagnose":
		babaID := ""
		if len(positional) > 1 {
			babaID = positional[1]
		}
		return command{
			Kind:   commandDiagnose,
			BabaID: babaID,
			Flags:  set,
		}, nil
	}

	// `baba journal` reads the journal of this folder; `baba <babaId|tool> journal [text...]` reads or appends.
	if head == "journal" && len(positional) == 1 {
		return command{Kind: commandJournal, Flags: set}, nil
	}
	if len(positional) >= 2 && positional[1] == "journal" {
		return command{
			Kind:   commandJournal,
			BabaID: head,
			Text:   strings.Join(positional[2:], " "),
			Flags:  set,
		}, nil
	}

	step, err := parseBabaInvocation(positional, set.Full)
	if err != nil {
		return command{}, err
	}

	if step.Kind == "view" {
		return command{
			Kind:   commandView,
			BabaID: step.BabaID,
			Route:  step.Route,
			Flags:  set,
		}, nil
	}

	return command{
		Kind:    commandAct,
		BabaID:  step.BabaID,
		Action:  step.Action,
		Route:   step.Route,
		Payload: step.Payload,
		Flags:   set,
	}, nil
}
