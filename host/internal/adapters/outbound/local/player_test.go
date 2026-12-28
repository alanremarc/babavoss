// Tests the file, QuickJS, personal store and notebook boundaries on disposable resources.
package local

import (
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
	for _, baba := range a.List() {
		if baba.Folder != app {
			t.Fatalf("expected relative application folder, got %q", baba.Folder)
		}
		if strings.HasPrefix(baba.ID, "project/") && baba.Project != filepath.Base(base) {
			t.Fatal("missing project name")
		}
		if strings.HasPrefix(baba.ID, "personal/") && baba.Project != "" {
			t.Fatal("personal app was attributed to project")
		}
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

func TestLibraryOnlyExposesViewRecords(t *testing.T) {
	store, err := Open(filepath.Join(t.TempDir(), "personal.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	const url = "/b/project/news/report"
	for _, kind := range []string{"bookmark", "visit", "observation", "seen", "stale", "link", "storage/project/news/report", "unknown"} {
		if err := store.Save(kind, url, kind); err != nil {
			t.Fatal(err)
		}
	}
	records, err := store.Library()
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{"bookmark": true, "visit": true, "observation": true, "seen": true, "stale": true}
	for _, row := range records.([]map[string]any) {
		kind := row["kind"].(string)
		if !want[kind] {
			t.Fatalf("unexpected record %q", kind)
		}
		delete(want, kind)
	}
	if len(want) != 0 {
		t.Fatal("missing records", want)
	}
	if raw, err := store.Read("link", url); err != nil || string(raw) != `"link"` {
		t.Fatal("existing data was modified", err)
	}
}

func TestNamedViews(t *testing.T) {
	dir := t.TempDir()
	write := func(data string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, "views.json"), []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	write(`[{"title":"Default","query":""},{"title":"Compare","query":"selected=47&selected=12&group=New%20York"}]`)
	views := namedViews(dir)
	if len(views) != 2 || views[0].Query != "" || views[1].Query != "group=New+York&selected=47&selected=12" {
		t.Fatal(views)
	}
	for _, bad := range []string{`[{"title":"One"},{"title":"Two"}]`, `[{"title":"Bad","query":"?outside#test"}]`, `[{"title":" " }]`, `not JSON`} {
		write(bad)
		if namedViews(dir) != nil {
			t.Fatal("accepted invalid views", bad)
		}
	}
}
