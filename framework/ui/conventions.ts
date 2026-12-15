// Pure page conventions, appearance, and settings primitives shared by surface pages and the Host.
// Derives resolved color mode, motion preference, text scale, and the side the rail and sidebars dock on from settings and browser media queries.
import { bounded, isPreset, presetOf, PRESETS, type Mode, type PresetId, type Theme } from "../kit/theme.ts"

export type { Mode, PresetId, Theme }

/** A theme choice: a named preset id, or a custom dynamic `{ hue, tint, vivid }` triple. */
export type Choice = PresetId | Theme
export type Appearance = { mode: Mode | "system"; theme: Choice }

/** Resolved appearance synced between Host and embedded surface iframes. */
export type BridgeAppearance = {
  mode: Mode
  theme: PresetId | "dynamic"
  numbers: Theme
}

export const PREFERENCES = {
  motion: { label: "Motion", does: "whether pages animate; system follows the OS preference", choices: ["system", "full", "reduced"], default: "system" },
  scale: { label: "Text size", does: "text size on every page", choices: [0.9, 1, 1.1, 1.25, 1.5], default: 1 },
  side: { label: "Side", does: "where the rail and each surface's sidebar dock", choices: ["left", "right"], default: "right" },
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

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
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

export const resolveMode = (appearance: Appearance, systemDark: boolean): Mode =>
  appearance.mode === "system" ? (systemDark ? "dark" : "light") : appearance.mode

export type Conventions = {
  /** Whether a page animates: reduced shows each state at once. */
  motion: "full" | "reduced"
  /** The size of text, as a multiplier of the base rem scale. */
  scale: number
  /** The side the shell's rail and a surface's own sidebar dock on. */
  side: "left" | "right"
  /** The resolved color mode. */
  mode: Mode
}

/** Browser-reported media preferences. */
export type Machine = { dark: boolean; reduced: boolean }

export function conventionsOf(settings: Settings, machine: Machine): Conventions {
  const { motion, scale, side } = settings.preferences

  return {
    motion: motion === "system" ? (machine.reduced ? "reduced" : "full") : motion,
    scale,
    side,
    mode: resolveMode(settings.appearance, machine.dark),
  }
}

/** The conventions as attributes and CSS variables on the page's root. */
export function attributesOf(conventions: Conventions): { data: Record<string, string>; vars: Record<string, string> } {
  const entries = Object.entries(conventions)

  return {
    data: Object.fromEntries(entries.map(([name, value]) => [name, String(value)])),
    vars: Object.fromEntries(entries.filter(([, value]) => typeof value === "number").map(([name, value]) => [`--${name}`, String(value)])),
  }
}
