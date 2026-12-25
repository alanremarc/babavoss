// Settings wire contracts: appearance mode and strip visibility

export const APPEARANCE_MODES = ["system", "light", "dark"] as const

export type AppearanceMode = (typeof APPEARANCE_MODES)[number]

export function isAppearanceMode(value: unknown): value is AppearanceMode {
  return (APPEARANCE_MODES as readonly unknown[]).includes(value)
}

export interface Settings {
  readonly appearance: AppearanceMode
  readonly showStrip: boolean
}

export interface SettingsPatch {
  readonly appearance?: AppearanceMode
  readonly showStrip?: boolean
}

export const DEFAULT_SETTINGS: Settings = { appearance: "system", showStrip: true }
