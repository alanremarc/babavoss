// Settings as the page shows them: grouped by what the person thinks of as one, and whether they set it

import {
  DEFAULT_STUDIO_SETTINGS,
  type SettingsSnapshot,
  type StudioSettingKey,
  type StudioSettings,
} from "../../sdk/contracts/index.ts"
import { matchCuratedTheme } from "../../sdk/ui/theme.ts"

export type SettingGroupId = "mode" | "theme" | "scale" | "side" | "motion" | "bar"

const GROUP_KEYS: Readonly<Record<SettingGroupId, readonly StudioSettingKey[]>> = {
  mode: ["mode"],
  theme: ["theme", "hue", "tint", "vivid"],
  scale: ["scale"],
  side: ["side"],
  motion: ["motion"],
  bar: ["bar"],
}

function capitalize(s: string): string {
  return s ? s.slice(0, 1).toUpperCase() + s.slice(1) : s
}

/** Format a compact, human-readable value summary for a setting group given resolved settings. */
export function formatGroupValue(groupId: SettingGroupId, settings: StudioSettings): string {
  switch (groupId) {
    case "mode":
      return capitalize(settings.mode)
    case "theme": {
      const matched = matchCuratedTheme(settings.theme, settings.hue, settings.tint, settings.vivid)
      if (matched) {
        return matched.label
      }
      if (settings.theme === "dynamic") {
        return `Custom (${Math.round(settings.hue)}°)`
      }

      return capitalize(settings.theme)
    }
    case "scale":
      return `${Math.round(settings.scale * 100)}%`
    case "side":
      return capitalize(settings.side)
    case "motion":
      return capitalize(settings.motion)
    case "bar":
      return settings.bar ? "Shown" : "Hidden"
  }
}

export interface SettingGroupState {
  readonly keys: readonly StudioSettingKey[]
  /** The person set it, so it can go back to its default. */
  readonly isSet: boolean
  readonly defaultSummary: string
}

export function inspectSettingGroup(snapshot: SettingsSnapshot | null, groupId: SettingGroupId): SettingGroupState {
  const keys = GROUP_KEYS[groupId]

  return {
    keys,
    isSet: keys.some((key) => snapshot?.set[key] !== undefined),
    defaultSummary: formatGroupValue(groupId, DEFAULT_STUDIO_SETTINGS),
  }
}

/** The settings file as a person would write its path. */
export function shortenConfigPath(fullPath: string): string {
  const normalized = fullPath.replace(/\\/g, "/")
  const at = normalized.lastIndexOf("/.babavoss/")

  return at >= 0 ? `~${normalized.slice(at)}` : normalized
}
