// Exercise digest grants, passive discovery and checkout-scoped source confinement.
package local

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

const prompt = "project/repository/promptware"
const fixture = `{"format":1,"code":"globalThis.__skill={tools:{'reader.files':{run:(_,s)=>s}}}","tools":{"reader.files":{"description":"tracked","input":{},"output":{"record":"string"},"source":{"kind":"tracked","roots":["AGENTS.md"],"suffix":".md"},"babas":["promptware"],"checkout":true}},"babas":{"promptware":{"title":"Reader","checkout":true,"observe":"reader.files"}}}`

func writeFixture(t *testing.T, path, body string) {
	t.Helper()
	if os.MkdirAll(filepath.Dir(path), 0700) != nil || os.WriteFile(path, []byte(body), 0600) != nil {
		t.Fatal(path)
	}
}

func grantFixture(t *testing.T, root string) {
	writeFixture(t, filepath.Join(root, "examples/repository/dist/tools.json"), fixture)
	writeFixture(t, filepath.Join(root, "dist/grants/project/examples/repository.sha256"), fmt.Sprintf("%x", sha256.Sum256([]byte(fixture))))
}

func TestIndependentToolGrant(t *testing.T) {
	root, data := t.TempDir(), t.TempDir()
	grantFixture(t, root)
	apps, err := Discover(root, data)
	if err != nil || len(apps.Tools("project")) != 1 || len(apps.List()) != 0 {
		t.Fatal(err)
	}
	tool := apps.Tools("project")[0]
	if err = os.Mkdir(filepath.Join(data, "projects"), 0700); err != nil {
		t.Fatal(err)
	}
	if err = os.Symlink(root, filepath.Join(data, "projects", "studio")); err != nil {
		t.Fatal(err)
	}
	personal, err := DiscoverPersonal(data)
	if err != nil || len(personal.Tools("studio")) != 0 {
		t.Fatal("registration implicitly granted code", err)
	}
	writeFixture(t, filepath.Join(data, "grants/studio/examples/repository.sha256"), tool.Version)
	personal, err = DiscoverPersonal(data)
	if err != nil || len(personal.Tools("studio")) != 1 {
		t.Fatal(err)
	}
	writeFixture(t, filepath.Join(root, "examples/repository/dist/tools.json"), fixture+" ")
	if _, err := apps.Execute(t.Context(), tool, "", domain.Invocation{ID: "test"}, json.RawMessage("{}")); err == nil || err.Error() != "tool version changed" {
		t.Fatal(err)
	}
	changed, err := Discover(root, data)
	if err != nil || len(changed.Tools("project")) != 0 {
		t.Fatal("grant survived code change", err)
	}
}

