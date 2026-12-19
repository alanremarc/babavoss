// Studio appearance, theme numbers, and layout settings across user, project, and local layers.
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

// GuardrailsMode controls whether declared capabilities run audit-first or require explicit human grants.
type GuardrailsMode string

const (
	GuardrailsAudit   GuardrailsMode = "audit"
	GuardrailsExecNet GuardrailsMode = "exec_net"
	GuardrailsStrict  GuardrailsMode = "strict"
)

// StudioSettingKey names one overridable key in StudioSettings.
type StudioSettingKey string

const (
	SettingKeyMode       StudioSettingKey = "mode"
	SettingKeyTheme      StudioSettingKey = "theme"
	SettingKeyHue        StudioSettingKey = "hue"
	SettingKeyTint       StudioSettingKey = "tint"
	SettingKeyVivid      StudioSettingKey = "vivid"
	SettingKeySide       StudioSettingKey = "side"
	SettingKeyMotion     StudioSettingKey = "motion"
	SettingKeyScale          StudioSettingKey = "scale"
	SettingKeyGuardrails     StudioSettingKey = "guardrails"
	SettingKeyWorkspaceIcon      StudioSettingKey = "workspaceIcon"
	SettingKeyWorkspaceColor     StudioSettingKey = "workspaceColor"
	SettingKeyWorkspaceIconColor StudioSettingKey = "workspaceIconColor"
)

// SettingsLayerOrigin identifies where an effective setting value originated.
type SettingsLayerOrigin string

const (
	OriginDefault SettingsLayerOrigin = "default"
	OriginUser    SettingsLayerOrigin = "user"
	OriginProject SettingsLayerOrigin = "project"
	OriginLocal   SettingsLayerOrigin = "local"
)

// StudioSettings is the resolved Studio appearance, layout, and guardrails configuration.
type StudioSettings struct {
	SchemaVersion int            `json:"schemaVersion"`
	Mode          AppearanceMode `json:"mode"`
	Theme         ThemePresetId  `json:"theme"`
	Hue           float64        `json:"hue"`
	Tint          float64        `json:"tint"`
	Vivid         float64        `json:"vivid"`
	Side          RailSide       `json:"side"`
	Motion        MotionPref     `json:"motion"`
	Scale          float64        `json:"scale"`
	Guardrails     GuardrailsMode `json:"guardrails"`
	WorkspaceIcon      string         `json:"workspaceIcon,omitempty"`
	WorkspaceColor     string         `json:"workspaceColor,omitempty"`
	WorkspaceIconColor string         `json:"workspaceIconColor,omitempty"`
}

// StudioSettingsPatch is a sparse override layer applied onto DefaultStudioSettings.
type StudioSettingsPatch struct {
	Mode               *AppearanceMode `json:"mode,omitempty"`
	Theme              *ThemePresetId  `json:"theme,omitempty"`
	Hue                *float64        `json:"hue,omitempty"`
	Tint               *float64        `json:"tint,omitempty"`
	Vivid              *float64        `json:"vivid,omitempty"`
	Side               *RailSide       `json:"side,omitempty"`
	Motion             *MotionPref     `json:"motion,omitempty"`
	Scale              *float64        `json:"scale,omitempty"`
	Guardrails         *GuardrailsMode `json:"guardrails,omitempty"`
	WorkspaceIcon      *string         `json:"workspaceIcon,omitempty"`
	WorkspaceColor     *string         `json:"workspaceColor,omitempty"`
	WorkspaceIconColor *string         `json:"workspaceIconColor,omitempty"`
}

// SettingsLayers holds the sanitized per-layer patches for settings.
type SettingsLayers struct {
	User    StudioSettingsPatch  `json:"user"`
	Project *StudioSettingsPatch `json:"project,omitempty"`
	Local   *StudioSettingsPatch `json:"local,omitempty"`
}

// LayerFiles holds the backing file paths for user, project, and local config layers.
type LayerFiles struct {
	User    string `json:"user"`
	Project string `json:"project,omitempty"`
	Local   string `json:"local,omitempty"`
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
	User    map[string]any `json:"user"`
	Project map[string]any `json:"project,omitempty"`
	Local   map[string]any `json:"local,omitempty"`
}

// LayeredSkillSettingsSnapshot combines effective per-skill settings, provenance, raw layers, and file paths.
type LayeredSkillSettingsSnapshot struct {
	Skill     string                         `json:"skill"`
	Effective map[string]any                 `json:"effective"`
	Origins   map[string]SettingsLayerOrigin `json:"origins"`
	Layers    SkillSettingsLayers            `json:"layers"`
	Files     LayerFiles                     `json:"files"`
}

// ApiSkillSettingsPatchRequest is sent to PATCH /__api/skills/<name>/settings.
type ApiSkillSettingsPatchRequest struct {
	Layer      ConfigLayer    `json:"layer,omitempty"`
	Project    string         `json:"project,omitempty"`
	ProjectDir string         `json:"projectDir,omitempty"`
	Values     map[string]any `json:"values,omitempty"`
	Reset      bool           `json:"reset,omitempty"`
	Keys       []string       `json:"keys,omitempty"`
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
	Guardrails:    GuardrailsAudit,
}
