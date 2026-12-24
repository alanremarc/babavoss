// Settings wire contracts: appearance mode and bar visibility

export const APPEARANCE_MODES = ["system", "light", "dark"] as const

export type AppearanceMode = (typeof APPEARANCE_MODES)[number]

export function isAppearanceMode(value: unknown): value is AppearanceMode {
  return (APPEARANCE_MODES as readonly unknown[]).includes(value)
}

export interface Settings {
  readonly appearance: AppearanceMode
  readonly showBar: boolean
}

export interface SettingsPatch {
  readonly appearance?: AppearanceMode
  readonly showBar?: boolean
}

export const DEFAULT_SETTINGS: Settings = { appearance: "system", showBar: true }
