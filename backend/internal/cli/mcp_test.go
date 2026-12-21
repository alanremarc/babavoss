// Unit tests for the stdio MCP server loop: concurrency, cancellation, argument checks, and malformed input.
package cli

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"testing"
	"time"
)

type mcpHarness struct {
	in      *io.PipeWriter
	replies chan mcpReply
	done    chan error
}

func startMCPHarness(t *testing.T, call func(context.Context, string, map[string]any) (json.RawMessage, error)) *mcpHarness {
	t.Helper()
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	h := &mcpHarness{in: inW, replies: make(chan mcpReply, 8), done: make(chan error, 1)}
	server := &mcpServer{version: "test", tools: mcpTools(), out: outW, call: call, inflight: map[string]context.CancelFunc{}}

	go func() {
		h.done <- server.serve(context.Background(), inR)
		_ = outW.Close()
	}()
	go func() {
		defer close(h.replies)
		scanner := bufio.NewScanner(outR)
		for scanner.Scan() {
			var reply mcpReply
			if err := json.Unmarshal(scanner.Bytes(), &reply); err != nil {
				t.Errorf("reply is not JSON: %s", scanner.Text())
				return
			}
			h.replies <- reply
		}
	}()
	t.Cleanup(func() { _ = inW.Close() })
	return h
}

func (h *mcpHarness) send(t *testing.T, line string) {
	t.Helper()
	if _, err := io.WriteString(h.in, line+"\n"); err != nil {
		t.Fatalf("send: %v", err)
	}
}

func (h *mcpHarness) next(t *testing.T) mcpReply {
	t.Helper()
	select {
	case reply := <-h.replies:
		return reply
	case <-time.After(5 * time.Second):
		t.Fatal("no reply within 5s")
		return mcpReply{}
	}
}

func TestMCPWaitDoesNotBlockOtherCallsAndCanBeCancelled(t *testing.T) {
	cancelled := make(chan struct{})
	h := startMCPHarness(t, func(ctx context.Context, path string, _ map[string]any) (json.RawMessage, error) {
		if path == "/__api/person/wait" {
			<-ctx.Done()
			close(cancelled)
			return nil, ctx.Err()
		}
		return json.RawMessage(`{"gen":1}`), nil
	})

	h.send(t, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"page_wait","arguments":{"pageId":"imagine","gen":0,"seq":0}}}`)
	h.send(t, `{"jsonrpc":"2.0","id":"b","method":"tools/call","params":{"name":"page_act","arguments":{"pageId":"imagine","handle":"go"}}}`)
	if reply := h.next(t); string(reply.ID) != `"b"` || reply.Error != nil {
		t.Fatalf("expected the act to answer during the wait, got %s %+v", reply.ID, reply.Error)
	}

	h.send(t, `{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":1}}`)
	select {
	case <-cancelled:
	case <-time.After(5 * time.Second):
		t.Fatal("the wait was not cancelled")
	}

	h.send(t, `{"jsonrpc":"2.0","id":3,"method":"ping"}`)
	if reply := h.next(t); string(reply.ID) != "3" {
		t.Fatalf("a cancelled call must not be answered, got reply to %s", reply.ID)
	}
}

func TestMCPStopsWaitingWhenInputCloses(t *testing.T) {
	started := make(chan struct{})
	h := startMCPHarness(t, func(ctx context.Context, _ string, _ map[string]any) (json.RawMessage, error) {
		close(started)
		<-ctx.Done()
		return nil, ctx.Err()
	})
	h.send(t, `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"page_view","arguments":{"pageId":"imagine"}}}`)
	<-started
	_ = h.in.Close()
	select {
	case err := <-h.done:
		if err != nil {
			t.Fatalf("serve: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("serve kept running after its input closed")
	}
}

func TestMCPReportsBadInputAndFailures(t *testing.T) {
	h := startMCPHarness(t, func(context.Context, string, map[string]any) (json.RawMessage, error) {
		return nil, errors.New("daemon says no")
	})

	h.send(t, `{nope`)
	if reply := h.next(t); reply.Error == nil || reply.Error.Code != mcpParseError {
		t.Fatalf("expected a parse error, got %+v", reply)
	}

	for args, want := range map[string]string{
		`{}`:                                     `missing argument "pageId"`,
		`{"pageId":"imagine","projectDir":"/x"}`: `unknown argument "projectDir"`,
		`{"pageId":"imagine"}`:                   "daemon says no",
	} {
		h.send(t, `{"jsonrpc":"2.0","id":9,"method":"tools/call","params":{"name":"page_view","arguments":`+args+`}}`)
		raw, _ := json.Marshal(h.next(t).Result)
		if !strings.Contains(string(raw), `"isError":true`) || !strings.Contains(string(raw), strings.ReplaceAll(want, `"`, `\"`)) {
			t.Fatalf("args %s: expected failure %q, got %s", args, want, raw)
		}
	}
}
