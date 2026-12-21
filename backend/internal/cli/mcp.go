// Local (stdio) MCP server exposing person-side page view, act, and wait tools to Claude artifacts (`baba mcp`).
package cli

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"sync"
)

const (
	mcpMaxMessageBytes = 8 << 20

	mcpInvalidRequest = -32600
	mcpMethodNotFound = -32601
	mcpInvalidParams  = -32602
	mcpParseError     = -32700
)

// Newest first: the first entry answers a client that asks for a version this server doesn't know.
var mcpProtocolVersions = []string{"2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"}

const mcpInstructions = "These tools connect a BabaVoss artifact page to the person's local BabaVoss. " +
	"They act as the person, so do not call them yourself: read and change pages with the `baba` CLI."

type mcpTool struct {
	Name        string         `json:"name"`
	Title       string         `json:"title"`
	Description string         `json:"description"`
	InputSchema map[string]any `json:"inputSchema"`
	Annotations map[string]any `json:"annotations"`

	path string
}

func mcpObjectSchema(required []string, properties map[string]any) map[string]any {
	return map[string]any{
		"type":                 "object",
		"properties":           properties,
		"required":             required,
		"additionalProperties": false,
	}
}

func mcpTools() []mcpTool {
	page := map[string]any{"type": "string", "description": "Skill name, such as imagine, or a pageId"}
	route := map[string]any{"type": "string", "description": "Page route; defaults to /"}
	readOnly := map[string]any{"readOnlyHint": true, "openWorldHint": false}

	return []mcpTool{
		{
			Name:        "page_view",
			Title:       "Read a BabaVoss page",
			Description: "For BabaVoss artifact pages only. Returns the page's full view with its gen and seq.",
			InputSchema: mcpObjectSchema([]string{"pageId"}, map[string]any{"pageId": page, "route": route}),
			Annotations: readOnly,
			path:        "/__api/person/view",
		},
		{
			Name:        "page_act",
			Title:       "Do an action on a BabaVoss page",
			Description: "For BabaVoss artifact pages only. Runs what the person just did on the page, recorded as the person's action.",
			InputSchema: mcpObjectSchema([]string{"pageId", "handle"}, map[string]any{
				"pageId":  page,
				"route":   route,
				"handle":  map[string]any{"type": "string", "description": "Action name offered by the page's view"},
				"payload": map[string]any{"description": "Action input"},
			}),
			Annotations: map[string]any{"readOnlyHint": false, "openWorldHint": false},
			path:        "/__api/person/act",
		},
		{
			Name:        "page_wait",
			Title:       "Wait for a BabaVoss page to change",
			Description: "For BabaVoss artifact pages only. Returns once the page moves past gen and seq, or when the wait times out.",
			InputSchema: mcpObjectSchema([]string{"pageId", "gen", "seq"}, map[string]any{
				"pageId":    page,
				"route":     route,
				"gen":       map[string]any{"type": "integer"},
				"seq":       map[string]any{"type": "integer"},
				"timeoutMs": map[string]any{"type": "integer", "description": "At most 25000"},
			}),
			Annotations: readOnly,
			path:        "/__api/person/wait",
		},
	}
}

type mcpMessage struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method,omitempty"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type mcpError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

type mcpReply struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id"`
	Result  any             `json:"result,omitempty"`
	Error   *mcpError       `json:"error,omitempty"`
}

type mcpServer struct {
	version string
	tools   []mcpTool
	call    func(ctx context.Context, path string, args map[string]any) (json.RawMessage, error)

	writeMu sync.Mutex
	out     io.Writer

	inflightMu sync.Mutex
	inflight   map[string]context.CancelFunc
}

func runMCPCommand(
	ctx context.Context,
	cmd ParsedCliCommand,
	homeDir string,
	projectDir string,
	client *http.Client,
	deps Deps,
) (int, error) {
	server := &mcpServer{
		version:  deps.Version,
		tools:    mcpTools(),
		out:      deps.Stdout,
		inflight: make(map[string]context.CancelFunc),
		// The daemon can restart on another port with a new token while this server runs, so look it up per call.
		call: func(ctx context.Context, path string, args map[string]any) (json.RawMessage, error) {
			info, err := startDaemonBackground(ctx, cmd.Flags, homeDir, projectDir, deps)
			if err != nil {
				return nil, err
			}
			args["projectDir"] = projectDir
			status, raw, err := apiRequest(ctx, client, info, http.MethodPost, path, args)
			if err != nil {
				return nil, err
			}
			if status == http.StatusNotFound {
				return nil, errors.New("the running babastudio daemon is older than this baba; run `baba daemon restart`")
			}
			if status != http.StatusOK {
				return nil, errors.New(extractAPIError(raw, fmt.Sprintf("babastudio answered with status %d", status)))
			}
			return raw, nil
		},
	}
	if err := server.serve(ctx, deps.Stdin); err != nil {
		return 1, err
	}
	return 0, nil
}

