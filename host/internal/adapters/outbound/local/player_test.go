// Tests the file, QuickJS, personal store and notebook boundaries on disposable resources.
package local

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/fastschema/qjs"
)

// The engine compiles once per process. Under the race detector that alone can outlast a script's time limit.
func TestMain(m *testing.M) {
	// It also keeps the first caller's options, so these match the ones a script runs with.
	rt, err := qjs.New(qjs.Option{CloseOnContextDone: true})
	if err != nil {
		panic(err)
	}
	rt.Close()
	os.Exit(m.Run())
}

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
		if len(a.Tools(scope)) != 0 {
			t.Fatal("unexpected access")
		}
	}
	observed, e := a.Observe(t.Context(), "project/news/report", map[string]any{"q": []string{"first", "second"}}, nil)
	if e != nil || observed.Title != "first,second:undefined" {
		t.Fatal(observed, e)
	}
	if _, e = evaluate(t.Context(), `function observe(){throw Error("Issue outside current sample")}`, nil, nil); e == nil || e.Error() != "Issue outside current sample" {
		t.Fatal(e)
	}
	left, leave := context.WithCancel(t.Context())
	leave()
	if _, e = evaluate(left, "function observe(){return {}}", nil, nil); !errors.Is(e, errInterrupted) {
		t.Fatal(e)
	}
	if _, e = evaluate(t.Context(), "function observe(){return {}}", nil, nil); e == nil {
		t.Fatal("missing attention")
	}
}

