// Studio appearance, theme numbers, and layout convention settings across user, project (git-tracked), and local override layers

import type { ConfigLayer } from "./permissions.ts"

export type AppearanceMode = "system" | "light" | "dark"

export type ThemePresetId = "neutral" | "absolutely" | "ocean" | "dynamic"

export type RailSide = "left" | "right"

export type MotionPref = "full" | "reduced"

export type GuardrailsMode = "audit" | "exec_net" | "strict"

export interface StudioSettings {
  readonly schemaVersion: 1
  readonly mode: AppearanceMode
  readonly theme: ThemePresetId
  readonly hue: number
  readonly tint: number
  readonly vivid: number
  readonly side: RailSide
  readonly motion: MotionPref
  readonly scale: number
  readonly guardrails: GuardrailsMode
  readonly workspaceIcon?: string
  readonly workspaceColor?: string
  readonly workspaceIconColor?: string
}

export type StudioSettingKey = keyof Omit<StudioSettings, "schemaVersion">

export type StudioSettingsPatch = Partial<Omit<StudioSettings, "schemaVersion">>

export type SettingsLayerOrigin = "default" | ConfigLayer

export interface LayeredSettingsSnapshot {
  readonly effective: StudioSettings
  readonly origins: Readonly<Record<StudioSettingKey, SettingsLayerOrigin>>
  readonly layers: {
    readonly user: StudioSettingsPatch
    readonly project?: StudioSettingsPatch
    readonly local?: StudioSettingsPatch
  }
  readonly files: {
    readonly user: string
    readonly project?: string
    readonly local?: string
  }
}

export type SkillSettingsValues = Readonly<Record<string, unknown>>

export interface SkillSettingsLayers {
  readonly user: SkillSettingsValues
  readonly project?: SkillSettingsValues
  readonly local?: SkillSettingsValues
}

export interface LayeredSkillSettingsSnapshot {
  readonly skill: string
  readonly effective: SkillSettingsValues
  readonly origins: Readonly<Record<string, SettingsLayerOrigin>>
  readonly layers: SkillSettingsLayers
  readonly files: {
    readonly user: string
    readonly project?: string
    readonly local?: string
  }
}

export interface ApiSkillSettingsPatchRequest {
  readonly layer?: ConfigLayer
  readonly project?: string
  readonly projectDir?: string
  readonly values?: SkillSettingsValues
  readonly reset?: boolean
  readonly keys?: readonly string[]
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
  schemaVersion: 1,
  mode: "system",
  theme: "neutral",
  hue: 0,
  tint: 0,
  vivid: 0,
  side: "left",
  motion: "full",
  scale: 1,
  guardrails: "audit",
}
