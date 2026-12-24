// Tests for settings and workdir paths.
package domain

import "testing"

func TestSettingsApply(t *testing.T) {
	dark, bad, off := AppearanceDark, AppearanceMode("sepia"), false
	held := DefaultSettings()
	if held != (Settings{Appearance: AppearanceSystem, ShowBar: true}) {
		t.Fatalf("got %+v", held)
	}
	if got, err := held.Apply(SettingsPatch{}); err != nil || got != held {
		t.Fatalf("an empty patch changes nothing: %+v, %v", got, err)
	}
	if got, err := held.Apply(SettingsPatch{Appearance: &dark, ShowBar: &off}); err != nil || got != (Settings{Appearance: AppearanceDark}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	if got, err := held.Apply(SettingsPatch{Appearance: &bad, ShowBar: &off}); err == nil || got != held {
		t.Fatalf("a bad patch must change nothing: %+v, %v", got, err)
	}
}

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
