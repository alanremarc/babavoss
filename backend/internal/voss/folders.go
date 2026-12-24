// Folders: the ones babas point at, and the other worktrees of their repositories.
package voss

import (
	"cmp"
	"context"
	"net/http"
	"strings"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
	"github.com/alanremarc/babavoss/backend/internal/core"
)

func (v *Voss) folderOrDefault(dir string) string {
	return cmp.Or(v.abs(strings.TrimSpace(dir)), v.defaultFolder)
}

// folderFromQuery is the folder a request is about, or "" when it names none.
func (v *Voss) folderFromQuery(r *http.Request) string {
	return v.abs(strings.TrimSpace(r.URL.Query().Get("folder")))
}

// listFolders lists the folders that babas point at, the one with the newest change first, and the one asked for even
// when no baba points at it.
func (v *Voss) listFolders(ctx context.Context, asked string) (contracts.ApiFoldersResponse, error) {
	all, err := v.listBabas(ctx, true, false)
	if err != nil {
		return contracts.ApiFoldersResponse{}, err
	}
	res := contracts.ApiFoldersResponse{Folders: []contracts.ApiFolder{}, Worktrees: []contracts.ApiFolder{}}
	known := map[string]bool{"": true}
	add := func(list *[]contracts.ApiFolder, dir string) {
		if !known[dir] {
			known[dir] = true
			*list = append(*list, v.describeFolder(dir))
		}
	}
	for _, baba := range all.Babas {
		add(&res.Folders, v.abs(baba.Folder))
	}
	add(&res.Folders, asked)

	looked := map[string]bool{"": true}
	for _, folder := range res.Folders {
		if repo := folder.RepoRoot; !looked[repo] {
			looked[repo] = true
			for _, dir := range v.checkouts(repo) {
				add(&res.Worktrees, dir)
			}
		}
	}
	return res, nil
}

func (v *Voss) describeFolder(dir string) contracts.ApiFolder {
	folder := contracts.ApiFolder{
		Name:        core.FolderName(dir),
		Path:        dir,
		DisplayPath: core.ShortenHomePath(dir, v.files.UserHome()),
		Missing:     !v.files.IsDir(dir),
	}
	if !folder.Missing {
		git := v.inspectGit(dir)
		folder.IsWorktree, folder.Branch, folder.RepoRoot = git.IsWorktree, git.Branch, git.RepoRoot
	}
	return folder
}
