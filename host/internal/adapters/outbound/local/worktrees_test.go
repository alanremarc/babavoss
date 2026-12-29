// Exercise Git metadata and checkout isolation with disposable repositories.
package local

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

func TestWorktreeViews(t *testing.T) {
	root := filepath.Join(t.TempDir(), "atlas")
	linked := filepath.Join(t.TempDir(), "picker")
	const folder = "examples/repository/babas/promptware"
	install(t, root, folder, "registered")
	install(t, root, "examples/repository/babas/deployment", "shared")
	write := func(dir, file, value string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, file), []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	git := func(args ...string) {
		t.Helper()
		cmd := exec.CommandContext(t.Context(), "git", append([]string{"-C", root, "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null"}, args...)...)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
	}
	write(root, "AGENTS.md", "original")
	write(root, folder+"/baba.js", `function observe(f,s){return {title:s["AGENTS.md"],attention:[]}}`)
	git("init", "-b", "main")
	git("add", ".")
	git("commit", "-m", "fixture")
	git("worktree", "add", "-b", "feature/first", linked)
	write(linked, "AGENTS.md", "changed")
	write(linked, folder+"/baba.js", `throw Error("wrong code")`)
	grantFixture(t, root)
	apps, err := Discover(root, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	trees := apps.Checkouts(ctx)
	if len(trees) != 2 || trees[0].Key != "" || trees[0].Branch != "main" || trees[1].Key != "picker" || trees[1].Branch != "feature/first" {
		t.Fatal(trees)
	}
	if same, err := apps.previewProject(ctx, linked); err != nil || !same.Existing || same.Name != "atlas@picker" {
		t.Fatal(same, err)
	}
	id := apps.Resolve("/atlas@picker/promptware")
	if id != prompt+"@picker" || apps.Resolve("/atlas@picker/deployment") != "" || apps.Resolve("/atlas@../promptware") != "" {
		t.Fatal(id)
	}
	check := func(id, want string) {
		t.Helper()
		observed, err := apps.Observe(ctx, id, nil, func(name, version string) (any, error) {
			tool := apps.Tools("project")[0]
			if tool.Name != name || tool.Version != version {
				t.Fatal(name)
			}
			_, tree, _ := strings.Cut(id, "@")
			return apps.Execute(ctx, tool, tree, domain.Invocation{ID: "test"}, json.RawMessage("{}"))
		})
		if err != nil || observed.Title != want {
			t.Fatal(observed, err)
		}
	}
	check(id, "changed")
	check(prompt, "original")
	git("-C", linked, "switch", "--detach")
	trees = apps.Checkouts(ctx)
	if len(trees) != 2 || trees[1].Key != "picker" || len(trees[1].Branch) != 8 {
		t.Fatal(trees)
	}
	moved := filepath.Join(filepath.Dir(linked), "renamed")
	git("worktree", "move", linked, moved)
	trees = apps.Checkouts(ctx)
	if len(trees) != 2 || trees[1].Name != "renamed" || trees[1].Key != "picker" {
		t.Fatal(trees)
	}
	folderPath, err := apps.ProjectFolder(ctx, "atlas", "picker")
	real, resolveErr := filepath.EvalSymlinks(moved)
	if err != nil || resolveErr != nil || folderPath != real {
		t.Fatal(folderPath, err, resolveErr)
	}
	check(id, "changed")
	git("worktree", "remove", "--force", moved)
	if _, err := apps.Execute(ctx, apps.Tools("project")[0], "picker", domain.Invocation{ID: "test"}, json.RawMessage("{}")); err == nil || len(apps.Checkouts(ctx)) != 1 {
		t.Fatal("removed checkout fell back to the registered project")
	}
}
