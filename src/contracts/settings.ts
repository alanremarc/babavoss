// Shell appearance, theme numbers, and layout convention settings across user, project (git-tracked), and local override layers

import type { ConfigLayer } from "./permissions.ts"

export type AppearanceMode = "system" | "light" | "dark"

export type ThemePresetId = "neutral" | "absolutely" | "ocean" | "dynamic"

export type RailSide = "left" | "right"

export type MotionPref = "full" | "reduced"

export interface ShellSettings {
  readonly schemaVersion: 1
  readonly mode: AppearanceMode
  readonly theme: ThemePresetId
  readonly hue: number
  readonly tint: number
  readonly vivid: number
  readonly side: RailSide
  readonly motion: MotionPref
  readonly scale: number
}

export type ShellSettingKey = keyof Omit<ShellSettings, "schemaVersion">

export type ShellSettingsPatch = Partial<Omit<ShellSettings, "schemaVersion">>

export type SettingsLayerOrigin = "default" | ConfigLayer

export interface LayeredSettingsSnapshot {
  readonly effective: ShellSettings
  readonly origins: Readonly<Record<ShellSettingKey, SettingsLayerOrigin>>
  readonly layers: {
    readonly user: ShellSettingsPatch
    readonly project?: ShellSettingsPatch
    readonly local?: ShellSettingsPatch
  }
  readonly files: {
    readonly user: string
    readonly project?: string
    readonly local?: string
  }
}

export const DEFAULT_SHELL_SETTINGS: ShellSettings = {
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
