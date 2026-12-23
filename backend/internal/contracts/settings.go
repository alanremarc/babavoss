// The settings of Studio and of skills, and the three layers they lie in.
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

// SettingsLayerOrigin identifies where an effective setting value originated.
type SettingsLayerOrigin string

const (
	OriginDefault SettingsLayerOrigin = "default"
	OriginPerson  SettingsLayerOrigin = "person"
	OriginHome    SettingsLayerOrigin = "home"
	OriginLocal   SettingsLayerOrigin = "local"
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

// StudioSettingsPatch is a sparse override layer applied onto DefaultStudioSettings.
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

// SettingsLayers holds the sanitized per-layer patches for settings.
type SettingsLayers struct {
	Person StudioSettingsPatch  `json:"person"`
	Home   *StudioSettingsPatch `json:"home,omitempty"`
	Local  *StudioSettingsPatch `json:"local,omitempty"`
}

// LayerFiles holds the backing file paths for person, home, and local config layers.
type LayerFiles struct {
	Person string `json:"person"`
	Home   string `json:"home,omitempty"`
	Local  string `json:"local,omitempty"`
}

// LayeredSettingsSnapshot combines effective settings, per-key origins, raw layers, and file paths.
type LayeredSettingsSnapshot struct {
	Effective StudioSettings                           `json:"effective"`
	Origins   map[StudioSettingKey]SettingsLayerOrigin `json:"origins"`
	Layers    SettingsLayers                           `json:"layers"`
	Files     LayerFiles                               `json:"files"`
}

// SkillSettingsLayers holds raw per-layer key/value maps for a single skill.
type SkillSettingsLayers struct {
	Person map[string]any `json:"person"`
	Home   map[string]any `json:"home,omitempty"`
	Local  map[string]any `json:"local,omitempty"`
}

// LayeredSkillSettingsSnapshot combines effective per-skill settings, provenance, raw layers, and file paths.
type LayeredSkillSettingsSnapshot struct {
	Skill     string                         `json:"skill"`
	Effective map[string]any                 `json:"effective"`
	Origins   map[string]SettingsLayerOrigin `json:"origins"`
	Layers    SkillSettingsLayers            `json:"layers"`
	Files     LayerFiles                     `json:"files"`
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

// ConfigLayer identifies one of the three scoped configuration layers.
type ConfigLayer string

const (
	LayerPerson ConfigLayer = "person"
	LayerHome   ConfigLayer = "home"
	LayerLocal  ConfigLayer = "local"
)
