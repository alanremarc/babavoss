// Tests that older firmware is found in throwaway repositories, and that nothing is found without one.
package git

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/core"
)

type testRepo struct {
	t   *testing.T
	dir string
}

func newTestRepo(t *testing.T) testRepo {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	t.Setenv("HOME", t.TempDir())
	t.Setenv("TMPDIR", t.TempDir())
	r := testRepo{t, t.TempDir()}
	r.git("init", "-q")
	return r
}

func (r testRepo) git(args ...string) {
	r.t.Helper()
	cmd := exec.Command("git", append([]string{"-C", r.dir, "-c", "user.name=t", "-c", "user.email=t@example.com"}, args...)...)
	if out, err := cmd.CombinedOutput(); err != nil {
		r.t.Fatalf("git %v: %v\n%s", args, err, out)
	}
}

func (r testRepo) write(path, text string) string {
	r.t.Helper()
	file := filepath.Join(r.dir, path)
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		r.t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
		r.t.Fatal(err)
	}
	return file
}

func (r testRepo) commit() {
	r.t.Helper()
	r.git("add", "-A")
	r.git("commit", "-qm", "c")
}

func TestHistoryTakesTheWholeFolderOfAVersion(t *testing.T) {
	r, ctx := newTestRepo(t), context.Background()
	one, two := "one\r\n", "two"
	file := r.write("skills/[a] b/dist/blueprint.js", one)
	r.write("skills/[a] b/dist/assets/x.css", "x1")
	r.write("skills/[a] b/blueprint.ts", "source")
	r.commit()
	r.write("skills/[a] b/dist/blueprint.js", two)
	r.write("skills/[a] b/dist/assets/x.css", "x2")
	r.commit()
	r.git("rm", "-rq", "skills")
	r.commit()

	for text, style := range map[string]string{one: "x1", two: "x2"} { // the folder is gone, and git still knows both
		if !(History{}).Holds(ctx, file, core.BlobHash([]byte(text))) {
			t.Fatalf("%q is not held", text)
		}
		taken, remove := History{}.Take(ctx, file, core.BlobHash([]byte(text)))
		got, _ := os.ReadFile(taken)
		beside, _ := os.ReadFile(filepath.Join(filepath.Dir(taken), "assets", "x.css"))
		if string(got) != text || string(beside) != style || filepath.Base(filepath.Dir(taken)) != "dist" {
			t.Fatalf("took %s with %q and %q", taken, got, beside)
		}
		if entries, _ := os.ReadDir(filepath.Dir(taken)); len(entries) != 2 {
			t.Fatalf("took %v", entries)
		}
		remove()
	}
	if left, _ := os.ReadDir(os.TempDir()); len(left) != 0 {
		t.Fatalf("left behind %v", left)
	}
}

func TestHistoryTakesAFileInAnyOtherFolderAlone(t *testing.T) {
	r, ctx := newTestRepo(t), context.Background()
	file := r.write("tally.js", "one")
	r.write("private.txt", "x")
	r.commit()
	taken, remove := History{}.Take(ctx, file, core.BlobHash([]byte("one")))
	defer remove()
	if entries, _ := os.ReadDir(filepath.Dir(taken)); len(entries) != 1 || entries[0].Name() != "tally.js" {
		t.Fatalf("took %s with %v", taken, entries)
	}
}

func TestHistoryFindsNothing(t *testing.T) {
	r, ctx := newTestRepo(t), context.Background()
	file := r.write("dist/blueprint.js", "one")
	r.write("elsewhere.js", "two")
	r.commit()
	r.write("dist/blueprint.js", "staged")
	r.git("add", "-A")
	alone := filepath.Join(t.TempDir(), "gone", "blueprint.js")

	none := func(when, file, version string) {
		t.Helper()
		taken, remove := History{}.Take(ctx, file, version)
		remove()
		if taken != "" || (History{}).Holds(ctx, file, version) {
			t.Fatalf("%s: took %q", when, taken)
		}
	}
	none("never written", file, core.BlobHash([]byte("three")))
	none("at another place", file, core.BlobHash([]byte("two")))
	none("not committed", file, core.BlobHash([]byte("staged")))
	none("no hash", file, "--all")
	none("no repository", alone, core.BlobHash([]byte("one")))
	t.Setenv("PATH", t.TempDir())
	none("no git", file, core.BlobHash([]byte("one")))
}
