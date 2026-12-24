// The settings of Studio and of skills: what counts, and what the person set.
package contracts

// AppearanceMode selects light, dark, or system appearance.
type AppearanceMode string

const (
	AppearanceSystem AppearanceMode = "system"
	AppearanceLight  AppearanceMode = "light"
	AppearanceDark   AppearanceMode = "dark"
)

// ThemePresetId identifies a built-in Studio theme preset.
type ThemePresetId string

const (
	ThemeNeutral    ThemePresetId = "neutral"
	ThemeAbsolutely ThemePresetId = "absolutely"
	ThemeOcean      ThemePresetId = "ocean"
	ThemeDynamic    ThemePresetId = "dynamic"
)

// RailSide selects which side of the Studio window holds the navigation rail.
type RailSide string

const (
	RailLeft  RailSide = "left"
	RailRight RailSide = "right"
)

// MotionPref selects full or reduced UI motion.
type MotionPref string

const (
	MotionFull    MotionPref = "full"
	MotionReduced MotionPref = "reduced"
)

// StudioSettingKey names one overridable key in StudioSettings.
type StudioSettingKey string

const (
	SettingKeyMode   StudioSettingKey = "mode"
	SettingKeyTheme  StudioSettingKey = "theme"
	SettingKeyHue    StudioSettingKey = "hue"
	SettingKeyTint   StudioSettingKey = "tint"
	SettingKeyVivid  StudioSettingKey = "vivid"
	SettingKeySide   StudioSettingKey = "side"
	SettingKeyMotion StudioSettingKey = "motion"
	SettingKeyScale  StudioSettingKey = "scale"
	SettingKeyBar    StudioSettingKey = "bar"
	SettingKeyCalls  StudioSettingKey = "calls"
)

// StudioSettings is the resolved Studio appearance, layout, and host call control configuration.
type StudioSettings struct {
	SchemaVersion int            `json:"schemaVersion"`
	Mode          AppearanceMode `json:"mode"`
	Theme         ThemePresetId  `json:"theme"`
	Hue           float64        `json:"hue"`
	Tint          float64        `json:"tint"`
	Vivid         float64        `json:"vivid"`
	Side          RailSide       `json:"side"`
	Motion        MotionPref     `json:"motion"`
	Scale         float64        `json:"scale"`
	Bar           bool           `json:"bar"` // Studio shows its bar
	Calls         CallControls   `json:"calls"`
}

// StudioSettingsPatch holds the settings the person set. DefaultStudioSettings count for the others.
type StudioSettingsPatch struct {
	Mode   *AppearanceMode `json:"mode,omitempty"`
	Theme  *ThemePresetId  `json:"theme,omitempty"`
	Hue    *float64        `json:"hue,omitempty"`
	Tint   *float64        `json:"tint,omitempty"`
	Vivid  *float64        `json:"vivid,omitempty"`
	Side   *RailSide       `json:"side,omitempty"`
	Motion *MotionPref     `json:"motion,omitempty"`
	Scale  *float64        `json:"scale,omitempty"`
	Bar    *bool           `json:"bar,omitempty"`
	Calls  *CallControls   `json:"calls,omitempty"`
}

// SettingsSnapshot is the settings that count, those of them the person set, and the file that keeps these.
type SettingsSnapshot struct {
	Effective StudioSettings      `json:"effective"`
	Set       StudioSettingsPatch `json:"set"`
	File      string              `json:"file"`
}

// SkillSettingsSnapshot is what the person set for one skill, and the file that keeps it. The skill knows its defaults.
type SkillSettingsSnapshot struct {
	Skill string         `json:"skill"`
	Set   map[string]any `json:"set"`
	File  string         `json:"file"`
}

// DefaultStudioSettings are the built-in Studio appearance defaults.
var DefaultStudioSettings = StudioSettings{
	SchemaVersion: 1,
	Mode:          AppearanceSystem,
	Theme:         ThemeNeutral,
	Hue:           0,
	Tint:          0,
	Vivid:         0,
	Side:          RailLeft,
	Motion:        MotionFull,
	Scale:         1,
	Bar:           true,
}
