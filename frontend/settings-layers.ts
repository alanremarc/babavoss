// Pure 3-layer settings inheritance helpers: layer-resolved values, grouped provenance, shadowing detection, and cascade traces

import {
  DEFAULT_STUDIO_SETTINGS,
  type ConfigLayer,
  type LayeredSettingsSnapshot,
  type SettingsLayerOrigin,
  type StudioSettingKey,
  type StudioSettings,
  type StudioSettingsPatch,
} from "../sdk/contracts/index.ts"
import { matchCuratedTheme } from "../sdk/ui/theme.ts"

export type SettingGroupId = "workspaceIcon" | "mode" | "theme" | "scale" | "side" | "motion" | "guardrails"

export interface SettingGroupDef {
  readonly id: SettingGroupId
  readonly label: string
  readonly keys: readonly StudioSettingKey[]
  readonly workspaceOnly?: boolean
}

export const SETTING_GROUPS: Readonly<Record<SettingGroupId, SettingGroupDef>> = {
  workspaceIcon: {
    id: "workspaceIcon",
    label: "Workspace icon",
    keys: ["workspaceIcon", "workspaceColor", "workspaceIconColor"],
    workspaceOnly: true,
  },
  mode: { id: "mode", label: "Mode", keys: ["mode"] },
  theme: { id: "theme", label: "Theme", keys: ["theme", "hue", "tint", "vivid"] },
  scale: { id: "scale", label: "Text size", keys: ["scale"] },
  side: { id: "side", label: "Side", keys: ["side"] },
  motion: { id: "motion", label: "Motion", keys: ["motion"] },
  guardrails: { id: "guardrails", label: "Capability policy", keys: ["guardrails"] },
}

export const LAYER_ORDER: readonly ConfigLayer[] = ["user", "project", "local"]

export function layerLabel(origin: SettingsLayerOrigin): string {
  switch (origin) {
    case "default":
      return "Default"
    case "user":
      return "User"
    case "project":
      return "Workspace"
    case "local":
      return "Local"
  }
}

export function layerShortTag(origin: SettingsLayerOrigin): string {
  switch (origin) {
    case "default":
      return "Default"
    case "user":
      return "User"
    case "project":
      return "Workspace (git)"
    case "local":
      return "Local"
  }
}

export function layerPatchOf(snapshot: LayeredSettingsSnapshot | null, layer: ConfigLayer): StudioSettingsPatch | undefined {
  if (!snapshot) {
    return undefined
  }
  if (layer === "user") {
    return snapshot.layers.user
  }
  if (layer === "project") {
    return snapshot.layers.project
  }

  return snapshot.layers.local
}

function hasKey(patch: StudioSettingsPatch | undefined, key: StudioSettingKey): boolean {
  if (!patch) {
    return false
  }

  return Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined
}

