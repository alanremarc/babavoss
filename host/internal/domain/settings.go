// What a person can set for the HUD, and how a change is laid over it.
package domain

// AppearanceMode decides whether the HUD is light or dark.
type AppearanceMode string

const (
	AppearanceSystem AppearanceMode = "system"
	AppearanceLight  AppearanceMode = "light"
	AppearanceDark   AppearanceMode = "dark"
)

// IsValid reports whether the mode is a known one.
func (m AppearanceMode) IsValid() bool {
	return m == AppearanceSystem || m == AppearanceLight || m == AppearanceDark
}

// Settings are the settings that count.
type Settings struct {
	Appearance AppearanceMode `json:"appearance"`
	ShowBar    bool           `json:"showBar"`
}

// SettingsPatch changes the fields it sets and leaves the others.
type SettingsPatch struct {
	Appearance *AppearanceMode `json:"appearance,omitempty"`
	ShowBar    *bool           `json:"showBar,omitempty"`
}

// DefaultSettings are the settings of a person who set nothing.
func DefaultSettings() Settings {
	return Settings{Appearance: AppearanceSystem, ShowBar: true}
}

// Apply lays a patch over the settings. An unknown appearance is an error and changes nothing.
func (s Settings) Apply(patch SettingsPatch) (Settings, error) {
	if patch.Appearance != nil {
		if !patch.Appearance.IsValid() {
			return s, NewError(E_INVALID, "appearance must be system, light, or dark, not %q", *patch.Appearance)
		}
		s.Appearance = *patch.Appearance
	}
	if patch.ShowBar != nil {
		s.ShowBar = *patch.ShowBar
	}
	return s, nil
}
