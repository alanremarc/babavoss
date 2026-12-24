// Tests for how workdir paths are shown.
package domain

import "testing"

func TestShortenHomePath(t *testing.T) {
	for _, c := range [][3]string{
		{"/home/me/work", "/home/me", "~/work"}, {"/home/me", "/home/me/", "~"}, {"/home/mean", "/home/me", "/home/mean"},
		{"/srv", "/home/me", "/srv"}, {"/srv", "", "/srv"}, {"/srv", "/", "/srv"},
	} {
		if got := ShortenHomePath(c[0], c[1]); got != c[2] {
			t.Errorf("%q in %q: got %q, want %q", c[0], c[1], got, c[2])
		}
	}
}
