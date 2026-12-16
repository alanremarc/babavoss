// The person's settings at /settings: what their settings file says, every one the agent reads and may set as the person
// does. The file is the truth: the baba mirrors it (a change by another session, or by hand, shows) and writes through it,
// keeping what it holds that the settings do not know. A drag previews quietly and is told once, as it ends.
import {
  action,
  choiceOf,
  MODES,
  nameOf,
  numbersOf,
  PREFERENCES,
  PRESETS,
  VERSION,
  type Pages,
  type Settings,
  type Theme,
  type Update,
} from "babavoss/core"
import type { Command, Model } from "./baba.ts"

export type SettingsCommand = { kind: "watch-settings" } | { kind: "write-settings"; settings: Settings; durable: boolean }
export type SettingsEvent = { kind: "settings-read"; settings: Settings }

/** Where the dynamic theme starts from the Neutral theme, which has no colour of its own to keep. */
export const DEFAULT_DYNAMIC: Theme = { hue: 268, tint: 38, vivid: 74 }

/** The numbers the dynamic theme takes when it is chosen: the current theme's, or where that is Neutral, DEFAULT_DYNAMIC. */
const startOf = (settings: Settings): Theme => {
  const current = settings.appearance.theme

  return typeof current === "string" ? (current === "neutral" ? DEFAULT_DYNAMIC : numbersOf(current)) : current
}

type Given = {
  mode?: string
  theme?: string
  hue?: number
  tint?: number
  vivid?: number
  motion?: string
  scale?: number
  side?: string
}

/** The settings with what was given set; a refusal where nothing was, or where a preset is named beside theme numbers. */
export function settingsWith(settings: Settings, given: Given): Settings | { refused: string } {
  const numbers = given.hue !== undefined || given.tint !== undefined || given.vivid !== undefined
  const current = settings.appearance.theme
  const start = startOf(settings)

  if (Object.values(given).every((value) => value === undefined)) {
    return { refused: "nothing to set: give mode, theme, hue, tint, vivid, motion, scale or side" }
  }
  if (numbers && given.theme !== undefined && given.theme !== "dynamic") return { refused: "hue, tint and vivid set the dynamic theme, not a preset" }

  const theme = numbers
    ? choiceOf({ hue: given.hue ?? start.hue, tint: given.tint ?? start.tint, vivid: given.vivid ?? start.vivid })!
    : given.theme === "dynamic"
      ? start
      : (choiceOf(given.theme) ?? current)

  return {
    appearance: { mode: (given.mode as Settings["appearance"]["mode"] | undefined) ?? settings.appearance.mode, theme },
    preferences: {
      motion: (given.motion as Settings["preferences"]["motion"] | undefined) ?? settings.preferences.motion,
      scale: (given.scale as Settings["preferences"]["scale"] | undefined) ?? settings.preferences.scale,
      side: (given.side as Settings["preferences"]["side"] | undefined) ?? settings.preferences.side,
    },
  }
}

const inputs = {
  mode: { type: "string", choices: [...MODES], optional: true },
  theme: { type: "string", choices: [...PRESETS.map((preset) => preset.id), "dynamic"], optional: true },
  hue: { type: "number", range: [0, 359], optional: true },
  tint: { type: "number", range: [0, 100], optional: true },
  vivid: { type: "number", range: [0, 100], optional: true },
  motion: { type: "string", choices: [...PREFERENCES.motion.choices], optional: true },
  scale: { type: "number", choices: [...PREFERENCES.scale.choices], optional: true },
  side: { type: "string", choices: [...PREFERENCES.side.choices], optional: true },
} as const

/** Sets what is given, mirrored at once and written through the file: whole, or, for a passing preview, without waiting for the disk. */
const written = (m: Model, given: Given, durable: boolean): Update<Model, Command> => {
  const settings = settingsWith(m.settings, given)

  if ("refused" in settings) return settings

  return { model: { ...m, settings }, commands: [{ kind: "write-settings", settings, durable }] }
}

export const set = action({
  name: "set",
  description:
    "Set the person's settings, shared by every session and project: mode, theme (a preset, or dynamic), hue, tint and vivid (the dynamic theme's numbers), motion, scale (text size) and side (where the rail and sidebars dock). Give only what changes.",
  subject: {},
  inputs,
  update: (m: Model, given): Update<Model, Command> => written(m, given, true),
})

export const preview = action({
  name: "preview",
  description: "Set as set does, told to nobody: what a drag shows while it lasts. The drag ends with set.",
  subject: {},
  inputs,
  quiet: true,
  update: (m: Model, given): Update<Model, Command> => written(m, given, false),
})

/** The settings as the page draws them and the agent reads them. */
export const settingsView = (m: Model) => ({
  title: "Settings",
  note: "shared by every session and project",
  version: VERSION,
  mode: m.settings.appearance.mode,
  theme: nameOf(m.settings.appearance.theme),
  numbers: numbersOf(m.settings.appearance.theme),
  dynamic: startOf(m.settings),
  motion: m.settings.preferences.motion,
  scale: m.settings.preferences.scale,
  side: m.settings.preferences.side,
  set: set.bind({}),
  preview: preview.bind({}),
})

/** The view as the page reads it. */
export type Views = Pages<{ "/settings": typeof settingsView }>

/**
 * The file said other settings than the model holds: by another session or a hand. The file saying back what this baba
 * wrote is quiet, so a drag's previews stay untold and a set is told once, as its caller's.
 */
export const heardSettings = (m: Model, event: SettingsEvent): Update<Model, Command> =>
  JSON.stringify(event.settings) === JSON.stringify(m.settings) ? { model: m, quiet: true } : { model: { ...m, settings: event.settings } }
