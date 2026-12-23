// Tests what the voss says a typed path is.
package voss

import (
	"encoding/json"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func (b *counterBench) place(typed string, status int) contracts.ApiPlaceResponse {
	b.t.Helper()
	got, body := b.api(b.info, http.MethodGet, "/__api/place?path="+url.QueryEscape(typed)+"&homeDir="+url.QueryEscape(b.home), nil)
	if got != status {
		b.t.Fatalf("place %q = %d %s, want %d", typed, got, body, status)
	}
	var answer contracts.ApiPlaceResponse
	if err := json.Unmarshal([]byte(body), &answer); err != nil {
		b.t.Fatal(err)
	}
	return answer
}

func TestPlaceOfATypedPath(t *testing.T) {
	user := t.TempDir()
	t.Setenv("HOME", user)
	b := newCounterBench(t)
	work := filepath.Join(user, "Work", "shop")
	if err := os.MkdirAll(work, 0o755); err != nil {
		t.Fatal(err)
	}

	for _, typed := range []string{work, work + "/", "~/Work/shop", " ~/Work/shop "} {
		if got := b.place(typed, 200); got != (contracts.ApiPlaceResponse{Kind: contracts.PlaceFolder, Path: work, DisplayPath: "~/Work/shop", Name: "shop"}) {
			t.Errorf("place %q = %+v", typed, got)
		}
	}
	if home, err := b.v.homes.GetByPath(t.Context(), work); err != nil || home != nil {
		t.Fatalf("asking made a home: %+v, %v", home, err)
	}
	if got := b.place("~", 200); got.Path != user || got.Kind != contracts.PlaceFolder {
		t.Errorf("place ~ = %+v", got)
	}
	b.open(b.v, "")
	if got := b.place(b.home, 200); got.Slug == "" {
		t.Errorf("a home is not known as one: %+v", got)
	}

	file := b.file("tally.js", scopeJS("tally"))
	if got := b.place(file, 200); got.Kind != contracts.PlaceFirmware || got.Path != file || got.Name != "tally" || got.Description != "Counts its actions" || got.HasUI {
		t.Errorf("place of a firmware file = %+v", got)
	}
	if got := b.place(filepath.Join(b.dist, "blueprint.js"), 200); got.Name != "counter" {
		t.Errorf("place of built firmware = %+v", got)
	}
	if given, err := b.v.given.Paths(b.home); err != nil || len(given) != 0 {
		t.Errorf("asking gave the file: %v, %v", given, err)
	}

	b.place(b.file("broken.js", `throw new Error("half a build")`), http.StatusUnprocessableEntity)
	b.place(b.file("notes.txt", "milk"), http.StatusNotFound)
	b.place(filepath.Join(user, "Wor"), http.StatusNotFound)
	b.place("/gone.js", http.StatusNotFound)
	for _, typed := range []string{"", "Work", "./Work", "~vlad"} {
		b.place(typed, http.StatusBadRequest)
	}
}

func TestHomesTellTheWorktreesNobodyOpened(t *testing.T) {
	b := newCounterBench(t)
	repo := filepath.Join(t.TempDir(), "shop")
	worktree := func(name, branch string) string {
		dir, admin := filepath.Join(filepath.Dir(repo), name), filepath.Join(repo, ".git", "worktrees", name)
		writeFile(t, filepath.Join(dir, ".git"), []byte("gitdir: "+admin+"\n"))
		writeFile(t, filepath.Join(admin, "gitdir"), []byte(filepath.Join(dir, ".git")+"\n"))
		writeFile(t, filepath.Join(admin, "HEAD"), []byte("ref: refs/heads/"+branch+"\n"))
		writeFile(t, filepath.Join(admin, "commondir"), []byte("../..\n"))
		return dir
	}
	writeFile(t, filepath.Join(repo, ".git", "HEAD"), []byte("ref: refs/heads/main\n"))
	opened, waiting, gone := worktree("hud", "feat/hud"), worktree("cart", "fix/cart"), worktree("gone", "old")
	if err := os.RemoveAll(gone); err != nil {
		t.Fatal(err)
	}

	list := func() (homes, worktrees []string) {
		t.Helper()
		all, err := b.v.listHomes(t.Context(), "")
		if err != nil {
			t.Fatal(err)
		}
		for _, home := range all.Homes {
			homes = append(homes, home.Branch)
		}
		for _, at := range all.Worktrees {
			if at.RepoRoot != repo || at.IsWorktree != (at.Path != repo) {
				t.Errorf("worktree %+v", at)
			}
			worktrees = append(worktrees, at.Path+" "+at.Branch)
		}
		return homes, worktrees
	}
	if _, worktrees := list(); len(worktrees) != 0 {
		t.Fatalf("no home is in the repository, and it lists %v", worktrees)
	}
	if _, err := b.v.addHome(t.Context(), contracts.ApiAddHomeRequest{Path: opened}); err != nil {
		t.Fatal(err)
	}
	homes, worktrees := list()
	if want := []string{repo + " main", waiting + " fix/cart"}; !slices.Contains(homes, "feat/hud") || !slices.Equal(worktrees, want) {
		t.Fatalf("homes on %s, not opened: %v, want %v", strings.Join(homes, " "), worktrees, want)
	}
}
