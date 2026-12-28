// Tests the file, QuickJS, T3 and notebook boundaries on disposable resources.
package local

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func install(t *testing.T, root, folder, text string) {
	t.Helper()
	dir := filepath.Join(root, folder)
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte(text), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestDiscoveryAndObservation(t *testing.T) {
	base := t.TempDir()
	data := t.TempDir()
	app := "skills/news/babas/report"
	install(t, base, app, "project")
	install(t, data, app, "personal")
	script := `function observe(f,s){return {title:f.q.join(",") + ":" + typeof os,attention:[]}}`
	if err := os.WriteFile(filepath.Join(base, app, "baba.js"), []byte(script), 0600); err != nil {
		t.Fatal(err)
	}
	a, e := Discover(base, data)
	if e != nil || len(a.List()) != 2 {
		t.Fatal(e)
	}
	for _, scope := range []string{"personal", "project"} {
		id := scope + "/news/report"
		bytes, e := a.Asset(id, "index.html")
		if e != nil || string(bytes) != scope {
			t.Fatal(e, string(bytes))
		}
		for _, name := range []string{"baba.js", "../index.html", "assets/../baba.js", "/etc/passwd"} {
			if _, e := a.Asset(id, name); e == nil {
				t.Fatal(name)
			}
		}
		if _, e := a.Resource(t.Context(), id, "load", nil); e == nil {
			t.Fatal("unexpected access")
		}
	}
	observed, e := a.Observe(t.Context(), "project/news/report", map[string]any{"q": []string{"first", "second"}})
	if e != nil || observed.Title != "first,second:undefined" {
		t.Fatal(observed, e)
	}
	if _, e = evaluate(t.Context(), "function observe(){return {}}", nil, nil); e == nil {
		t.Fatal("missing attention")
	}
}

func TestNotebookHistory(t *testing.T) {
	a := Apps{Data: t.TempDir()}
	if _, e := a.vault("save", []byte(`{"data":{"body":"plaintext"}}`)); e == nil {
		t.Fatal("accepted plaintext")
	}
	enc := func(n int) string { return base64.StdEncoding.EncodeToString(make([]byte, n)) }
	send := func(rev int) error {
		req, _ := json.Marshal(map[string]any{"revision": rev, "data": envelope{1, enc(16), enc(12), enc(50 + rev)}})
		_, e := a.vault("save", req)
		return e
	}
	if e := send(0); e != nil {
		t.Fatal(e)
	}
	if send(0) == nil {
		t.Fatal("stale overwrite")
	}
	if e := send(1); e != nil {
		t.Fatal(e)
	}
	v, e := a.vault("load", []byte(`{"revision":1}`))
	if e != nil {
		t.Fatal(e)
	}
	result := v.(map[string]any)
	if result["revision"] != 2 || !strings.Contains(string(result["data"].(json.RawMessage)), enc(50)) {
		t.Fatal(v)
	}
}

func TestThreadBoundary(t *testing.T) {
	dir := t.TempDir()
	t.Setenv("PATH", dir)
	script := `#!/bin/sh
case "$2" in
list) echo '[{"threadId":"allowed","title":"Review","status":"running"}]' ;;
start|send) read -r message; test "$message" = "hello" || exit 1; echo '{"threadId":"created"}' ;;
*) exit 1 ;;
esac`
	if e := os.WriteFile(filepath.Join(dir, "t3"), []byte(script), 0700); e != nil {
		t.Fatal(e)
	}
	bridge := T3{dir}
	ctx := context.Background()
	if _, e := bridge.Send(ctx, "unknown", "hello\n"); e == nil {
		t.Fatal("foreign thread")
	}
	for id, want := range map[string]string{"": "created", "allowed": "allowed"} {
		got, e := bridge.Send(ctx, id, "hello\n")
		if e != nil || got != want {
			t.Fatal(got, e)
		}
	}
}
