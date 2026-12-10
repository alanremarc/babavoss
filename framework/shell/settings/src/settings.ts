// The person's settings of the shell, as values: appearance (mode and theme preset or dynamic `{ hue, tint, vivid }`)
// and page conventions (motion, text scale, sidebar side), tolerant of missing or legacy keys when reading `~/.baba/settings.json`.
import { bounded, isPreset, presetOf, PRESETS, type Mode, type PresetId, type Theme } from "../../../kit/theme.ts"

export type { Mode, PresetId, Theme }

/** A theme choice: a named preset id, or a custom dynamic `{ hue, tint, vivid }` triple. */
export type Choice = PresetId | Theme
export type Appearance = { mode: Mode | "system"; theme: Choice }

export const PREFERENCES = {
  motion: { label: "Motion", does: "whether pages animate; system follows the OS preference", choices: ["system", "full", "reduced"], default: "system" },
  scale: { label: "Text size", does: "text size on every page", choices: [0.9, 1, 1.1, 1.25, 1.5], default: 1 },
  side: { label: "Sidebar", does: "which side a surface's sidebar docks on", choices: ["left", "right"], default: "right" },
} as const satisfies Record<string, { label: string; does: string; choices: readonly (string | number)[]; default: string | number }>

export type Preference = keyof typeof PREFERENCES
export type Preferences = { -readonly [K in Preference]: (typeof PREFERENCES)[K]["choices"][number] }
export const PREFERENCE_NAMES = Object.keys(PREFERENCES) as Preference[]

export type Settings = {
  appearance: Appearance
  preferences: Preferences
}

export const MODES = ["light", "dark", "system"] as const
export const THEMES = [...PRESETS.map((p) => p.id), "dynamic"] as const

export const DEFAULTS: Settings = {
  appearance: { mode: "system", theme: "neutral" },
  preferences: Object.fromEntries(PREFERENCE_NAMES.map((name) => [name, PREFERENCES[name].default])) as Preferences,
}

export const isMode = (value: unknown): value is Appearance["mode"] => value === "light" || value === "dark" || value === "system"

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {})
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

/** Whether a value is one of a preference's choices. */
export const isChoice = <K extends Preference>(name: K, value: unknown): value is Preferences[K] =>
  (PREFERENCES[name].choices as readonly unknown[]).includes(value)

/** The preferences a kept value says, each unknown or invalid value falling back to default. */
export function preferencesOf(value: unknown): Preferences {
  const kept = record(value)

  return Object.fromEntries(PREFERENCE_NAMES.map((name) => [name, isChoice(name, kept[name]) ? kept[name] : DEFAULTS.preferences[name]])) as Preferences
}

/** Parses a preset id or bounded `{ hue, tint, vivid }` dynamic theme; returns undefined if invalid. */
export function choiceOf(value: unknown): Choice | undefined {
  if (value === "claude" || value === "clay") return "absolutely"
  if (isPreset(value)) return value

  const { hue, tint, vivid } = record(value)

  return finite(hue) && finite(tint) && finite(vivid) ? bounded({ hue, tint, vivid }) : undefined
}

/** The display/attribute name of a theme choice: preset id, or `"dynamic"` for custom numbers. */
export const nameOf = (choice: Choice): PresetId | "dynamic" => (typeof choice === "string" ? choice : "dynamic")

/** The three OKLCH theme numbers for a preset or dynamic choice. */
export const numbersOf = (choice: Choice): Theme => (typeof choice === "string" ? presetOf(choice) : bounded(choice))

/** Reads appearance tolerantly from `{ mode, theme }` or older `{ mode, themes: { light } }` files. */
export function appearanceOf(value: unknown): Appearance {
  const kept = record(value)
  const legacy = record(kept.themes)
  const rawTheme = kept.theme ?? legacy.light ?? legacy.dark

  return {
    mode: isMode(kept.mode) ? kept.mode : "system",
    theme: choiceOf(rawTheme) ?? "neutral",
  }
}

/** Reads settings tolerantly from disk or JSON payloads. */
export function settingsOf(value: unknown): Settings {
  const kept = record(value)

  return {
    appearance: appearanceOf(kept.appearance),
    preferences: preferencesOf(kept.preferences),
  }
}

export const resolveMode = (appearance: Appearance, systemDark: boolean): Mode => (appearance.mode === "system" ? (systemDark ? "dark" : "light") : appearance.mode)