func TestCommandNeedsItsOwnGrant(t *testing.T) {
	root, data := t.TempDir(), t.TempDir()
	const declared = `{"format":1,"code":"globalThis.__skill={tools:{'deck.save':{run:(input,s)=>s.said+input.name}}}","tools":{"deck.save":{"description":"save","input":{"name":"string"},"output":"string","source":{"kind":"command","run":["sh","save.sh"],"write":true},"babas":["deck"],"cli":true}},"babas":{"deck":{"title":"Deck","watch":["deck.json","notes"]}}}`
	pin := fmt.Sprintf("%x", sha256.Sum256([]byte(declared)))
	writeFixture(t, filepath.Join(root, ".agents/skills/cards/dist/tools.json"), declared)
	writeFixture(t, filepath.Join(root, ".agents/skills/cards/babas/deck/main.tsx"), "")
	writeFixture(t, filepath.Join(root, "save.sh"), `read -r input; echo "$input" > saved; echo '{"said":"kept "}'`)
	if os.Mkdir(filepath.Join(data, "projects"), 0700) != nil || os.Symlink(root, filepath.Join(data, "projects", "studio")) != nil {
		t.Fatal("registration")
	}
	grant := filepath.Join(data, "grants/studio/skills/cards")
	writeFixture(t, grant+".sha256", pin)
	apps, err := DiscoverPersonal(data)
	if err != nil || len(apps.List()) != 1 || apps.List()[0].Folder != ".agents/skills/cards/babas/deck" {
		t.Fatal(err, apps.List())
	}
	if len(apps.Tools("studio")) != 0 {
		t.Fatal("a package grant alone allowed a command")
	}
	writeFixture(t, grant+".command.sha256", pin)
	if apps, err = DiscoverPersonal(data); err != nil || len(apps.Tools("studio")) != 1 {
		t.Fatal(err)
	}
	tool := apps.Tools("studio")[0]
	result, err := apps.Execute(t.Context(), tool, "", domain.Invocation{ID: "test"}, json.RawMessage(`{"name":"$(id)"}`))
	saved, _ := os.ReadFile(filepath.Join(root, "saved"))
	if err != nil || string(result) != `"kept $(id)"` || string(saved) != `{"name":"$(id)"}`+"\n" {
		t.Fatal(err, string(result), string(saved))
	}
	writeFixture(t, filepath.Join(root, "save.sh"), `echo "{\"error\":\"Asked by $VOSS_CALLER\"}"`)
	var refusal domain.Refusal
	if _, err := apps.Execute(t.Context(), tool, "", domain.Invocation{Interface: "browser"}, json.RawMessage(`{"name":"a"}`)); !errors.As(err, &refusal) || refusal != "Asked by baba" {
		t.Fatal(err)
	}
	for _, script := range []string{"exit 1", "echo no", "head -c 6000000 /dev/zero"} {
		writeFixture(t, filepath.Join(root, "save.sh"), script)
		if _, err := apps.Execute(t.Context(), tool, "", domain.Invocation{ID: "test"}, json.RawMessage(`{"name":"a"}`)); err == nil {
			t.Fatal("accepted", script)
		}
	}
}

func TestWatchedFilesChange(t *testing.T) {
	root, data := t.TempDir(), t.TempDir()
	const declared = `{"format":1,"code":"globalThis.__skill={tools:{'deck.read':{run:()=>1}}}","tools":{"deck.read":{"description":"read","input":{},"output":"number","source":{"kind":"none"},"babas":["deck"]}},"babas":{"deck":{"title":"Deck","watch":["deck.json","notes"]}}}`
	writeFixture(t, filepath.Join(root, "skills/cards/dist/tools.json"), declared)
	writeFixture(t, filepath.Join(root, "skills/cards/babas/deck/main.tsx"), "")
	writeFixture(t, filepath.Join(data, "grants/studio/skills/cards.sha256"), fmt.Sprintf("%x", sha256.Sum256([]byte(declared))))
	if os.Mkdir(filepath.Join(data, "projects"), 0700) != nil || os.Symlink(root, filepath.Join(data, "projects", "studio")) != nil {
		t.Fatal("registration")
	}
	apps, err := DiscoverPersonal(data)
	if err != nil || !apps.List()[0].Watches {
		t.Fatal(err)
	}
	const id = "studio/cards/deck"
	before, err := apps.Changes(t.Context(), id, "")
	if err != nil || before == "" {
		t.Fatal(err)
	}
	for _, name := range []string{"deck.json", "notes/deep/first.md"} {
		told := make(chan string)
		go func() { stamp, _ := apps.Changes(t.Context(), id, before); told <- stamp }()
		writeFixture(t, filepath.Join(root, "elsewhere"), name)
		writeFixture(t, filepath.Join(root, name), name)
		after := <-told
		if after == before {
			t.Fatal("missed", name)
		}
		before = after
	}
	// Installed packages are not what a person or an agent writes. The last change may have been told between the creation of its file and the text in it.
	before, err = stampOf(os.DirFS(root), []string{"deck.json", "notes"})
	if err != nil {
		t.Fatal(err)
	}
	writeFixture(t, filepath.Join(root, "notes/node_modules/deep/index.js"), "")
	if after, err := stampOf(os.DirFS(root), []string{"deck.json", "notes"}); err != nil || after != before {
		t.Fatal("followed installed packages", err)
	}
	if _, err := apps.Changes(t.Context(), "studio/cards/other", ""); err == nil {
		t.Fatal("watched for an unknown baba")
	}
}

