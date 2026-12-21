// Studio appearance, theme numbers, and layout convention settings across user, project (git-tracked), and local override layers

import type { CallControls } from "./calls.ts"
import type { ConfigLayer } from "./scope.ts"

export type AppearanceMode = "system" | "light" | "dark"

export type ThemePresetId = "neutral" | "absolutely" | "ocean" | "dynamic"

export type RailSide = "left" | "right"

export type MotionPref = "full" | "reduced"

/** One program of one workspace the person keeps as a one-click tile on the launcher. */
export interface LaunchPin {
  readonly skill: string
  readonly projectDir: string
}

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
  readonly calls?: CallControls
  /** Read from the user layer only: the launcher spans workspaces. */
  readonly pins?: readonly LaunchPin[]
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
}
