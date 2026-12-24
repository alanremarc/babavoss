// Where a path in the workdir really leads, so that no link takes a program out of it or past what it declares.
package hostio

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
	"github.com/alanremarc/babavoss/host/internal/ports"
)

const maxLinkHops = 40

// place is a checked path. Its links are resolved: root is the real workdir, and rel leads from there without any link.
type place struct {
	root string
	rel  string
}

func (p place) abs() string { return filepath.Join(p.root, p.rel) }

// open gives access to the workdir. Even a link that is put in the way after the check cannot lead out of it.
func (p place) open() (*os.Root, error) { return os.OpenRoot(p.root) }

// locate checks a path against the workdir and against what the program declares for the call, first as it is written and
// then as its links lead. With keepLink, a link at the path itself is not followed.
func locate(call domain.HostCallName, target string, keepLink bool, hctx ports.HostCallContext) (place, error) {
	root, err := realWorkdir(hctx.Workdir)
	if err != nil {
		return place{}, err
	}
	if filepath.IsAbs(target) || !staysInside(filepath.Clean(target)) {
		return place{}, outside(target)
	}
	if err := domain.CheckDeclaredPath(hctx.Paths, call, target); err != nil {
		return place{}, err
	}

	full := filepath.Join(root, target)
	var real string
	if keepLink && full != root {
		real, err = resolveLinks(filepath.Dir(full), 0)
		real = filepath.Join(real, filepath.Base(full))
	} else {
		real, err = resolveLinks(full, 0)
	}
	if err != nil {
		return place{}, fileError(target, err)
	}
	rel, err := filepath.Rel(root, real)
	if err != nil || !staysInside(rel) {
		return place{}, outside(target)
	}
	if err := domain.CheckDeclaredPath(hctx.Paths, call, filepath.ToSlash(rel)); err != nil {
		return place{}, err
	}
	return place{root: root, rel: rel}, nil
}

func realWorkdir(workdir string) (string, error) {
	if workdir == "" {
		return "", domain.NewError(domain.E_OUTSIDE, "session has no workdir")
	}
	abs, err := filepath.Abs(workdir)
	if err != nil {
		return "", err
	}
	real, err := filepath.EvalSymlinks(abs)
	if errors.Is(err, fs.ErrNotExist) {
		return "", domain.NewError(domain.E_NOT_FOUND, "the workdir of this session no longer exists: %s", workdir)
	}
	return real, err
}

func outside(target string) error {
	return domain.NewError(domain.E_OUTSIDE, "path %q leads out of the workdir", target)
}

// staysInside reports whether a clean relative path does not climb out.
func staysInside(rel string) bool {
	return rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// resolveLinks follows every link of a path, also when it ends in something that does not exist, or in a link to that.
func resolveLinks(path string, hops int) (string, error) {
	if hops > maxLinkHops {
		return "", errors.New("too many links")
	}
	if real, err := filepath.EvalSymlinks(path); err == nil || !errors.Is(err, fs.ErrNotExist) {
		return real, err
	}
	parent := filepath.Dir(path)
	if parent == path {
		return path, nil
	}
	if info, err := os.Lstat(path); err == nil && info.Mode()&fs.ModeSymlink != 0 {
		next, err := os.Readlink(path)
		if err != nil {
			return "", err
		}
		if !filepath.IsAbs(next) {
			// Not Join, which would drop "dir/.." before dir is known not to be a link.
			next = parent + string(filepath.Separator) + next
		}
		return resolveLinks(next, hops+1)
	}
	real, err := resolveLinks(parent, hops+1)
	return filepath.Join(real, filepath.Base(path)), err
}
