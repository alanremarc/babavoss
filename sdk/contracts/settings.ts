// Settings of Baba Studio and of skills in three layers: the person's, the home's (tracked by git), and local

import type { CallControls } from "./calls.ts"

/** Whose settings: the person's, the home's, or this checkout's alone. */
export type ConfigLayer = "person" | "home" | "local"

export type AppearanceMode = "system" | "light" | "dark"

export type ThemePresetId = "neutral" | "absolutely" | "ocean" | "dynamic"

export type RailSide = "left" | "right"

export type MotionPref = "full" | "reduced"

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
  /** Studio shows its bar. */
  readonly bar: boolean
  readonly calls?: CallControls
}

export type StudioSettingKey = keyof Omit<StudioSettings, "schemaVersion">

export type StudioSettingsPatch = Partial<Omit<StudioSettings, "schemaVersion">>

export type SettingsLayerOrigin = "default" | ConfigLayer

export interface LayeredSettingsSnapshot {
  readonly effective: StudioSettings
  readonly origins: Readonly<Record<StudioSettingKey, SettingsLayerOrigin>>
  readonly layers: {
    readonly person: StudioSettingsPatch
    readonly home?: StudioSettingsPatch
    readonly local?: StudioSettingsPatch
  }
  readonly files: {
    readonly person: string
    readonly home?: string
    readonly local?: string
  }
}

export type SkillSettingsValues = Readonly<Record<string, unknown>>

export interface SkillSettingsLayers {
  readonly person: SkillSettingsValues
  readonly home?: SkillSettingsValues
  readonly local?: SkillSettingsValues
}

export interface LayeredSkillSettingsSnapshot {
  readonly skill: string
  readonly effective: SkillSettingsValues
  readonly origins: Readonly<Record<string, SettingsLayerOrigin>>
  readonly layers: SkillSettingsLayers
  readonly files: {
    readonly person: string
    readonly home?: string
    readonly local?: string
  }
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
  bar: true,
}