// serve answers newline-delimited JSON-RPC until in closes. Requests run concurrently because page_wait blocks.
func (s *mcpServer) serve(ctx context.Context, in io.Reader) error {
	ctx, cancel := context.WithCancel(ctx)
	var running sync.WaitGroup
	defer running.Wait()
	defer cancel()

	scanner := bufio.NewScanner(in)
	scanner.Buffer(make([]byte, 64<<10), mcpMaxMessageBytes)
	for scanner.Scan() {
		line := bytes.TrimSpace(scanner.Bytes())
		if len(line) == 0 {
			continue
		}
		var msg mcpMessage
		if err := json.Unmarshal(line, &msg); err != nil {
			s.reply(json.RawMessage("null"), nil, &mcpError{Code: mcpParseError, Message: "invalid JSON"})
			continue
		}
		if len(msg.ID) == 0 {
			s.handleNotification(msg)
			continue
		}
		if msg.Method == "" {
			s.reply(msg.ID, nil, &mcpError{Code: mcpInvalidRequest, Message: "missing method"})
			continue
		}

		// Register before the goroutine starts so a cancel on the next line finds it.
		callCtx, callCancel := context.WithCancel(ctx)
		key := string(msg.ID)
		s.inflightMu.Lock()
		s.inflight[key] = callCancel
		s.inflightMu.Unlock()

		running.Go(func() {
			result, err := s.handleRequest(callCtx, msg)
			cancelled := callCtx.Err() != nil
			s.inflightMu.Lock()
			delete(s.inflight, key)
			s.inflightMu.Unlock()
			callCancel()
			if !cancelled {
				s.reply(msg.ID, result, err)
			}
		})
	}
	return scanner.Err()
}

func (s *mcpServer) handleNotification(msg mcpMessage) {
	if msg.Method != "notifications/cancelled" {
		return
	}
	var params struct {
		RequestID json.RawMessage `json:"requestId"`
	}
	if json.Unmarshal(msg.Params, &params) != nil {
		return
	}
	s.inflightMu.Lock()
	defer s.inflightMu.Unlock()
	if cancel, ok := s.inflight[string(params.RequestID)]; ok {
		cancel()
	}
}

func (s *mcpServer) handleRequest(ctx context.Context, msg mcpMessage) (any, *mcpError) {
	switch msg.Method {
	case "initialize":
		var params struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(msg.Params, &params)
		version := mcpProtocolVersions[0]
		if slices.Contains(mcpProtocolVersions, params.ProtocolVersion) {
			version = params.ProtocolVersion
		}
		return map[string]any{
			"protocolVersion": version,
			"capabilities":    map[string]any{"tools": map[string]any{}},
			"serverInfo":      map[string]any{"name": "babavoss", "title": "BabaVoss", "version": s.version},
			"instructions":    mcpInstructions,
		}, nil
	case "ping":
		return map[string]any{}, nil
	case "tools/list":
		return map[string]any{"tools": s.tools}, nil
	case "tools/call":
		return s.callTool(ctx, msg.Params)
	default:
		return nil, &mcpError{Code: mcpMethodNotFound, Message: "unknown method " + msg.Method}
	}
}

func (s *mcpServer) callTool(ctx context.Context, raw json.RawMessage) (any, *mcpError) {
	var params struct {
		Name      string         `json:"name"`
		Arguments map[string]any `json:"arguments"`
	}
	if err := json.Unmarshal(raw, &params); err != nil {
		return nil, &mcpError{Code: mcpInvalidParams, Message: "invalid tool call"}
	}
	index := slices.IndexFunc(s.tools, func(t mcpTool) bool { return t.Name == params.Name })
	if index < 0 {
		return nil, &mcpError{Code: mcpInvalidParams, Message: "unknown tool " + params.Name}
	}
	tool := s.tools[index]

	args, err := checkMCPArguments(tool, params.Arguments)
	if err != nil {
		return mcpToolFailure(err), nil
	}
	body, err := s.call(ctx, tool.path, args)
	if err != nil {
		return mcpToolFailure(err), nil
	}
	return map[string]any{
		"content":           []map[string]any{{"type": "text", "text": string(bytes.TrimSpace(body))}},
		"structuredContent": body,
	}, nil
}

// checkMCPArguments keeps the project fixed at launch: only declared arguments reach the daemon.
func checkMCPArguments(tool mcpTool, given map[string]any) (map[string]any, error) {
	properties := tool.InputSchema["properties"].(map[string]any)
	args := make(map[string]any, len(given)+1)
	for name, value := range given {
		if _, ok := properties[name]; !ok {
			return nil, fmt.Errorf("unknown argument %q", name)
		}
		args[name] = value
	}
	for _, name := range tool.InputSchema["required"].([]string) {
		if value, ok := args[name]; !ok || value == nil || value == "" {
			return nil, fmt.Errorf("missing argument %q", name)
		}
	}
	return args, nil
}

func mcpToolFailure(err error) map[string]any {
	return map[string]any{
		"isError": true,
		"content": []map[string]any{{"type": "text", "text": err.Error()}},
	}
}

func (s *mcpServer) reply(id json.RawMessage, result any, failure *mcpError) {
	line, err := json.Marshal(mcpReply{JSONRPC: "2.0", ID: id, Result: result, Error: failure})
	if err != nil {
		line, _ = json.Marshal(mcpReply{JSONRPC: "2.0", ID: id, Error: &mcpError{Code: mcpInvalidRequest, Message: err.Error()}})
	}
	s.writeMu.Lock()
	defer s.writeMu.Unlock()
	_, _ = s.out.Write(append(line, '\n'))
}
