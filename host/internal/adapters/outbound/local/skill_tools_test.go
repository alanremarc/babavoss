// Exercise digest grants, passive discovery and checkout-scoped source confinement.
package local

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

const prompt = "project/repository/promptware"
const fixture = `{"format":1,"code":"globalThis.__skill={tools:{'reader.files':{run:(_,s)=>s}}}","tools":{"reader.files":{"description":"tracked","input":{},"output":{"record":"string"},"source":{"kind":"tracked","roots":["AGENTS.md"],"suffix":".md"},"babas":["promptware"],"checkout":true}},"babas":{"promptware":{"title":"Reader","checkout":true,"retain":true,"observe":"reader.files"}}}`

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
	if _, err := apps.Execute(t.Context(), tool, "", "test", json.RawMessage("{}")); err == nil || err.Error() != "tool version changed" {
		t.Fatal(err)
	}
	changed, err := Discover(root, data)
	if err != nil || len(changed.Tools("project")) != 0 {
		t.Fatal("grant survived code change", err)
	}
}
