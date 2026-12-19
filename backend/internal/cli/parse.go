// Pure CLI argument parser, key=value payload parser, and -e batch expression parser for baba.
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

// CommandKind identifies the parsed top-level CLI command.
type CommandKind string

const (
	CommandHelp      CommandKind = "help"
	CommandVersion   CommandKind = "version"
	CommandService   CommandKind = "service"
	CommandDaemon    CommandKind = "daemon"
	CommandSkills    CommandKind = "skills"
	CommandTasks     CommandKind = "tasks"
	CommandOpen      CommandKind = "open"
	CommandClose     CommandKind = "close"
	CommandReload    CommandKind = "reload"
	CommandSnapshot  CommandKind = "snapshot"
	CommandSnapshots CommandKind = "snapshots"
	CommandRestore   CommandKind = "restore"
	CommandReset     CommandKind = "reset"
	CommandPermit    CommandKind = "permit"
	CommandRevoke    CommandKind = "revoke"
	CommandDiagnose  CommandKind = "diagnose"
	CommandJournal   CommandKind = "journal"
	CommandBatch     CommandKind = "batch"
	CommandView      CommandKind = "view"
	CommandAct       CommandKind = "act"
)

// CommonCliFlags holds global and command-shared CLI flags.
type CommonCliFlags struct {
	JSON       bool
	Full       bool
	All        bool
	Headless   bool
	ID         string
	Gen        *int
	Home       string
	Port       *int
	ProjectDir string
}

// ParsedCliCommand is the structured result of parsing CLI arguments.
type ParsedCliCommand struct {
	Kind       CommandKind
	Subcommand string
	Foreground bool
	Skill      string
	TaskID     string
	SnapshotID string
	Label      string
	Text       string
	Route      string
	Handle     string
	Payload    any
	Steps      []contracts.ApiBatchStep
	Flags      CommonCliFlags
}

var scalarNumberRe = regexp.MustCompile(`^-?\d+(?:\.\d+)?$`)

