// Settings in three layers: the value each layer gives, where it comes from, and what overrides it

import {
  DEFAULT_STUDIO_SETTINGS,
  type ConfigLayer,
  type LayeredSettingsSnapshot,
  type SettingsLayerOrigin,
  type StudioSettingKey,
  type StudioSettings,
  type StudioSettingsPatch,
} from "../../sdk/contracts/index.ts"
import { matchCuratedTheme } from "../../sdk/ui/theme.ts"

export type SettingGroupId = "mode" | "theme" | "scale" | "side" | "motion" | "bar"

interface SettingGroupDef {
  readonly id: SettingGroupId
  readonly label: string
  readonly keys: readonly StudioSettingKey[]
}

const SETTING_GROUPS: Readonly<Record<SettingGroupId, SettingGroupDef>> = {
  mode: { id: "mode", label: "Mode", keys: ["mode"] },
  theme: { id: "theme", label: "Theme", keys: ["theme", "hue", "tint", "vivid"] },
  scale: { id: "scale", label: "Text size", keys: ["scale"] },
  side: { id: "side", label: "Side", keys: ["side"] },
  motion: { id: "motion", label: "Motion", keys: ["motion"] },
  bar: { id: "bar", label: "Show the bar", keys: ["bar"] },
}

export const LAYER_ORDER: readonly ConfigLayer[] = ["person", "home", "local"]

export function layerLabel(origin: SettingsLayerOrigin): string {
  switch (origin) {
    case "default":
      return "Default"
    case "person":
      return "Person"
    case "home":
      return "Home"
    case "local":
      return "Local"
  }
}

export function layerShortTag(origin: SettingsLayerOrigin): string {
  switch (origin) {
    case "default":
      return "Default"
    case "person":
      return "Person"
    case "home":
      return "Home (git)"
    case "local":
      return "Local"
  }
}

function hasKey(patch: StudioSettingsPatch | undefined, key: StudioSettingKey): boolean {
  if (!patch) {
    return false
  }

  return Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined
}

function hasGroupInLayer(snapshot: LayeredSettingsSnapshot | null, layer: ConfigLayer, groupId: SettingGroupId): boolean {
  const patch = snapshot?.layers[layer]
  if (!patch) {
    return false
  }

  return SETTING_GROUPS[groupId].keys.some((k) => hasKey(patch, k))
}

function applyPatch(base: StudioSettings, patch: StudioSettingsPatch | undefined): StudioSettings {
  if (!patch) {
    return base
  }
  const next: Record<string, unknown> = { ...base }
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) {
      next[k] = v
    }
  }

  return next as unknown as StudioSettings
}

