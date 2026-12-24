// Tests against repositories that git itself made.
package gitrepo

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

// git runs git without the configuration of this machine, and also without a repository around it.
func git(t *testing.T, dir string, args ...string) {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", "-c", "protocol.file.allow=always"}, args...)...)
	cmd.Dir = dir
	cmd.Env = []string{"PATH=" + os.Getenv("PATH"), "HOME=" + dir, "GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL=/dev/null"}
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
}

func realTemp(t *testing.T) string {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return dir
}

func repo(t *testing.T, dir string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Join(dir, "sub", "deep"), 0o755); err != nil {
		t.Fatal(err)
	}
	git(t, dir, "init", "-q", "-b", "main")
	git(t, dir, "commit", "-q", "--allow-empty", "-m", "first")
}

func wantInfo(t *testing.T, got, want domain.WorkdirInfo) {
	t.Helper()
	want.Name, want.DisplayPath = filepath.Base(want.Path), want.Path
	if got != want {
		t.Errorf("got  %+v\nwant %+v", got, want)
	}
}

func TestInspectAndListWorktrees(t *testing.T) {
	base := realTemp(t)
	main, linked, detached, gone := filepath.Join(base, "main"), filepath.Join(base, "a-linked"), filepath.Join(base, "b-detached"), filepath.Join(base, "gone")
	repo(t, main)
	git(t, main, "worktree", "add", "-q", "-b", "feat/x", linked)
	git(t, main, "worktree", "add", "-q", "--detach", detached)
	git(t, main, "worktree", "add", "-q", "-b", "gone", gone)
	if err := os.RemoveAll(gone); err != nil {
		t.Fatal(err)
	}

	i := &Inspector{home: "/nowhere"}
	atMain := domain.WorkdirInfo{Path: main, IsGit: true, Branch: "main", RepoRoot: main}
	atLinked := domain.WorkdirInfo{Path: linked, IsGit: true, IsWorktree: true, Branch: "feat/x", RepoRoot: main}
	wantInfo(t, i.Inspect(main), atMain)
	wantInfo(t, i.Inspect(linked), atLinked)
	wantInfo(t, i.Inspect(gone), domain.WorkdirInfo{Path: gone, Missing: true})
	inside := atMain
	inside.Path = filepath.Join(main, "sub", "deep")
	wantInfo(t, i.Inspect(inside.Path), inside)

	head := i.Inspect(detached)
	if len(head.Branch) != 7 || !head.IsWorktree {
		t.Errorf("detached = %+v", head)
	}
	for _, root := range []string{main, linked} { // a linked worktree leads to the whole repository too
		all := i.ListWorktrees(root)
		if len(all) != 3 {
			t.Fatalf("worktrees = %+v", all)
		}
		wantInfo(t, all[0], atMain)
		wantInfo(t, all[1], atLinked)
		wantInfo(t, all[2], head)
	}
}

func TestBareRepositoriesAndSubmodules(t *testing.T) {
	base := realTemp(t)
	main, bare, linked := filepath.Join(base, "main"), filepath.Join(base, "bare.git"), filepath.Join(base, "linked")
	repo(t, main)
	git(t, base, "clone", "-q", "--bare", main, bare)
	git(t, bare, "worktree", "add", "-q", linked, "main")

	i := &Inspector{home: base}
	info := i.Inspect(linked)
	if want := (domain.WorkdirInfo{Path: linked, Name: "linked", DisplayPath: "~/linked", IsGit: true, IsWorktree: true, Branch: "main", RepoRoot: bare}); info != want {
		t.Errorf("worktree of a bare repository = %+v", info)
	}
	if all := i.ListWorktrees(bare); len(all) != 1 || all[0] != info {
		t.Errorf("worktrees of a bare repository = %+v", all)
	}

	git(t, main, "submodule", "add", "-q", bare, "module")
	module := filepath.Join(main, "module")
	if info := i.Inspect(module); !info.IsGit || info.IsWorktree || info.RepoRoot != module || info.Branch != "main" {
		t.Errorf("submodule = %+v", info)
	}
}

func TestADirectoryWithoutGit(t *testing.T) {
	i, dir := &Inspector{home: "/nowhere"}, realTemp(t)
	wantInfo(t, i.Inspect(dir), domain.WorkdirInfo{Path: dir})
	if all := i.ListWorktrees(dir); len(all) != 0 {
		t.Errorf("worktrees = %+v", all)
	}
	file := filepath.Join(dir, ".git")
	for _, content := range []string{"", "gitdir: /nowhere/at/all\n"} {
		if err := os.WriteFile(file, []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		wantInfo(t, i.Inspect(dir), domain.WorkdirInfo{Path: dir})
	}
	wantInfo(t, i.Inspect(file), domain.WorkdirInfo{Path: file, Missing: true})
	if info := i.Inspect(""); !info.Missing || info.IsGit {
		t.Errorf("no directory = %+v", info)
	}
	if New().home == "" {
		t.Error("New does not know the home directory")
	}
}
