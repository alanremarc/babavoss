// Headless observation runs against an explicit, read-only snapshot in a disposable VM.
package local

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/fastschema/qjs"
)

func (a *Apps) Observe(ctx context.Context, id string, frame map[string]any, read func(string, string) (any, error)) (domain.Observation, error) {
	base, _, linked := strings.Cut(id, "@")
	app, ok := a.lookup(base)
	if !ok || !app.Observer || (linked && !app.Checkout) {
		return domain.Observation{}, errors.New("no observer for this application")
	}
	code, e := readRoot(app.dir, "baba.js")
	if e != nil {
		return domain.Observation{}, e
	}
	var source any
	name := map[string]string{github: "issues", deploy: "runs"}[base]
	if id == github && frame["tab"] == "commits" {
		name = "commits"
	}
	if app.observe != "" {
		source, e = read(app.observe, app.ToolVersion)
		if e != nil {
			return domain.Observation{}, e
		}
	} else if name != "" {
		source, e = a.Resource(ctx, id, name, nil)
		if e != nil {
			return domain.Observation{}, e
		}
	}
	return evaluate(ctx, string(code), frame, source)
}

func evaluate(parent context.Context, code string, frame map[string]any, source any) (out domain.Observation, err error) {
	args, e := json.Marshal([]any{frame, source})
	if e != nil {
		return out, e
	}
	quoted, _ := json.Marshal(string(args))
	script := code + "\nJSON.stringify(observe(...JSON.parse(" + string(quoted) + ")))"
	text, e := runScript(parent, script, 65536)
	if e != nil {
		return out, e
	}
	if json.Unmarshal([]byte(text), &out) != nil || out.Attention == nil {
		return out, errors.New("observe must return a description with an attention array")
	}
	return out, nil
}

func runScript(parent context.Context, script string, limit int) (out string, err error) {
	ctx, cancel := context.WithTimeout(parent, 5*time.Second)
	defer cancel()
	dir, e := os.MkdirTemp("", "voss-js-")
	if e != nil {
		return out, e
	}
	defer os.RemoveAll(dir)
	defer func() {
		if recover() != nil {
			err = errors.New("execution interrupted")
		}
	}()
	rt, e := qjs.New(qjs.Option{CWD: dir, Context: ctx, CloseOnContextDone: true, MemoryLimit: 48 << 20, MaxStackSize: 1 << 20, Stdout: io.Discard, Stderr: io.Discard})
	if e != nil {
		return out, e
	}
	defer rt.Close()
	const isolate = `for (const k of ["std","os","loadFile","loadScript","scriptArgs","print","bjson"]) delete globalThis[k];
`
	value, e := rt.Eval("baba.js", qjs.Code(isolate+script))
	if e != nil {
		return out, fmt.Errorf("execution: %w", e)
	}
	defer value.Free()
	text := value.String()

	if len(text) > limit {
		return "", errors.New("result too large")
	}
	return text, nil
}
