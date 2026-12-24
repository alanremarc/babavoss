// Tests for session addresses.
package domain

import (
	"strings"
	"testing"
)

func TestParseAddress(t *testing.T) {
	for target, want := range map[string]Address{
		"kizi":                             {Ref: "kizi"},
		" Kizi ":                           {Ref: "kizi"},
		"0f8b1c2d-aa":                      {Ref: "0f8b1c2d-aa"},
		"http://127.0.0.1:7777/kizi":       {BaseURL: "http://127.0.0.1:7777", Ref: "kizi"},
		"https://Voss.Example.com/Kizi-2/": {BaseURL: "https://voss.example.com", Ref: "kizi-2"},
		"http://[::1]:7777/kizi":           {BaseURL: "http://[::1]:7777", Ref: "kizi"},
	} {
		got, err := ParseAddress(target)
		if err != nil || got != want {
			t.Errorf("%q: got %+v, %v", target, got, err)
		}
		if got.IsRemote() != strings.Contains(target, "://") {
			t.Errorf("%q: wrong IsRemote", target)
		}
		if back, err := ParseAddress(got.String()); err != nil || back != got {
			t.Errorf("%q does not survive String: %+v, %v", target, back, err)
		}
	}
	for _, target := range []string{
		"", "a/b", "../x", "ftp://h/kizi", "http://h", "http://h/", "http:///kizi", "http://h/a/b", "http://h/-/audit",
		"http://h/kizi?route=x", "http://h/kizi#x", "http://%zz/kizi", "https://me:hunter2@h/kizi", "https://me:hunter2@%zz/kizi",
	} {
		_, err := ParseAddress(target)
		if err == nil {
			t.Errorf("%q must fail", target)
		} else if strings.Contains(err.Error(), "hunter2") {
			t.Errorf("the error repeats the password: %v", err)
		}
	}
}
