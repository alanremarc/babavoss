// Exercise local discovery while the player stays open and across project registration.
package local

import (
	"os"
	"path/filepath"
	"testing"
)

func TestLocalBabasFollowTheFolder(t *testing.T) {
	root := filepath.Join(t.TempDir(), "atlas")
	apps, err := Discover(root, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	const folder = ".local/babas/first-look"
	const path = "/atlas/first-look"
	dir := filepath.Join(root, folder)
	writeFixture(t, filepath.Join(dir, "views.json"), `[{"title":"Turn","query":"moment=turn"}]`)
	if apps.Resolve(path) != "" || len(apps.List()) != 0 {
		t.Fatal("unfinished baba visible")
	}
	writeFixture(t, filepath.Join(dir, "main.tsx"), "document.title='ready'")
	id := apps.Resolve(path)
	if id == "" || apps.Resolve("/atlas@other/first-look") != "" || apps.Resolve("/personal/first-look") != "" {
		t.Fatal(id)
	}
	list := apps.List()
	if len(list) != 1 || list[0].ID != id || list[0].Path != path || list[0].Title != "First look" || list[0].Folder != folder || list[0].ToolVersion != "" || len(list[0].Views) != 1 || list[0].Views[0].Query != "moment=turn" {
		t.Fatal(list)
	}
	if _, err := apps.Asset(id, "index.html"); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(dir, filepath.Join(root, "saved")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(root, "saved"), dir); err != nil {
		t.Fatal(err)
	}
	if apps.Resolve(path) != "" || len(apps.List()) != 0 {
		t.Fatal("followed symlink")
	}
	if _, err := apps.Asset(id, "index.html"); err == nil {
		t.Fatal("stale handle")
	}
}

func TestLocalBabasDuringRegistrationAndPromotion(t *testing.T) {
	root, data := t.TempDir(), t.TempDir()
	install(t, root, ".local/babas/glance", "local")
	apps, err := DiscoverPersonal(data)
	if err != nil {
		t.Fatal(err)
	}
	choice, err := apps.ChooseProject(t.Context(), root)
	if err != nil || choice.Count != 1 {
		t.Fatal(choice, err)
	}
	if err := apps.AddProject(choice.Selection, "atlas"); err != nil {
		t.Fatal(err)
	}
	install(t, root, ".local/babas/sketch", "new")
	if got, err := apps.Asset(apps.Resolve("/atlas/sketch"), "index.html"); err != nil || string(got) != "new" {
		t.Fatal(string(got), err)
	}
	old := apps.Resolve("/atlas/glance")
	install(t, root, "examples/art/babas/glance", "packaged")
	apps, err = DiscoverPersonal(data)
	if err != nil {
		t.Fatal(err)
	}
	if old == "" || apps.Resolve("/atlas/glance") != "atlas/art/glance" || len(apps.List()) != 2 {
		t.Fatal(apps.List())
	}
	if _, err := apps.Asset(old, "index.html"); err == nil {
		t.Fatal("local baba shadows installed baba")
	}
}
