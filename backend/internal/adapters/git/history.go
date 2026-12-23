// Older versions of a firmware file, found with the git program in the repository around the file.
package git

import (
	"context"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/alanremarc/babavoss/backend/internal/adapters/files"
	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

// historyTimeout bounds one search, since a repository can be very large.
const historyTimeout = 20 * time.Second

var blobPattern = regexp.MustCompile(`^[0-9a-f]{40}$`)

// History finds firmware in git repositories. It only reads them.
type History struct{}

var _ contracts.FirmwareHistory = History{}

// repository is a checkout, and the place of one file in it.
type repository struct {
	dir  string // the top of the checkout
	file string // from the top of the checkout, with slashes
}

// run returns what a git command prints, or false when it fails.
func (r repository) run(ctx context.Context, args ...string) (string, bool) {
	cmd := exec.CommandContext(ctx, "git", append([]string{"-C", r.dir, "--literal-pathspecs"}, args...)...)
	// A voss that was started from a git hook has these set for another repository.
	cmd.Env = slices.DeleteFunc(os.Environ(), func(entry string) bool {
		name, _, _ := strings.Cut(entry, "=")
		return slices.Contains([]string{"GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR", "GIT_PREFIX", "GIT_OBJECT_DIRECTORY"}, name)
	})
	cmd.Env = append(cmd.Env, "GIT_NO_LAZY_FETCH=1", "GIT_TERMINAL_PROMPT=0", "GIT_OPTIONAL_LOCKS=0")
	out, err := cmd.Output()
	return string(out), err == nil
}

// around finds the repository a file lies in, or lay in before it was deleted.
func around(ctx context.Context, file string) (repository, bool) {
	file = files.Abs(file)
	if real, err := filepath.EvalSymlinks(file); err == nil {
		file = real
	}
	dir := filepath.Dir(file)
	for !files.IsDir(dir) && dir != filepath.Dir(dir) {
		dir = filepath.Dir(dir)
	}
	below, err := filepath.Rel(dir, file)
	if err != nil {
		return repository{}, false
	}
	out, ok := repository{dir: dir}.run(ctx, "rev-parse", "--show-toplevel", "--show-prefix")
	top, prefix, _ := strings.Cut(strings.TrimSuffix(out, "\n"), "\n")
	return repository{dir: top, file: prefix + filepath.ToSlash(below)}, ok && top != ""
}

// commitWith finds the newest commit that holds a version at the file's place, or "".
func (r repository) commitWith(ctx context.Context, version string) string {
	if !blobPattern.MatchString(version) {
		return ""
	}
	if _, ok := r.run(ctx, "cat-file", "-e", version); !ok {
		return ""
	}
	// These commits brought the version or took it away. One that took it away has a parent that holds it.
	out, _ := r.run(ctx, "log", "--all", "--reflog", "--full-history", "-m", "--no-show-signature", "--no-patch",
		"--find-object="+version, "--format=%H %P", "--", r.file)
	for _, commit := range strings.Fields(out) {
		if held, ok := r.run(ctx, "rev-parse", "--verify", "--quiet", commit+":"+r.file); ok && strings.TrimSpace(held) == version {
			return commit
		}
	}
	return ""
}

// Holds says whether a commit holds the version at the file's place.
func (History) Holds(ctx context.Context, file, version string) bool {
	ctx, cancel := context.WithTimeout(ctx, historyTimeout)
	defer cancel()
	repo, ok := around(ctx, file)
	return ok && repo.commitWith(ctx, version) != ""
}

// Take writes the firmware and the files beside it, as a commit with that version holds them, into a temporary folder.
func (History) Take(ctx context.Context, file, version string) (taken string, remove func()) {
	ctx, cancel := context.WithTimeout(ctx, historyTimeout)
	defer cancel()
	nothing := func() {}
	repo, ok := around(ctx, file)
	if !ok {
		return "", nothing
	}
	commit := repo.commitWith(ctx, version)
	if commit == "" {
		return "", nothing
	}
	temp, err := os.MkdirTemp("", "babavoss-firmware-")
	if err != nil {
		return "", nothing
	}
	remove = func() { _ = os.RemoveAll(temp) }
	// The folder keeps its name, since that says whether a build made it.
	folder := filepath.Join(temp, filepath.Base(filepath.Dir(files.Abs(file))))
	if !repo.writeFolder(ctx, commit, version, folder) {
		remove()
		return "", nothing
	}
	return filepath.Join(folder, path.Base(repo.file)), remove
}

// writeFolder writes the file of a commit and the files beside it into a folder.
func (r repository) writeFolder(ctx context.Context, commit, version, folder string) bool {
	beside := map[string]string{path.Base(r.file): version} // the hash of each file, by its path in the folder
	tree := commit + ":"
	if dir := path.Dir(r.file); dir != "." {
		tree += dir
	}
	listed, ok := r.run(ctx, "ls-tree", "-r", "-z", tree)
	if !ok {
		return false
	}
	all := make(map[string]string)
	for _, line := range strings.Split(listed, "\x00") {
		about, name, _ := strings.Cut(line, "\t")
		if kind := strings.Fields(about); len(kind) == 3 && strings.HasPrefix(kind[0], "100") && filepath.IsLocal(filepath.FromSlash(name)) {
			all[name] = kind[2]
		}
	}
	// Any other folder may hold anything, so a file in it is taken alone, as the registry does.
	_, hasPage := all["index.html"]
	if path.Base(r.file) == contracts.FirmwareFile && (filepath.Base(folder) == "dist" || hasPage) {
		beside = all
	}
	for name, hash := range beside {
		content, ok := r.run(ctx, "cat-file", "blob", hash)
		if !ok {
			return false
		}
		target := filepath.Join(folder, filepath.FromSlash(name))
		if os.MkdirAll(filepath.Dir(target), 0o755) != nil || os.WriteFile(target, []byte(content), 0o644) != nil {
			return false
		}
	}
	return true
}