func TestShownOriginsNeedTheirGrant(t *testing.T) {
	const form = `{"format":1,"code":"globalThis.__skill={tools:{'deck.read':{run:()=>1}}}","tools":{"deck.read":{"description":"read","input":{},"output":"number","source":{"kind":"none"},"babas":["deck"]}},"babas":{"deck":{"title":"Deck","origins":[%q]}}}`
	open := func(origin string, grants ...string) (*Apps, error) {
		root, data := t.TempDir(), t.TempDir()
		declared := fmt.Sprintf(form, origin)
		writeFixture(t, filepath.Join(root, "skills/cards/dist/tools.json"), declared)
		writeFixture(t, filepath.Join(root, "skills/cards/babas/deck/main.tsx"), "")
		for _, name := range append(grants, "cards.sha256") {
			writeFixture(t, filepath.Join(data, "grants/studio/skills", name), fmt.Sprintf("%x", sha256.Sum256([]byte(declared))))
		}
		if os.Mkdir(filepath.Join(data, "projects"), 0700) != nil || os.Symlink(root, filepath.Join(data, "projects", "studio")) != nil {
			t.Fatal("registration")
		}
		return DiscoverPersonal(data)
	}
	const id, preview = "studio/cards/deck", "http://127.0.0.1:*"
	if apps, err := open(preview); err != nil || len(apps.Origins(id)) != 0 {
		t.Fatal("shown without a grant", err)
	}
	if apps, err := open(preview, "cards.origins.sha256"); err != nil || !slices.Equal(apps.Origins(id), []string{preview}) {
		t.Fatal(err)
	}
	for _, origin := range []string{"*", "https:", "http://films.example", "https://films.example; script-src *", "https://films.example/a", "https://*"} {
		if _, err := open(origin, "cards.origins.sha256"); err == nil {
			t.Fatal("accepted", origin)
		}
	}
}

func TestMediaStaysInDeclaredFolders(t *testing.T) {
	root, data := t.TempDir(), t.TempDir()
	const declared = `{"format":1,"code":"globalThis.__skill={tools:{'deck.read':{run:()=>1}}}","tools":{"deck.read":{"description":"read","input":{},"output":"number","source":{"kind":"none"},"babas":["deck"]}},"babas":{"deck":{"title":"Deck","files":["shots"]}}}`
	writeFixture(t, filepath.Join(root, "skills/cards/dist/tools.json"), declared)
	writeFixture(t, filepath.Join(root, "skills/cards/babas/deck/main.tsx"), "")
	writeFixture(t, filepath.Join(data, "grants/studio/skills/cards.sha256"), fmt.Sprintf("%x", sha256.Sum256([]byte(declared))))
	writeFixture(t, filepath.Join(root, "shots/one/a.png"), "picture")
	writeFixture(t, filepath.Join(root, "shotsafe/a.png"), "other")
	writeFixture(t, filepath.Join(data, "secret.png"), "secret")
	if os.Mkdir(filepath.Join(data, "projects"), 0700) != nil || os.Symlink(root, filepath.Join(data, "projects", "studio")) != nil || os.Symlink(filepath.Join(data, "secret.png"), filepath.Join(root, "shots/link.png")) != nil {
		t.Fatal("registration")
	}
	apps, err := DiscoverPersonal(data)
	if err != nil {
		t.Fatal(err)
	}
	file, err := apps.Media(t.Context(), "studio/cards/deck", "", "shots/one/a.png")
	if err != nil {
		t.Fatal(err)
	}
	file.Close()
	for _, path := range []string{"shotsafe/a.png", "shots/../shotsafe/a.png", "shots/link.png", "shots", "skills/cards/dist/tools.json"} {
		if file, err := apps.Media(t.Context(), "studio/cards/deck", "", path); err == nil {
			file.Close()
			t.Fatal("opened", path)
		}
	}
}