func TestRetentionRequiresApprovedBinding(t *testing.T) {
	root := t.TempDir()
	for _, dir := range []string{"repository/babas/promptware", "repository/babas/deployment", "repository/babas/github", "asombro/babas/ideas", "other/babas/summary"} {
		install(t, root, filepath.Join("examples", dir), "fixture")
	}
	grantFixture(t, root)
	apps, err := Discover(root, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if len(apps.List()) != 5 {
		t.Fatal("missing fixtures")
	}
	for _, app := range apps.List() {
		if app.Retain != (app.ID == prompt) {
			t.Fatal(app.ID)
		}
	}
}

func TestNotebookHistory(t *testing.T) {
	a := Apps{Data: t.TempDir()}
	if _, e := a.vault("fixture", "append", []byte(`{"data":{"body":"plaintext"}}`)); e == nil {
		t.Fatal("accepted plaintext")
	}
	enc := func(n int) string { return base64.StdEncoding.EncodeToString(make([]byte, n)) }
	send := func(rev int) error {
		req, _ := json.Marshal(map[string]any{"revision": rev, "data": envelope{1, enc(16), enc(12), enc(50 + rev)}})
		_, e := a.vault("fixture", "append", req)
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
	v, e := a.vault("fixture", "sealed", []byte(`{"revision":1}`))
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
	const url = "/sample/report"
	for _, kind := range []string{"bookmark", "visit", "observation", "seen", "stale", "link", "storage/project/news/report", "invocation", "unknown"} {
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

func TestPersonalRegistryIsIndependentOfCheckoutGrants(t *testing.T) {
	data := t.TempDir()
	registrations := filepath.Join(data, "projects")
	if err := os.MkdirAll(registrations, 0700); err != nil {
		t.Fatal(err)
	}
	install(t, data, "skills/books/babas/read", "personal")
	for _, scope := range []string{"east", "west", "project", "personal"} {
		dir := t.TempDir()
		install(t, dir, "examples/repository/babas/github", scope)
		install(t, dir, "skills/books/babas/read", scope)
		if err := os.Symlink(dir, filepath.Join(registrations, scope)); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(filepath.Join(data, "gone"), filepath.Join(registrations, "unavailable")); err != nil {
		t.Fatal(err)
	}
	apps, err := DiscoverPersonal(data)
	if err != nil {
		t.Fatal(err)
	}
	if got := apps.Projects(); len(got) != 2 || got["east"] != "east" || got["west"] != "west" {
		t.Fatal(got)
	}
	if len(apps.List()) != 5 {
		t.Fatal(apps.List())
	}
	for _, scope := range []string{"east", "west", "personal"} {
		got, err := apps.Asset(scope+"/books/read", "index.html")
		if err != nil || string(got) != scope {
			t.Fatal(scope, string(got), err)
		}
	}
	for _, scope := range []string{"east", "west"} {
		if len(apps.Tools(scope)) != 0 {
			t.Fatal("unexpected resource access", err)
		}
	}
}

func TestHomeCannotBeReplacedByPersonalBaba(t *testing.T) {
	dir := t.TempDir()
	install(t, dir, "skills/voss/babas/home", "personal")
	apps, err := DiscoverPersonal(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err = apps.IncludeHome(fstest.MapFS{
		"index.html":          {Data: []byte("embedded")},
		"views.json":          {Data: []byte(`[{"title":"Home","query":""}]`)},
		"assets/build/app.js": {Data: []byte("code")},
	}); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[string]string{"personal/voss/home": "personal", domain.HomeID: "embedded"} {
		if got, err := apps.Asset(id, "index.html"); err != nil || string(got) != want {
			t.Fatal(id, string(got), err)
		}
	}
	if _, err := apps.Asset(domain.HomeID, "views.json"); err == nil {
		t.Fatal("served private metadata")
	}
	if _, err := apps.Asset(domain.HomeID, "assets/build/app.js"); err != nil {
		t.Fatal(err)
	}
}

func TestHomePinsKeepTheirNames(t *testing.T) {
	path := filepath.Join(t.TempDir(), "personal.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.Pin("", domain.Entry{URL: "/b/voss/home?view=settings", Title: "My version"}); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	if err := store.MigrateLinks(&Apps{}); err != nil {
		t.Fatal(err)
	}
	const target = "/settings"
	got, err := store.Read("bookmark", target)
	var pin domain.Entry
	if err != nil || json.Unmarshal(got, &pin) != nil || pin.URL != target || pin.Title != "My version" {
		t.Fatal(string(got), err)
	}
}

func TestCheckoutIncludesRegisteredProjects(t *testing.T) {
	root := filepath.Join(t.TempDir(), "primary")
	data := t.TempDir()
	other := filepath.Join(t.TempDir(), "checkout")
	install(t, root, "examples/repository/babas/github", "checkout")
	install(t, other, "examples/repository/babas/github", "registered")
	if err := os.Mkdir(filepath.Join(data, "projects"), 0700); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"primary", "studio"} {
		if err := os.Symlink(other, filepath.Join(data, "projects", name)); err != nil {
			t.Fatal(err)
		}
	}
	apps, err := Discover(root, data)
	if err != nil {
		t.Fatal(err)
	}
	if got := apps.Projects(); len(got) != 2 || got["primary"] != "project" || got["studio"] != "studio" {
		t.Fatal(got)
	}
	if list := apps.List(); len(list) != 2 || list[0].Project != "primary" || list[1].Project != "studio" {
		t.Fatal(list)
	}
	if len(apps.Tools("studio")) != 0 {
		t.Fatal("registered project inherited checkout resources")
	}
}

func TestConfirmSelectedProject(t *testing.T) {
	data := t.TempDir()
	folder := filepath.Join(t.TempDir(), "New Books")
	install(t, folder, "skills/books/babas/read", "reader")
	apps, err := DiscoverPersonal(data)
	if err != nil {
		t.Fatal(err)
	}
	if blank, err := apps.previewProject(t.Context(), t.TempDir()); err != nil || blank.Count != 0 {
		t.Fatal("empty directory unavailable", err)
	}
	choice, err := apps.previewProject(t.Context(), folder)
	if err != nil || choice.Name != "new-books" || choice.Count != 1 || choice.Selection == "" {
		t.Fatal(choice, err)
	}
	if len(apps.List()) != 0 || apps.AddProject(folder, "books") == nil {
		t.Fatal("a path alone must not register a project")
	}
	for _, name := range []string{"", "../escape", "bad--scope", "project", "personal", "Mixed"} {
		if apps.AddProject(choice.Selection, name) == nil {
			t.Fatal("invalid scope", name)
		}
	}
	dir := filepath.Join(data, "projects")
	if err := os.MkdirAll(filepath.Join(dir, "occupied"), 0700); err != nil {
		t.Fatal(err)
	}
	if apps.AddProject(choice.Selection, "occupied") == nil || len(apps.List()) != 0 {
		t.Fatal("existing directory replaced")
	}
	if err := apps.AddProject(choice.Selection, "books"); err != nil {
		t.Fatal(err)
	}
	if apps.AddProject(choice.Selection, "again") == nil {
		t.Fatal("selection reused")
	}
	if same, err := apps.previewProject(t.Context(), folder); err != nil || !same.Existing || same.Name != "books" {
		t.Fatal(same, err)
	}
	fresh, err := DiscoverPersonal(data)
	if err != nil {
		t.Fatal(err)
	}
	for _, registry := range []*Apps{apps, fresh} {
		got, err := registry.Asset("books/books/read", "index.html")
		if err != nil || string(got) != "reader" || registry.Projects()["books"] != "books" {
			t.Fatal(registry.List(), err)
		}
	}
}

func TestProjectSelectionExpiresAndRejectsChangedFolder(t *testing.T) {
	folder := filepath.Join(t.TempDir(), "books")
	install(t, folder, "skills/books/babas/read", "reader")
	apps, err := DiscoverPersonal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	first, err := apps.previewProject(t.Context(), folder)
	if err != nil {
		t.Fatal(err)
	}
	second, err := apps.previewProject(t.Context(), folder)
	if err != nil {
		t.Fatal(err)
	}
	if apps.AddProject(first.Selection, "old") == nil {
		t.Fatal("replaced selection accepted")
	}
	if err := os.Rename(folder, folder+"-old"); err != nil {
		t.Fatal(err)
	}
	install(t, folder, "skills/books/babas/read", "replacement")
	if apps.AddProject(second.Selection, "books") == nil {
		t.Fatal("changed folder accepted")
	}
	third, err := apps.previewProject(t.Context(), folder)
	if err != nil {
		t.Fatal(err)
	}
	apps.pending.expires = time.Time{}
	if apps.AddProject(third.Selection, "late") == nil || len(apps.Projects()) != 0 {
		t.Fatal("expired selection accepted")
	}
}

func TestBabaRoutesUseProjectAndName(t *testing.T) {
	root := filepath.Join(t.TempDir(), "atlas")
	data := t.TempDir()
	install(t, root, "skills/editorial/babas/review", "editorial")
	install(t, data, "skills/notes/babas/review", "notes")
	apps, err := Discover(root, data)
	if err != nil {
		t.Fatal(err)
	}
	if apps.Resolve("/atlas/review") != "project/editorial/review" || apps.Resolve("/personal/review") != "personal/notes/review" {
		t.Fatal(apps.List())
	}
	install(t, root, "examples/duplicate/babas/review", "ambiguous")
	if _, err := Discover(root, data); err == nil || !strings.Contains(err.Error(), "/atlas/review") {
		t.Fatal("duplicate public path should identify the conflict", err)
	}
}

func TestMigrateSavedViewPaths(t *testing.T) {
	root := filepath.Join(t.TempDir(), "atlas")
	data := t.TempDir()
	install(t, root, "skills/editorial/babas/review", "editorial")
	apps, err := Discover(root, data)
	if err != nil {
		t.Fatal(err)
	}
	store, err := Open(filepath.Join(data, "library.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	const old = "/b/project/editorial/review?selected=2&selected=1"
	const target = "/atlas/review?selected=2&selected=1"
	for _, kind := range []string{"bookmark", "visit"} {
		if err := store.Save(kind, old, domain.Entry{URL: old, Title: "Review"}); err != nil {
			t.Fatal(err)
		}
	}
	for _, kind := range []string{"observation", "seen"} {
		if err := store.Save(kind, old, domain.Observation{Attention: []domain.Signal{{URL: old}}}); err != nil {
			t.Fatal(err)
		}
	}
	for range 2 {
		if err := store.MigrateLinks(apps); err != nil {
			t.Fatal(err)
		}
	}
	for _, kind := range []string{"bookmark", "visit", "observation", "seen"} {
		raw, err := store.Read(kind, target)
		var value struct {
			URL       string          `json:"url"`
			Attention []domain.Signal `json:"attention"`
		}
		if err != nil || json.Unmarshal(raw, &value) != nil {
			t.Fatal(kind, err)
		}
		if kind == "visit" || kind == "bookmark" {
			if value.URL != target {
				t.Fatal(kind, string(raw))
			}
		} else if len(value.Attention) != 1 || value.Attention[0].URL != target {
			t.Fatal(kind, string(raw))
		}
	}
}

func TestDirectoryStaysInItsProject(t *testing.T) {
	root, data, other := t.TempDir(), t.TempDir(), t.TempDir()
	install(t, root, "examples/repository/babas/promptware", "")
	install(t, root, "examples/repository/babas/deployment", "")
	install(t, root, "skills/repository/babas/other", "")
	install(t, data, "skills/repository/babas/private", "")
	install(t, other, "examples/repository/babas/foreign", "")
	if err := os.Mkdir(filepath.Join(data, "projects"), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(other, filepath.Join(data, "projects", "studio")); err != nil {
		t.Fatal(err)
	}
	apps, err := Discover(root, data)
	if err != nil {
		t.Fatal(err)
	}
	items := apps.directory("project", "")
	if len(items) != 3 || items[0].ID != "project/repository/deployment" || items[0].Path != "/"+projectName(root)+"/deployment" || items[2].ID != prompt || items[1].Folder != "skills/repository/babas/other" {
		t.Fatal(items)
	}
}