/** Resolve effective settings up to (and including) the given layer: Default -> Person -> Home -> Local. */
export function resolveSettingsAtLayer(
  snapshot: LayeredSettingsSnapshot | null,
  layer: ConfigLayer,
  fallback: StudioSettings,
): StudioSettings {
  if (!snapshot) {
    return fallback
  }
  let cur = applyPatch(DEFAULT_STUDIO_SETTINGS, snapshot.layers.person)
  if (layer === "person") {
    return cur
  }
  cur = applyPatch(cur, snapshot.layers.home)
  if (layer === "home") {
    return cur
  }

  return applyPatch(cur, snapshot.layers.local)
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

interface CascadeStep {
  readonly origin: SettingsLayerOrigin
  readonly defined: boolean
  readonly isEffective: boolean
  readonly isSuperseded: boolean
  readonly summary: string
}

interface ShadowedInfo {
  readonly layer: ConfigLayer
  readonly summary: string
}

export interface SettingGroupState {
  readonly group: SettingGroupDef
  readonly isSetInActive: boolean
  /** Provenance of the value shown while editing activeLayer. */
  readonly sourceAtActive: SettingsLayerOrigin
  /** Provenance if this group were reset in activeLayer. */
  readonly parentSource: SettingsLayerOrigin
  readonly parentSummary: string
  /** Highest layer above activeLayer that overrides this group, if any. */
  readonly shadowedBy: ShadowedInfo | null
  /** Winning layer in the full effective stack. */
  readonly effectiveOrigin: SettingsLayerOrigin
  /** Whether any layer (person, home, or local) sets this group. */
  readonly hasAnyOverride: boolean
  /** Full inheritance trace from Default through Local. */
  readonly chain: readonly CascadeStep[]
}

export function extractGroupPatch(
  snapshot: LayeredSettingsSnapshot | null,
  layer: ConfigLayer,
  groupId: SettingGroupId,
): StudioSettingsPatch {
  const patch = snapshot?.layers[layer]
  if (!patch) {
    return {}
  }
  const out: Record<string, unknown> = {}
  for (const key of SETTING_GROUPS[groupId].keys) {
    if (hasKey(patch, key)) {
      out[key] = patch[key]
    }
  }

  return out as StudioSettingsPatch
}

export function countLayerGroups(snapshot: LayeredSettingsSnapshot | null, layer: ConfigLayer): number {
  const ids = Object.keys(SETTING_GROUPS) as SettingGroupId[]
  let count = 0
  for (const id of ids) {
    if (hasGroupInLayer(snapshot, layer, id)) {
      count += 1
    }
  }

  return count
}

export function inspectSettingGroup(
  snapshot: LayeredSettingsSnapshot | null,
  groupId: SettingGroupId,
  activeLayer: ConfigLayer,
): SettingGroupState {
  const group = SETTING_GROUPS[groupId]
  const activeIdx = LAYER_ORDER.indexOf(activeLayer)

  const resolvedByOrigin: Record<SettingsLayerOrigin, StudioSettings> = {
    default: DEFAULT_STUDIO_SETTINGS,
    person: resolveSettingsAtLayer(snapshot, "person", DEFAULT_STUDIO_SETTINGS),
    home: resolveSettingsAtLayer(snapshot, "home", DEFAULT_STUDIO_SETTINGS),
    local: resolveSettingsAtLayer(snapshot, "local", DEFAULT_STUDIO_SETTINGS),
  }

  const definedMap: Record<SettingsLayerOrigin, boolean> = {
    default: true,
    person: hasGroupInLayer(snapshot, "person", groupId),
    home: hasGroupInLayer(snapshot, "home", groupId),
    local: hasGroupInLayer(snapshot, "local", groupId),
  }

  const isSetInActive = definedMap[activeLayer]

  // Source at activeLayer
  let sourceAtActive: SettingsLayerOrigin = "default"
  for (let i = 0; i <= activeIdx; i += 1) {
    const l = LAYER_ORDER[i]!
    if (definedMap[l]) {
      sourceAtActive = l
    }
  }

  // Parent source (if activeLayer were cleared)
  let parentSource: SettingsLayerOrigin = "default"
  for (let i = 0; i < activeIdx; i += 1) {
    const l = LAYER_ORDER[i]!
    if (definedMap[l]) {
      parentSource = l
    }
  }
  const parentSummary = formatGroupValue(groupId, resolvedByOrigin[parentSource])

  // Highest layer above activeLayer overriding this group
  let shadowedBy: ShadowedInfo | null = null
  for (let i = activeIdx + 1; i < LAYER_ORDER.length; i += 1) {
    const l = LAYER_ORDER[i]!
    if (definedMap[l]) {
      shadowedBy = {
        layer: l,
        summary: formatGroupValue(groupId, resolvedByOrigin[l]),
      }
    }
  }

  // Effective winning origin across all visible layers
  let effectiveOrigin: SettingsLayerOrigin = "default"
  for (const l of LAYER_ORDER) {
    if (definedMap[l]) {
      effectiveOrigin = l
    }
  }

  const origins: readonly SettingsLayerOrigin[] = ["default", "person", "home", "local"]
  const effectiveIdx = origins.indexOf(effectiveOrigin)

  const chain: CascadeStep[] = origins
    .map((origin) => {
      const idx = origins.indexOf(origin)
      const defined = definedMap[origin]
      const isEffective = origin === effectiveOrigin
      const isSuperseded = defined && idx < effectiveIdx

      return {
        origin,
        defined,
        isEffective,
        isSuperseded,
        summary: defined ? formatGroupValue(groupId, resolvedByOrigin[origin]) : "—",
      }
    })

  const hasAnyOverride = LAYER_ORDER.some((l) => definedMap[l])

  return {
    group,
    isSetInActive,
    sourceAtActive,
    parentSource,
    parentSummary,
    shadowedBy,
    effectiveOrigin,
    hasAnyOverride,
    chain,
  }
}

export function shortenConfigPath(fullPath: string | undefined, fallback: string): string {
  if (!fullPath) {
    return fallback
  }
  const normalized = fullPath.replace(/\\/g, "/")
  const babaIdx = normalized.lastIndexOf("/.baba/")
  if (babaIdx >= 0) {
    return normalized.slice(babaIdx + 1)
  }
  const babavossIdx = normalized.lastIndexOf("/.babavoss/")
  if (babavossIdx >= 0) {
    return `~${normalized.slice(babavossIdx)}`
  }

  return normalized
}

/** The part of a change made in `layer` that shows at once: what no layer above it overrides. */
export function shownPatch(
  snapshot: LayeredSettingsSnapshot | null,
  layer: ConfigLayer,
  patch: StudioSettingsPatch,
): StudioSettingsPatch {
  const above = LAYER_ORDER.slice(LAYER_ORDER.indexOf(layer) + 1)

  return Object.fromEntries(
    Object.entries(patch).filter(([key]) => !above.some((other) => hasKey(snapshot?.layers[other], key as StudioSettingKey))),
  )
}
