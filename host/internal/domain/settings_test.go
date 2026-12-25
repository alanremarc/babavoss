// Tests for settings.
package domain

import "testing"

func TestSettingsApply(t *testing.T) {
	dark, bad, off := AppearanceDark, AppearanceMode("sepia"), false
	held := DefaultSettings()
	if held != (Settings{Appearance: AppearanceSystem, ShowStrip: true}) {
		t.Fatalf("got %+v", held)
	}
	if got, err := held.Apply(SettingsPatch{}); err != nil || got != held {
		t.Fatalf("an empty patch changes nothing: %+v, %v", got, err)
	}
	if got, err := held.Apply(SettingsPatch{Appearance: &dark, ShowStrip: &off}); err != nil || got != (Settings{Appearance: AppearanceDark}) {
		t.Fatalf("got %+v, %v", got, err)
	}
	if got, err := held.Apply(SettingsPatch{Appearance: &bad, ShowStrip: &off}); err == nil || got != held {
		t.Fatalf("a bad patch must change nothing: %+v, %v", got, err)
	}
}
