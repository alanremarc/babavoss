// Unit tests for default names and avatars, and for what counts as a usable one.
package core

import (
	"fmt"
	"strings"
	"testing"
)

func TestDrawsFollowTheSeed(t *testing.T) {
	// tests/sdk/birth.spec.ts expects the same numbers of the SDK.
	draw := draws("explorer-07a18b05")
	if got := fmt.Sprintf("%.6f %.6f %.6f", draw(), draw(), draw()); got != "0.232523 0.788285 0.623284" {
		t.Fatalf("draws = %s", got)
	}
}

func TestDefaultNames(t *testing.T) {
	taken := []string{}
	for i := range 400 {
		seed := fmt.Sprintf("review-%08x", i*7919)
		name := DefaultName(seed, taken)
		if name != DefaultName(seed, taken) {
			t.Fatalf("%s is born under two names", seed)
		}
		if NameTaken(name, taken) || NameTaken(strings.ToUpper(name), taken) {
			t.Fatalf("%q given twice", name)
		}
		if clean, err := CleanName(name); err != nil || clean != name || len(name) > 7 {
			t.Fatalf("name %q: %v", name, err)
		}
		taken = append(taken, name)
	}
	every := []string{}
	for _, a := range nameStarts {
		for _, b := range nameEnds {
			every = append(every, a+b)
		}
	}
	if name := DefaultName("x", every); !strings.HasSuffix(name, " 2") {
		t.Fatalf("with every name taken: %q", name)
	}
	for _, bad := range unwanted {
		for i := range 3000 {
			if name := DefaultName(fmt.Sprint(i), nil); strings.EqualFold(name, bad) {
				t.Fatalf("a baba is called %q", name)
			}
		}
	}
}

func TestDefaultAvatars(t *testing.T) {
	looks := map[string]bool{}
	for i := range 300 {
		seed := fmt.Sprintf("review-%08x", i*7919)
		for _, svg := range []string{DefaultAvatar(seed), DefaultMark(seed)} {
			if clean, err := CleanAvatar(svg); err != nil || clean != svg {
				t.Fatalf("%v\n%s", err, svg)
			}
		}
		looks[DefaultAvatar(seed)] = true
	}
	if len(looks) < 240 {
		t.Fatalf("only %d of 300 babas look different", len(looks))
	}
}

func TestCleanAvatar(t *testing.T) {
	const ns = `xmlns="http://www.w3.org/2000/svg"`
	for svg, want := range map[string]string{
		`<svg ` + ns + ` viewBox="0 0 24 24"/>`:                                 "",
		`<?xml version="1.0"?><svg ` + ns + ` viewBox="-5,-5,10,10"><g/></svg>`: "",
		``:                                      "must be an SVG",
		`<html/>`:                               "must be an SVG",
		`<svg ` + ns + ` viewBox="0 0 24 24">`:  "must be an SVG",
		`<svg viewBox="0 0 24 24"/>`:            "needs xmlns",
		`<svg ` + ns + `/>`:                     "square viewBox",
		`<svg ` + ns + ` viewBox="0 0 24 12"/>`: "square viewBox",
		`<svg ` + ns + ` viewBox="0 0 1 1">` + strings.Repeat(" ", 17000) + `</svg>`: "at most 16 KB",
	} {
		_, err := CleanAvatar(svg)
		if (want == "") != (err == nil) || err != nil && !strings.Contains(err.Error(), want) {
			t.Errorf("%.60s: %v, want %q", svg, err, want)
		}
	}
}

func TestNamesThatShareALinkAreOneName(t *testing.T) {
	if !NameTaken("Foru 2", []string{"foru-2"}) || NameTaken("Foru 3", []string{"foru-2"}) {
		t.Fatal("names are not compared as an address writes them")
	}
	if NameTaken("🙂", []string{"🦊"}) {
		t.Fatal("two names without a letter were taken for one")
	}
}
