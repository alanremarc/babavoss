// Tests the addresses of babas.
package voss

import (
	"context"
	"fmt"
	"net/url"
	"testing"

	"github.com/alanremarc/babavoss/backend/internal/contracts"
)

func TestAddress(t *testing.T) {
	b := newCounterBench(t)
	ctx := context.Background()
	one := b.open(b.v, "")
	if _, err := b.v.renameBaba(ctx, one, "Q3 numbers"); err != nil {
		t.Fatal(err)
	}
	address := b.row(b.v, one).Address
	if want := b.v.address() + "/q3-numbers"; address != want {
		t.Fatalf("address = %q, want %q", address, want)
	}
	for _, target := range []string{"q3-numbers", "Q3 Numbers", address, b.v.address() + "/" + one, one} {
		if id, err := b.v.babaAt(ctx, target); id != one || err != nil {
			t.Errorf("babaAt(%q) = (%q, %v), want %s", target, id, err, one)
		}
	}
	if id, err := b.v.babaAt(ctx, "counter"); id != "" || err != nil {
		t.Errorf("a skill name = (%q, %v), want nothing", id, err)
	}
	for _, target := range []string{"elsewhere/q3-numbers", b.v.address() + "/nobody", b.v.address() + "/shop/q3-numbers"} {
		if id, err := b.v.babaAt(ctx, target); err == nil {
			t.Errorf("babaAt(%q) = %q, want an error", target, id)
		}
	}
	if status, body := b.api(b.info, "GET", "/__api/address?target="+url.QueryEscape(address), nil); status != 200 || body != `{"babaId":"`+one+`"}` {
		t.Fatalf("GET address = %d %s", status, body)
	}
}

func TestLinkByName(t *testing.T) {
	b := newCounterBench(t)
	ctx := context.Background()
	id := b.open(b.v, "")
	for name, place := range map[string]string{
		"Q3 numbers": "q3-numbers",
		"Žlutý kůň":  url.PathEscape("žlutý-kůň"),
		"Audit":      "audit", // no name is a page of Studio
		"🙂":          id,
	} {
		if _, err := b.v.renameBaba(ctx, id, name); err != nil {
			t.Fatal(err)
		}
		want := fmt.Sprintf("http://localhost:%d/%s", b.info.Port, place)
		if got := b.row(b.v, id).StudioURL; got != want {
			t.Errorf("link of %q in the list = %q, want %q", name, got, want)
		}
		opened, err := b.v.openBaba(ctx, contracts.ApiOpenBabaRequest{Skill: "counter", BabaID: id, HomeDir: b.home})
		if err != nil || opened.StudioURL != want {
			t.Errorf("link of %q when opened = %q, %v, want %q", name, opened.StudioURL, err, want)
		}
	}
}
