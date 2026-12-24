// Settings of Baba Studio and of skills: what counts, and what the person set

import type { CallControls } from "./calls.ts"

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

/** The settings that count, those of them the person set, and the file that keeps these. */
export interface SettingsSnapshot {
  readonly effective: StudioSettings
  readonly set: StudioSettingsPatch
  readonly file: string
}

export type SkillSettingsValues = Readonly<Record<string, unknown>>

/** What the person set for one skill, and the file that keeps it. The skill knows its defaults. */
export interface SkillSettingsSnapshot {
  readonly skill: string
  readonly set: SkillSettingsValues
  readonly file: string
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
