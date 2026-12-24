// Appearance: resolves the chosen mode against the color scheme of the system

import type { AppearanceMode } from "../contracts/index.ts"

export type ColorScheme = "light" | "dark"

export function resolveAppearance(mode: AppearanceMode, prefersDark: boolean): ColorScheme {
  if (mode === "system") return prefersDark ? "dark" : "light"

  return mode
}
