// Tests for slugs and made-up session names.
package domain

import (
	"fmt"
	"slices"
	"strings"
	"testing"
)

func TestIsValidSlug(t *testing.T) {
	for _, good := range []string{"a", "kizi", "kizi-2", "4f2a-09", strings.Repeat("a", MaxSlugLength)} {
		if !IsValidSlug(good) {
			t.Errorf("%q must be valid", good)
		}
	}
	for _, bad := range []string{"", "-", "-a", "a-", "a--b", "A", "a b", "a/b", "a\n", "é", strings.Repeat("a", MaxSlugLength+1)} {
		if IsValidSlug(bad) {
			t.Errorf("%q must not be valid", bad)
		}
	}
}

func TestSlugify(t *testing.T) {
	for raw, want := range map[string]string{
		"  Auth Flow! ": "auth-flow", "a__b--c": "a-b-c", "Ünal's": "nal-s", "…": "", "": "",
		strings.Repeat("a", MaxSlugLength-1) + " bc": strings.Repeat("a", MaxSlugLength-1),
	} {
		got := Slugify(raw)
		if got != want || (got != "" && !IsValidSlug(got)) {
			t.Errorf("%q: got %q, want %q", raw, got, want)
		}
	}
}

func TestNormalizeSessionName(t *testing.T) {
	if got, err := NormalizeSessionName(" Kizi "); err != nil || got != "kizi" {
		t.Fatalf("got %q, %v", got, err)
	}
	if _, err := NormalizeSessionName("my session"); err == nil {
		t.Fatal("a name with a space must fail")
	}
	if _, err := NormalizeSessionName("reset"); err == nil {
		t.Fatal("a reserved command name must fail")
	}
}

func TestGenerateSessionName(t *testing.T) {
	first := GenerateSessionName("seed", nil)
	if first != GenerateSessionName("seed", nil) {
		t.Fatal("the same seed must give the same name")
	}
	if next := GenerateSessionName("seed", map[string]bool{strings.ToUpper(first): true}); next == first {
		t.Fatalf("%q is taken in another case", first)
	}
	if again := GenerateSessionName("seed", map[string]bool{first: false}); again != first {
		t.Fatalf("a false entry is not taken: got %q", again)
	}

	// With every pair of syllables taken, only numbered names are left.
	taken := map[string]bool{}
	for _, start := range nameStarts {
		for _, end := range nameEnds {
			taken[start+end] = true
		}
	}
	for range 3 {
		name := GenerateSessionName("seed", taken)
		if taken[name] || !IsValidSlug(name) || !strings.Contains(name, "-") {
			t.Fatalf("%q must be a free numbered slug", name)
		}
		taken[name] = true
	}

	for i := range 3000 {
		if name := GenerateSessionName(fmt.Sprint(i), nil); slices.Contains(unwantedNames, name) {
			t.Fatalf("unwanted name %q", name)
		}
	}
}