export function hasGroupInLayer(snapshot: LayeredSettingsSnapshot | null, layer: ConfigLayer, groupId: SettingGroupId): boolean {
  const patch = layerPatchOf(snapshot, layer)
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

/** Resolve effective settings up to (and including) the given layer: Default -> User -> Project -> Local. */
export function resolveSettingsAtLayer(
  snapshot: LayeredSettingsSnapshot | null,
  layer: ConfigLayer,
  fallback: StudioSettings,
): StudioSettings {
  if (!snapshot) {
    return fallback
  }
  let cur = applyPatch(DEFAULT_STUDIO_SETTINGS, snapshot.layers.user)
  if (layer === "user") {
    return cur
  }
  cur = applyPatch(cur, snapshot.layers.project)
  if (layer === "project") {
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
    case "guardrails":
      if (settings.guardrails === "exec_net") {
        return "Exec & Net"
      }

      return capitalize(settings.guardrails ?? "audit")
    case "workspaceIcon": {
      const parts: string[] = []
      if (settings.workspaceIcon) {
        if (settings.workspaceIcon.startsWith("emoji:")) {
          parts.push(settings.workspaceIcon.slice("emoji:".length))
        } else if (settings.workspaceIcon.startsWith("icon:")) {
          parts.push(settings.workspaceIcon.slice("icon:".length))
        } else {
          parts.push(settings.workspaceIcon)
        }
      } else {
        parts.push("Monogram")
      }
      if (settings.workspaceColor) {
        parts.push(capitalize(settings.workspaceColor))
      }
      if (settings.workspaceIconColor) {
        parts.push(`fg:${capitalize(settings.workspaceIconColor)}`)
      }

      return parts.join(" · ")
    }
  }
}

export interface CascadeStep {
  readonly origin: SettingsLayerOrigin
  readonly defined: boolean
  readonly isEffective: boolean
  readonly isSuperseded: boolean
  readonly summary: string
}

export interface ShadowedInfo {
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
  /** Whether any layer (user, project, or local) sets this group. */
  readonly hasAnyOverride: boolean
  /** Full inheritance trace from Default through Local (or Default -> User if not in a workspace). */
  readonly chain: readonly CascadeStep[]
}

export function extractGroupPatch(
  snapshot: LayeredSettingsSnapshot | null,
  layer: ConfigLayer,
  groupId: SettingGroupId,
): StudioSettingsPatch {
  const patch = layerPatchOf(snapshot, layer)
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
    if (layer === "user" && SETTING_GROUPS[id].workspaceOnly) {
      continue
    }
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
  isProject: boolean,
): SettingGroupState {
  const group = SETTING_GROUPS[groupId]
  const visibleLayers: readonly ConfigLayer[] = isProject ? LAYER_ORDER : ["user"]
  const activeIdx = visibleLayers.indexOf(activeLayer)

  const resolvedByOrigin: Record<SettingsLayerOrigin, StudioSettings> = {
    default: DEFAULT_STUDIO_SETTINGS,
    user: resolveSettingsAtLayer(snapshot, "user", DEFAULT_STUDIO_SETTINGS),
    project: resolveSettingsAtLayer(snapshot, "project", DEFAULT_STUDIO_SETTINGS),
    local: resolveSettingsAtLayer(snapshot, "local", DEFAULT_STUDIO_SETTINGS),
  }

  const definedMap: Record<SettingsLayerOrigin, boolean> = {
    default: true,
    user: !group.workspaceOnly && hasGroupInLayer(snapshot, "user", groupId),
    project: isProject && hasGroupInLayer(snapshot, "project", groupId),
    local: isProject && hasGroupInLayer(snapshot, "local", groupId),
  }

  const isSetInActive = definedMap[activeLayer]

  // Source at activeLayer
  let sourceAtActive: SettingsLayerOrigin = "default"
  for (let i = 0; i <= activeIdx; i += 1) {
    const l = visibleLayers[i]!
    if (definedMap[l]) {
      sourceAtActive = l
    }
  }

  // Parent source (if activeLayer were cleared)
  let parentSource: SettingsLayerOrigin = "default"
  for (let i = 0; i < activeIdx; i += 1) {
    const l = visibleLayers[i]!
    if (definedMap[l]) {
      parentSource = l
    }
  }
  const parentSummary = formatGroupValue(groupId, resolvedByOrigin[parentSource])

  // Highest layer above activeLayer overriding this group
  let shadowedBy: ShadowedInfo | null = null
  for (let i = activeIdx + 1; i < visibleLayers.length; i += 1) {
    const l = visibleLayers[i]!
    if (definedMap[l]) {
      shadowedBy = {
        layer: l,
        summary: formatGroupValue(groupId, resolvedByOrigin[l]),
      }
    }
  }

  // Effective winning origin across all visible layers
  let effectiveOrigin: SettingsLayerOrigin = "default"
  for (const l of visibleLayers) {
    if (definedMap[l]) {
      effectiveOrigin = l
    }
  }

  const origins: readonly SettingsLayerOrigin[] = isProject ? ["default", "user", "project", "local"] : ["default", "user"]
  const effectiveIdx = origins.indexOf(effectiveOrigin)

  const chain: CascadeStep[] = origins
    .filter((o) => !(group.workspaceOnly && o === "user"))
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

  const hasAnyOverride = visibleLayers.some((l) => definedMap[l])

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
  const surfaceIdx = normalized.lastIndexOf("/.surface/")
  if (surfaceIdx >= 0) {
    return `~${normalized.slice(surfaceIdx)}`
  }

  return normalized
}