// TokenizeExpression splits a shell-like -e expression into tokens respecting single/double quotes and backslash escapes.
func TokenizeExpression(expr string) []string {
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

// ParsePayloadTokens parses JSON object/array payloads, key=value pairs, or single scalar values.
func ParsePayloadTokens(tokens []string) (any, error) {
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

// ParseTaskInvocation parses a single task view or act invocation into an ApiBatchStep.
func ParseTaskInvocation(tokens []string, full bool) (contracts.ApiBatchStep, error) {
	if len(tokens) == 0 || tokens[0] == "" {
		return contracts.ApiBatchStep{}, errors.New("Missing taskId in expression")
	}

	taskID := tokens[0]
	if len(tokens) == 1 {
		return contracts.ApiBatchStep{
			Kind:   "view",
			TaskID: taskID,
			Route:  "/",
			Full:   full,
		}, nil
	}

	second := tokens[1]
	if second == "act" {
		if len(tokens) < 3 || tokens[2] == "" {
			return contracts.ApiBatchStep{}, fmt.Errorf("Missing handle after %q", taskID+" act")
		}
		payload, err := ParsePayloadTokens(tokens[3:])
		if err != nil {
			return contracts.ApiBatchStep{}, err
		}
		return contracts.ApiBatchStep{
			Kind:    "act",
			TaskID:  taskID,
			Handle:  tokens[2],
			Payload: payload,
		}, nil
	}

	if strings.HasPrefix(second, "/") {
		if len(tokens) == 2 {
			return contracts.ApiBatchStep{
				Kind:   "view",
				TaskID: taskID,
				Route:  second,
				Full:   full,
			}, nil
		}

		third := tokens[2]
		if third == "act" {
			if len(tokens) < 4 || tokens[3] == "" {
				return contracts.ApiBatchStep{}, fmt.Errorf("Missing handle after %q", taskID+" "+second+" act")
			}
			payload, err := ParsePayloadTokens(tokens[4:])
			if err != nil {
				return contracts.ApiBatchStep{}, err
			}
			return contracts.ApiBatchStep{
				Kind:    "act",
				TaskID:  taskID,
				Handle:  tokens[3],
				Route:   second,
				Payload: payload,
			}, nil
		}

		payload, err := ParsePayloadTokens(tokens[3:])
		if err != nil {
			return contracts.ApiBatchStep{}, err
		}
		return contracts.ApiBatchStep{
			Kind:    "act",
			TaskID:  taskID,
			Handle:  third,
			Route:   second,
			Payload: payload,
		}, nil
	}

	payload, err := ParsePayloadTokens(tokens[2:])
	if err != nil {
		return contracts.ApiBatchStep{}, err
	}
	return contracts.ApiBatchStep{
		Kind:    "act",
		TaskID:  taskID,
		Handle:  second,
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

// ParseCliArgs parses argv (excluding executable name) into a structured ParsedCliCommand.
func ParseCliArgs(argv []string) (ParsedCliCommand, error) {
	var flags CommonCliFlags
	foreground := false
	showHelp := false
	showVersion := false
	var batchExpressions []string
	var positional []string

	for i := 0; i < len(argv); i++ {
		arg := argv[i]
		switch arg {
		case "--help", "-h":
			showHelp = true
		case "--version", "-v":
			showVersion = true
		case "--json":
			flags.JSON = true
		case "--full":
			flags.Full = true
		case "--all":
			flags.All = true
		case "--headless":
			flags.Headless = true
		case "--foreground":
			foreground = true
		case "--id":
			if i+1 >= len(argv) || argv[i+1] == "" {
				return ParsedCliCommand{}, errors.New("Missing value for --id")
			}
			flags.ID = argv[i+1]
			i++
		case "--gen":
			if i+1 >= len(argv) || argv[i+1] == "" {
				return ParsedCliCommand{}, errors.New("Missing value for --gen")
			}
			parsed, err := parseNonNegativeInt(argv[i+1], "--gen")
			if err != nil {
				return ParsedCliCommand{}, err
			}
			flags.Gen = &parsed
			i++
		case "--home":
			if i+1 >= len(argv) || argv[i+1] == "" {
				return ParsedCliCommand{}, errors.New("Missing value for --home")
			}
			flags.Home = argv[i+1]
			i++
		case "--port":
			if i+1 >= len(argv) || argv[i+1] == "" {
				return ParsedCliCommand{}, errors.New("Missing value for --port")
			}
			parsed, err := strconv.Atoi(argv[i+1])
			if err != nil || parsed < 0 || parsed > 65535 {
				return ParsedCliCommand{}, fmt.Errorf("Invalid --port value: %s", argv[i+1])
			}
			flags.Port = &parsed
			i++
		case "--project":
			if i+1 >= len(argv) || argv[i+1] == "" {
				return ParsedCliCommand{}, errors.New("Missing value for --project")
			}
			flags.ProjectDir = argv[i+1]
			i++
		case "-e":
			if i+1 >= len(argv) || argv[i+1] == "" {
				return ParsedCliCommand{}, errors.New("Missing expression for -e")
			}
			batchExpressions = append(batchExpressions, argv[i+1])
			i++
		default:
			positional = append(positional, arg)
		}
	}

	if showHelp {
		return ParsedCliCommand{Kind: CommandHelp, Flags: flags}, nil
	}
	if showVersion {
		return ParsedCliCommand{Kind: CommandVersion, Flags: flags}, nil
	}

	if len(batchExpressions) > 0 {
		steps := make([]contracts.ApiBatchStep, 0, len(batchExpressions))
		for _, expr := range batchExpressions {
			tokens := TokenizeExpression(expr)
			stepFull := flags.Full
			filtered := make([]string, 0, len(tokens))

			for j := 0; j < len(tokens); j++ {
				tok := tokens[j]
				if tok == "--full" {
					stepFull = true
					continue
				}
				if tok == "--gen" {
					if j+1 >= len(tokens) || tokens[j+1] == "" {
						return ParsedCliCommand{}, errors.New("Missing value for --gen in -e expression")
					}
					parsed, err := parseNonNegativeInt(tokens[j+1], "--gen")
					if err != nil {
						return ParsedCliCommand{}, err
					}
					if flags.Gen == nil {
						flags.Gen = &parsed
					}
					j++
					continue
				}
				filtered = append(filtered, tok)
			}

			step, err := ParseTaskInvocation(filtered, stepFull)
			if err != nil {
				return ParsedCliCommand{}, err
			}
			steps = append(steps, step)
		}

		return ParsedCliCommand{
			Kind:  CommandBatch,
			Steps: steps,
			Flags: flags,
		}, nil
	}

	if len(positional) == 0 {
		return ParsedCliCommand{Kind: CommandHelp, Flags: flags}, nil
	}

	head := positional[0]
	switch head {
	case "tasks", "ls", "/":
		return ParsedCliCommand{Kind: CommandTasks, Flags: flags}, nil

	case "skills":
		return ParsedCliCommand{Kind: CommandSkills, Flags: flags}, nil

	case "service":
		sub := "status"
		if len(positional) > 1 && positional[1] != "" {
			sub = positional[1]
		}
		if sub != "status" && sub != "install" && sub != "remove" {
			return ParsedCliCommand{}, fmt.Errorf("Unknown service subcommand: %s. Expected status | install | remove", sub)
		}
		return ParsedCliCommand{
			Kind:       CommandService,
			Subcommand: sub,
			Flags:      flags,
		}, nil

	case "daemon":
		sub := ""
		if len(positional) > 1 {
			sub = positional[1]
		}
		if sub != "start" && sub != "stop" && sub != "status" && sub != "restart" {
			if sub == "" {
				sub = "(missing)"
			}
			return ParsedCliCommand{}, fmt.Errorf("Unknown daemon subcommand: %s. Expected start | stop | status | restart", sub)
		}
		return ParsedCliCommand{
			Kind:       CommandDaemon,
			Subcommand: sub,
			Foreground: foreground,
			Flags:      flags,
		}, nil

	case "open":
		skill := ""
		if len(positional) > 1 {
			skill = positional[1]
		}
		return ParsedCliCommand{
			Kind:  CommandOpen,
			Skill: skill,
			Flags: flags,
		}, nil

	case "close":
		if len(positional) < 2 || positional[1] == "" {
			return ParsedCliCommand{}, errors.New("Usage: baba close <taskId>")
		}
		return ParsedCliCommand{
			Kind:   CommandClose,
			TaskID: positional[1],
			Flags:  flags,
		}, nil

	case "reload":
		if len(positional) < 2 || positional[1] == "" {
			return ParsedCliCommand{}, errors.New("Usage: baba reload <taskId>")
		}
		return ParsedCliCommand{
			Kind:   CommandReload,
			TaskID: positional[1],
			Flags:  flags,
		}, nil

	case "snapshot":
		if len(positional) < 2 || positional[1] == "" {
			return ParsedCliCommand{}, errors.New("Usage: baba snapshot <taskId> [label...]")
		}
		label := ""
		if len(positional) > 2 {
			label = strings.Join(positional[2:], " ")
		}
		return ParsedCliCommand{
			Kind:   CommandSnapshot,
			TaskID: positional[1],
			Label:  label,
			Flags:  flags,
		}, nil

	case "snapshots":
		if len(positional) < 2 || positional[1] == "" {
			return ParsedCliCommand{}, errors.New("Usage: baba snapshots <taskId>")
		}
		return ParsedCliCommand{
			Kind:   CommandSnapshots,
			TaskID: positional[1],
			Flags:  flags,
		}, nil

	case "restore":
		if len(positional) < 3 || positional[1] == "" || positional[2] == "" {
			return ParsedCliCommand{}, errors.New("Usage: baba restore <taskId> <snapshotId>")
		}
		return ParsedCliCommand{
			Kind:       CommandRestore,
			TaskID:     positional[1],
			SnapshotID: positional[2],
			Flags:      flags,
		}, nil

	case "reset":
		if len(positional) < 2 || positional[1] == "" {
			return ParsedCliCommand{}, errors.New("Usage: baba reset <taskId>")
		}
		return ParsedCliCommand{
			Kind:   CommandReset,
			TaskID: positional[1],
			Flags:  flags,
		}, nil

	case "pack":
		return ParsedCliCommand{}, errors.New("`baba pack` is not built into the Go host binary; build skill dist/ bundles with your skill toolchain")

	case "permit":
		if len(positional) < 2 || positional[1] == "" {
			return ParsedCliCommand{}, errors.New("Usage: baba permit <skill>")
		}
		return ParsedCliCommand{
			Kind:  CommandPermit,
			Skill: positional[1],
			Flags: flags,
		}, nil

	case "revoke":
		if len(positional) < 2 || positional[1] == "" {
			return ParsedCliCommand{}, errors.New("Usage: baba revoke <skill>")
		}
		return ParsedCliCommand{
			Kind:  CommandRevoke,
			Skill: positional[1],
			Flags: flags,
		}, nil

	case "diagnose":
		taskID := ""
		if len(positional) > 1 {
			taskID = positional[1]
		}
		return ParsedCliCommand{
			Kind:   CommandDiagnose,
			TaskID: taskID,
			Flags:  flags,
		}, nil
	}

	// `baba journal` reads the workspace journal; `baba <taskId|skill> journal [text...]` reads or appends.
	if head == "journal" && len(positional) == 1 {
		return ParsedCliCommand{Kind: CommandJournal, Flags: flags}, nil
	}
	if len(positional) >= 2 && positional[1] == "journal" {
		return ParsedCliCommand{
			Kind:   CommandJournal,
			TaskID: head,
			Text:   strings.Join(positional[2:], " "),
			Flags:  flags,
		}, nil
	}

	step, err := ParseTaskInvocation(positional, flags.Full)
	if err != nil {
		return ParsedCliCommand{}, err
	}

	if step.Kind == "view" {
		return ParsedCliCommand{
			Kind:   CommandView,
			TaskID: step.TaskID,
			Route:  step.Route,
			Flags:  flags,
		}, nil
	}

	return ParsedCliCommand{
		Kind:    CommandAct,
		TaskID:  step.TaskID,
		Handle:  step.Handle,
		Route:   step.Route,
		Payload: step.Payload,
		Flags:   flags,
	}, nil
}
