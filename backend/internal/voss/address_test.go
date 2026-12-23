// Tests the addresses of babas.
package voss

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestAddress(t *testing.T) {
	b := newCounterBench(t)
	ctx := context.Background()
	one, two := b.open(b.v, ""), b.open(b.v, "")
	name := func(id, name string) {
		t.Helper()
		if _, err := b.v.renameBaba(ctx, id, "", name); err != nil {
			t.Fatal(err)
		}
	}
	name(one, "Q3 numbers")
	address := b.row(b.v, one).Address
	parts := strings.Split(address, "/")
	if len(parts) != 3 || parts[0] != b.v.address() || parts[2] != "q3-numbers" {
		t.Fatalf("address = %q", address)
	}
	home := parts[1]
	for _, target := range []string{"q3-numbers", "Q3 Numbers", home + "/q3-numbers", address, home + "/" + one, one} {
		if id, err := b.v.babaAt(ctx, target, b.home); id != one || err != nil {
			t.Errorf("BabaAt(%q) = (%q, %v), want %s", target, id, err, one)
		}
	}
	if id, err := b.v.babaAt(ctx, "counter", b.home); id != "" || err != nil {
		t.Errorf("a skill name = (%q, %v), want nothing", id, err)
	}
	for _, target := range []string{"elsewhere/" + home + "/q3-numbers", "nowhere/q3-numbers", home + "/nobody", "a/b/c/d"} {
		if id, err := b.v.babaAt(ctx, target, b.home); err == nil {
			t.Errorf("BabaAt(%q) = %q, want an error", target, id)
		}
	}
	if status, body := b.api(b.info, "GET", "/__api/address?target="+url.QueryEscape(address), nil); status != 200 || body != `{"babaId":"`+one+`"}` {
		t.Fatalf("GET address = %d %s", status, body)
	}

	// Two babas of one home with one name go by their ids, and the name alone names neither.
	name(two, "q3  NUMBERS")
	if got, want := b.row(b.v, two).Address, parts[0]+"/"+home+"/"+two; got != want {
		t.Fatalf("address of a shared name = %q, want %q", got, want)
	}
	if _, err := b.v.babaAt(ctx, "q3-numbers", b.home); err == nil || !strings.Contains(err.Error(), one) || !strings.Contains(err.Error(), two) {
		t.Fatalf("a shared name = %v, want both ids", err)
	}
}

func TestAddressOfAWorktree(t *testing.T) {
	b := newCounterBench(t)
	ctx := context.Background()
	// The home becomes a worktree of a repository "Shop" on the branch feat/hud.
	gitDir := filepath.Join(t.TempDir(), "Shop", ".git", "worktrees", "hud")
	if err := os.MkdirAll(gitDir, 0o755); err != nil {
		t.Fatal(err)
	}
	write := func(path, text string) {
		t.Helper()
		if err := os.WriteFile(path, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(gitDir, "HEAD"), "ref: refs/heads/feat/hud\n")
	write(filepath.Join(b.home, ".git"), "gitdir: "+gitDir+"\n")

	id := b.open(b.v, "")
	if _, err := b.v.renameBaba(ctx, id, "", "Foru"); err != nil {
		t.Fatal(err)
	}
	want := b.v.address() + "/shop@feat-hud/foru"
	if got := b.row(b.v, id).Address; got != want {
		t.Fatalf("address = %q, want %q", got, want)
	}
	homes, err := b.v.listHomes(ctx, "")
	if err != nil || len(homes.Homes) != 1 || homes.Homes[0].Address != b.v.address()+"/shop@feat-hud" {
		t.Fatalf("homes = %+v, %v", homes.Homes, err)
	}
	// The slug of the home leads to it too, as before.
	for _, target := range []string{want, "shop@feat-hud/foru", "Shop@feat-hud/Foru", homes.Homes[0].Slug + "/foru"} {
		if got, err := b.v.babaAt(ctx, target, ""); got != id || err != nil {
			t.Errorf("BabaAt(%q) = (%q, %v), want %s", target, got, err, id)
		}
	}
}

func TestLinkByName(t *testing.T) {
	b := newCounterBench(t)
	ctx := context.Background()
	one, two := b.open(b.v, ""), b.open(b.v, "")
	home, err := b.v.homes.GetByPath(ctx, b.home)
	if err != nil || home == nil {
		t.Fatalf("home = %v, %v", home, err)
	}
	expect := func(id, name, place string) {
		t.Helper()
		if _, err := b.v.renameBaba(ctx, id, "", name); err != nil {
			t.Fatal(err)
		}
		want := fmt.Sprintf("http://localhost:%d/%s%s", b.info.Port, home.Slug, place)
		if got := b.row(b.v, id).StudioURL; got != want {
			t.Errorf("link of %q in the list = %q, want %q", name, got, want)
		}
		opened, err := b.v.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "counter", BabaID: id, HomeDir: b.home})
		if err != nil || opened.StudioURL != want {
			t.Errorf("link of %q when opened = %q, %v, want %q", name, opened.StudioURL, err, want)
		}
	}
	expect(two, "Money", "/money")
	expect(one, "Q3 numbers", "/q3-numbers")
	expect(one, "Žlutý kůň", "/"+url.PathEscape("žlutý-kůň"))
	// A name that is a page of Studio, or that two babas share, leaves the id.
	for _, page := range []string{"babas", "skills", "Audit", "settings"} {
		expect(one, page, "/babas/"+one)
	}
	expect(one, "money", "/babas/"+one)
	if got, want := b.row(b.v, two).StudioURL, "/babas/"+two; !strings.HasSuffix(got, want) {
		t.Errorf("link of a shared name = %q, want %q", got, want)
	}
}
