// Discover Git checkout identities without loading programs from linked worktrees.
package local

import (
	"context"
	"encoding/hex"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/alanremarc/babavoss/host/internal/domain"
)

type checkout struct {
	domain.Checkout
	root string
}

// Git's administrative name survives branch switches and worktree moves.
func treeKey(root, common string) string {
	file := filepath.Join(root, ".git")
	if file == common {
		return "primary"
	}
	if !regular(root, ".git") {
		return ""
	}
	data, err := os.ReadFile(file)
	if err != nil {
		return ""
	}
	admin, ok := strings.CutPrefix(strings.TrimSuffix(string(data), "\n"), "gitdir: ")
	if !ok {
		return ""
	}
	if !filepath.IsAbs(admin) {
		admin = filepath.Join(root, admin)
	}
	if filepath.Dir(admin) != filepath.Join(common, "worktrees") {
		return ""
	}
	id := filepath.Base(admin)
	if slug.MatchString(id) && id != "primary" && !strings.HasPrefix(id, "id-") {
		return id
	}
	return "id-" + hex.EncodeToString([]byte(id))
}

func gitCheckouts(ctx context.Context, project, root string) []checkout {
	if _, err := os.Lstat(filepath.Join(root, ".git")); err != nil {
		return nil
	}
	root, err := filepath.EvalSymlinks(root)
	if err != nil {
		return nil
	}
	common, err := command(ctx, root, "git", "rev-parse", "--path-format=absolute", "--git-common-dir")
	if err != nil {
		return nil
	}
	data, err := command(ctx, root, "git", "worktree", "list", "--porcelain", "-z")
	if err != nil {
		return nil
	}
	var result []checkout
	found := false
	for _, block := range strings.Split(string(data), "\x00\x00") {
		fields := strings.Split(block, "\x00")
		dir, ok := strings.CutPrefix(fields[0], "worktree ")
		if !ok || !filepath.IsAbs(dir) {
			continue
		}
		real, err := filepath.EvalSymlinks(dir)
		if err != nil || real != dir {
			continue
		}
		key := treeKey(dir, strings.TrimSuffix(string(common), "\n"))
		if key == "" {
			continue
		}
		if dir == root {
			key = ""
			found = true
		}
		var branch, head string
		for _, field := range fields[1:] {
			if b, ok := strings.CutPrefix(field, "branch refs/heads/"); ok {
				branch = b
			}
			if h, ok := strings.CutPrefix(field, "HEAD "); ok && len(h) >= 8 {
				head = h[:8]
			}
		}
		if branch == "" {
			branch = head
		}
		name := filepath.Base(dir)
		if strings.HasPrefix(name, "t3-") && strings.HasPrefix(branch, "t3/") {
			name = strings.TrimPrefix(branch, "t3/")
		}
		result = append(result, checkout{domain.Checkout{Project: project, Key: key, Name: name, Branch: branch}, dir})
	}
	if !found {
		return nil
	}
	return result
}

func (a *Apps) registeredCheckouts(ctx context.Context) []checkout {
	var result []checkout
	for project, scope := range a.Projects() {
		root := a.projectRoot(scope)
		result = append(result, gitCheckouts(ctx, project, root)...)
	}
	sort.Slice(result, func(i, j int) bool {
		if result[i].Project != result[j].Project {
			return result[i].Project < result[j].Project
		}
		return result[i].Key < result[j].Key
	})
	return result
}

func (a *Apps) Checkouts(ctx context.Context) []domain.Checkout {
	trees := a.registeredCheckouts(ctx)
	result := make([]domain.Checkout, len(trees))
	for i, tree := range trees {
		result[i] = tree.Checkout
	}
	return result
}
