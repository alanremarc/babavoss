// Headless observation runs against an explicit, read-only snapshot in a disposable VM.
package local

import (
	"context"
	"encoding/json"
	"errors"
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
	name := app.binding.Observe
	for _, rule := range app.binding.ObserveWhen {
		// A rule without a value applies whenever the field is present.
		if value, ok := frame[rule.Field]; ok && (rule.Equals == "" || value == rule.Equals) {
			name = rule.Tool
			break
		}
	}
	if name != "" {
		source, e = read(name, app.ToolVersion)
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

var errInterrupted = errors.New("execution interrupted")

// scriptReason keeps the message a script threw and drops engine and host stack frames.
func scriptReason(e error) string {
	line, _, _ := strings.Cut(strings.TrimSpace(e.Error()), "\n")
	line = strings.TrimPrefix(line, "Error: ")
	if line == "" || len(line) > 200 {
		return "execution failed"
	}
	return line
}

// WarmEngine compiles the script engine, which otherwise delays the first call of a process.
// The library keeps the options of whoever compiles first, so these match runScript.
func WarmEngine() error {
	rt, err := qjs.New(qjs.Option{CloseOnContextDone: true, Stdout: io.Discard, Stderr: io.Discard})
	if err != nil {
		return err
	}
	rt.Close()
	return nil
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
			err = errInterrupted
		}
		if err != nil && ctx.Err() != nil {
			err = errInterrupted
		}
	}()
	rt, e := qjs.New(qjs.Option{CWD: dir, Context: ctx, CloseOnContextDone: true, MemoryLimit: 48 << 20, MaxStackSize: 1 << 20, Stdout: io.Discard, Stderr: io.Discard})
	if e != nil {
		return out, errInterrupted
	}
	defer rt.Close()
	const isolate = `for (const k of ["std","os","loadFile","loadScript","scriptArgs","print","bjson"]) delete globalThis[k];
`
	value, e := rt.Eval("baba.js", qjs.Code(isolate+script))
	if e != nil {
		return out, errors.New(scriptReason(e))
	}
	defer value.Free()
	text := value.String()

	if len(text) > limit {
		return "", errors.New("result too large")
	}
	return text, nil
}
