// Tests for how a baba's address is written and cut.
package core

import "testing"

func TestAddressWord(t *testing.T) {
	for name, want := range map[string]string{
		"Foru":            "foru",
		"  Foru 2 ":       "foru-2",
		"Shopping — list": "shopping-list",
		"Żaba":            "żaba",
		"🙂":               "",
		"a/b":             "a-b",
	} {
		if got := AddressWord(name); got != want {
			t.Errorf("AddressWord(%q) = %q, want %q", name, got, want)
		}
	}
}

func TestSplitAddress(t *testing.T) {
	cases := map[string]Address{
		"foru":              {Baba: "foru"},
		"cl/foru":           {Home: "cl", Baba: "foru"},
		"rocinante/cl/foru": {Voss: "rocinante", Home: "cl", Baba: "foru"},
	}
	for target, want := range cases {
		if got, ok := SplitAddress(target); !ok || got != want {
			t.Errorf("SplitAddress(%q) = %+v, %v, want %+v", target, got, ok, want)
		}
	}
	for _, target := range []string{"", "a//b", "/a", "a/", "a/b/c/d"} {
		if _, ok := SplitAddress(target); ok {
			t.Errorf("SplitAddress(%q) should fail", target)
		}
	}
}
