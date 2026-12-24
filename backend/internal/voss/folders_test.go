// Tests one voss with babas that point at several folders.
package voss

import (
	"context"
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

func TestEachFolderHasItsOwnTools(t *testing.T) {
	b := newCounterBench(t)
	other := t.TempDir()
	dir := makeTool(t, other, "tally", scopeJS("tally"))
	writeFile(t, filepath.Join(dir, "SKILL.md"), []byte("---\nname: tally\ndescription: Tally promptware\n---\n# Tally\n"))
	names := func(path string) []string {
		t.Helper()
		status, body := b.api(b.info, http.MethodGet, path, nil)
		var answer struct {
			Tools  []struct{ Name string } // of /__api/tools
			Skills []struct{ Slug string } // of /__api/promptware
		}
		if err := json.Unmarshal([]byte(body), &answer); err != nil || status != http.StatusOK {
			t.Fatalf("%s = %d %s", path, status, body)
		}
		var out []string
		for _, tool := range answer.Tools {
			out = append(out, tool.Name)
		}
		for _, skill := range answer.Skills {
			out = append(out, skill.Slug)
		}
		return out
	}
	if got := names("/__api/tools?folder=" + url.QueryEscape(b.folder)); !slices.Equal(got, []string{"counter"}) {
		t.Errorf("the first folder has %v", got)
	}
	if got := names("/__api/tools?folder=" + url.QueryEscape(other)); !slices.Equal(got, []string{"tally"}) {
		t.Errorf("the other folder has %v", got)
	}
	if got := names("/__api/promptware?scope=folder&folder=" + url.QueryEscape(other)); !slices.Equal(got, []string{"tally"}) {
		t.Errorf("the promptware of the other folder is %v", got)
	}
	if got := names("/__api/promptware?scope=person"); slices.Contains(got, "tally") {
		t.Errorf("the person's own promptware is %v", got)
	}
}

func TestFoldersAreThoseThatBabasPointAt(t *testing.T) {
	b := newCounterBench(t)
	other := t.TempDir()
	makeTool(t, other, "counter", counterJS("v1", takesState))
	paths := func(asked string) []string {
		t.Helper()
		res, err := b.v.listFolders(t.Context(), asked)
		if err != nil {
			t.Fatal(err)
		}
		var out []string
		for _, folder := range res.Folders {
			if folder.Name != filepath.Base(folder.Path) || folder.Missing {
				t.Errorf("folder %+v", folder)
			}
			out = append(out, folder.Path)
		}
		return out
	}
	if got := paths(""); got != nil {
		t.Fatalf("without a baba the voss knows %v", got)
	}
	if got := paths(other); !slices.Equal(got, []string{other}) {
		t.Fatalf("the folder asked for is not listed: %v", got)
	}
	id := b.open(b.v, "")
	second, err := b.v.newBaba(t.Context(), contracts.ApiNewBabaRequest{Tool: "counter", Folder: other})
	if err != nil {
		t.Fatal(err)
	}
	waitFor(t, func() bool { // two changes can carry the same millisecond
		b.act(b.v, id, "inc", b.v.gen(id))
		return slices.Equal(paths(""), []string{b.folder, other})
	})

	// The babas of the folder asked from come first, and the others are there too.
	for dir, want := range map[string]string{b.folder: id, other: second.BabaID} {
		status, body := b.api(b.info, http.MethodGet, "/__api/babas?peek=1&folder="+url.QueryEscape(dir), nil)
		var listed contracts.ApiBabasResponse
		if err := json.Unmarshal([]byte(body), &listed); err != nil || status != http.StatusOK || len(listed.Babas) != 2 || listed.Babas[0].BabaID != want {
			t.Fatalf("listed from %s: %d %s", dir, status, body)
		}
	}
	if status, _ := b.api(b.info, http.MethodDelete, "/__api/babas/"+second.BabaID, nil); status != http.StatusOK {
		t.Fatalf("DELETE = %d", status)
	}
	if got := paths(""); !slices.Equal(got, []string{b.folder}) {
		t.Fatalf("after the last baba of a folder is gone: %v", got)
	}
}

func TestABabaOutlivesItsFolder(t *testing.T) {
	b := newCounterBench(t)
	work := filepath.Join(t.TempDir(), "work")
	file := b.file("reader.js", `window.__baba = {
  form: "test/1",
  about: { name: "reader", description: "Reads a file", paths: { read: ["**"] } },
  view: () => ({ route: "/", title: "Reader", facts: {}, actions: [{ name: "read" }] }),
  act: async () => {
    try { return { ok: true, summary: (await window.__babaHost.fs.read({ path: "notes.txt" })).content } }
    catch (error) { return { ok: true, summary: String(error.message ?? error) } }
  },
  dump: () => ({}),
  boot: () => {},
}`)
	writeFile(t, filepath.Join(work, "notes.txt"), []byte("milk"))
	opened, err := b.v.newBaba(t.Context(), contracts.ApiNewBabaRequest{File: file, Folder: work})
	if err != nil {
		t.Fatal(err)
	}
	read := func(gen int) string {
		t.Helper()
		res, err := b.v.actForAgent(t.Context(), contracts.ApiActRequest{BabaID: opened.BabaID, Action: "read", Gen: gen})
		if err != nil || !res.OK {
			t.Fatalf("read = (%+v, %v)", res, err)
		}
		return res.Summary
	}
	if got := read(0); got != "milk" {
		t.Fatalf("read %q", got)
	}
	if entries, err := os.ReadDir(work); err != nil || len(entries) != 1 {
		t.Fatalf("the voss wrote into the folder: %v, %v", entries, err)
	}
	b.close(b.v, opened.BabaID)
	if err := os.RemoveAll(work); err != nil {
		t.Fatal(err)
	}

	if row := b.row(b.v, opened.BabaID); row == nil || row.Folder != work {
		t.Fatalf("listed as %+v", row)
	}
	if got := read(1); !strings.Contains(got, "no longer exists") || !strings.Contains(got, work) {
		t.Fatalf("a read without the folder says %q", got)
	}
	folders, err := b.v.listFolders(t.Context(), "")
	if err != nil || len(folders.Folders) != 1 || !folders.Folders[0].Missing {
		t.Fatalf("folders = %+v, %v", folders, err)
	}
	if _, err := os.Stat(work); !os.IsNotExist(err) {
		t.Fatal("the folder came back")
	}
}

func TestDeletedBabaIsGone(t *testing.T) {
	b := newCounterBench(t)
	id := b.open(b.v, "")
	b.act(b.v, id, "inc", 0)
	b.close(b.v, id)
	if b.row(b.v, id) == nil {
		t.Fatal("a sleeping baba is not listed")
	}
	if status, body := b.api(b.info, http.MethodDelete, "/__api/babas/"+id, nil); status != http.StatusOK || !strings.Contains(body, `"removed":true`) {
		t.Fatalf("DELETE = %d %s", status, body)
	}
	if b.row(b.v, id) != nil || b.hasFolder(id) {
		t.Fatal("something of the deleted baba is left")
	}
	if events, err := b.v.audit.Read(context.Background(), id); err != nil || len(events) != 0 {
		t.Fatalf("its log is left: %v, %v", events, err)
	}
}
