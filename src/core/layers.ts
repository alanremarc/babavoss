// Pure 3-layer merge engine for User -> Project (git-tracked) -> Local (override) settings, permissions, and audit config

import { DEFAULT_STUDIO_SETTINGS } from "../contracts/index.ts"
import type {
  AuditSettings,
  AuditSettingsPatch,
  ConfigLayer,
  DiagnosticThresholds,
  EffectiveSkillPermission,
  LayeredAuditSettings,
  LayeredSettingsSnapshot,
  PermissionGrant,
  PermissionStoreData,
  SettingsLayerOrigin,
  StudioSettingKey,
  StudioSettings,
  StudioSettingsPatch,
  SkillSourceKind,
} from "../contracts/index.ts"
import { DEFAULT_DIAGNOSTIC_THRESHOLDS } from "./diagnostics.ts"

const SETTING_KEYS: readonly StudioSettingKey[] = [
  "mode",
  "theme",
  "hue",
  "tint",
  "vivid",
  "side",
  "motion",
  "scale",
]

const THRESHOLD_KEYS: ReadonlyArray<keyof DiagnosticThresholds> = [
  "maxViewBytes",
  "refusalLoopCount",
  "conflictChurnCount",
  "slowViewMs",
  "slowActMs",
  "slowSyscallMs",
  "capabilityDenyCount",
]

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function sanitizeSettingsPatch(raw: Partial<StudioSettingsPatch> | null | undefined): StudioSettingsPatch {
  if (!raw || typeof raw !== "object") {
    return {}
  }
  const out: Record<string, unknown> = {}

  if (raw.mode === "system" || raw.mode === "light" || raw.mode === "dark") {
    out.mode = raw.mode
  }
  if (raw.theme === "neutral" || raw.theme === "absolutely" || raw.theme === "ocean" || raw.theme === "dynamic") {
    out.theme = raw.theme
  }
  if (typeof raw.hue === "number" && Number.isFinite(raw.hue)) {
    out.hue = ((raw.hue % 360) + 360) % 360
  }
  if (typeof raw.tint === "number" && Number.isFinite(raw.tint)) {
    out.tint = clamp(raw.tint, 0, 100)
  }
  if (typeof raw.vivid === "number" && Number.isFinite(raw.vivid)) {
    out.vivid = clamp(raw.vivid, 0, 100)
  }
  if (raw.side === "left" || raw.side === "right") {
    out.side = raw.side
  }
  if (raw.motion === "full" || raw.motion === "reduced") {
    out.motion = raw.motion
  }
  if (typeof raw.scale === "number" && Number.isFinite(raw.scale)) {
    out.scale = clamp(raw.scale, 0.85, 1.25)
  }

  return out as StudioSettingsPatch
}

export function mergeSettingsLayers(
  layers: {
    readonly user?: StudioSettingsPatch
    readonly project?: StudioSettingsPatch
    readonly local?: StudioSettingsPatch
  },
  files: {
    readonly user: string
    readonly project?: string
    readonly local?: string
  },
): LayeredSettingsSnapshot {
  const user = sanitizeSettingsPatch(layers.user)
  const project = layers.project !== undefined ? sanitizeSettingsPatch(layers.project) : undefined
  const local = layers.local !== undefined ? sanitizeSettingsPatch(layers.local) : undefined

  const effective: Record<string, unknown> = { ...DEFAULT_STUDIO_SETTINGS }
  const origins: Record<string, SettingsLayerOrigin> = {}

  for (const key of SETTING_KEYS) {
    origins[key] = "default"
  }

  const ordered: ReadonlyArray<{ readonly layer: ConfigLayer; readonly patch?: StudioSettingsPatch }> = [
    { layer: "user", patch: user },
    { layer: "project", patch: project },
    { layer: "local", patch: local },
  ]

  for (const { layer, patch } of ordered) {
    if (!patch) {
      continue
    }
    for (const key of SETTING_KEYS) {
      const value = patch[key]

      if (value !== undefined) {
        effective[key] = value
        origins[key] = layer
      }
    }
  }

  return {
    effective: effective as unknown as StudioSettings,
    origins: origins as Readonly<Record<StudioSettingKey, SettingsLayerOrigin>>,
    layers: {
      user,
      ...(project !== undefined ? { project } : {}),
      ...(local !== undefined ? { local } : {}),
    },
    files,
  }
}

export function sanitizeAuditSettingsPatch(raw: Partial<AuditSettingsPatch> | null | undefined): AuditSettingsPatch {
  if (!raw || typeof raw !== "object") {
    return {}
  }
  const out: { enabled?: boolean; thresholds?: Record<string, number> } = {}

  if (typeof raw.enabled === "boolean") {
    out.enabled = raw.enabled
  }
  if (raw.thresholds && typeof raw.thresholds === "object") {
    const t: Record<string, number> = {}

    for (const key of THRESHOLD_KEYS) {
      const val = raw.thresholds[key]

      if (typeof val === "number" && Number.isFinite(val) && val > 0) {
        t[key] = Math.round(val)
      }
    }
    if (Object.keys(t).length > 0) {
      out.thresholds = t
    }
  }

  return out as AuditSettingsPatch
}

export function mergeAuditSettingsLayers(
  layers: {
    readonly user?: AuditSettingsPatch
    readonly project?: AuditSettingsPatch
    readonly local?: AuditSettingsPatch
  },
  files: {
    readonly user: string
    readonly project?: string
    readonly local?: string
  },
): LayeredAuditSettings {
  const user = sanitizeAuditSettingsPatch(layers.user)
  const project = layers.project !== undefined ? sanitizeAuditSettingsPatch(layers.project) : undefined
  const local = layers.local !== undefined ? sanitizeAuditSettingsPatch(layers.local) : undefined

  let enabled = true
  let enabledOrigin: "default" | ConfigLayer = "default"
  const thresholds: Record<string, number> = { ...DEFAULT_DIAGNOSTIC_THRESHOLDS }
  const thresholdOrigins: Record<string, "default" | ConfigLayer> = {}

  for (const key of THRESHOLD_KEYS) {
    thresholdOrigins[key] = "default"
  }

  const ordered: ReadonlyArray<{ readonly layer: ConfigLayer; readonly patch?: AuditSettingsPatch }> = [
    { layer: "user", patch: user },
    { layer: "project", patch: project },
    { layer: "local", patch: local },
  ]

  for (const { layer, patch } of ordered) {
    if (!patch) {
      continue
    }
    if (patch.enabled !== undefined) {
      enabled = patch.enabled
      enabledOrigin = layer
    }
    if (patch.thresholds) {
      for (const key of THRESHOLD_KEYS) {
        const value = patch.thresholds[key]

        if (value !== undefined) {
          thresholds[key] = value
          thresholdOrigins[key] = layer
        }
      }
    }
  }

  const effective: AuditSettings = {
    schemaVersion: 1,
    enabled,
    thresholds: thresholds as unknown as DiagnosticThresholds,
  }

  return {
    effective,
    layers: {
      user,
      ...(project !== undefined ? { project } : {}),
      ...(local !== undefined ? { local } : {}),
    },
    files,
    origins: {
      enabled: enabledOrigin,
      thresholds: thresholdOrigins as Readonly<Record<keyof DiagnosticThresholds, "default" | ConfigLayer>>,
    },
  }
}

export function resolveSkillPermission(
  skillName: string,
  source: SkillSourceKind,
  layers: {
    readonly user?: PermissionStoreData
    readonly project?: PermissionStoreData
    readonly local?: PermissionStoreData
  },
): EffectiveSkillPermission {
  if (source === "global") {
    const userGrant = layers.user?.grants[skillName]

    if (!userGrant || userGrant.revoked) {
      return {
        grant: null,
        byLayer: userGrant ? { user: userGrant } : {},
      }
    }

    return {
      grant: userGrant,
      effectiveLayer: "user",
      byLayer: { user: userGrant },
    }
  }

  const trackedRaw = layers.project?.grants[skillName]
  // Security invariant: unpinned dev-mode grants are never honored from the git-tracked project layer
  const tracked = trackedRaw && trackedRaw.mode !== "dev" ? trackedRaw : undefined
  const local = layers.local?.grants[skillName]

  const byLayer: Partial<Record<ConfigLayer, PermissionGrant>> = {}

  if (tracked) {
    byLayer.project = tracked
  }
  if (local) {
    byLayer.local = local
  }

  if (local) {
    if (local.revoked) {
      return {
        grant: null,
        effectiveLayer: "local",
        revokedLocally: true,
        byLayer,
      }
    }

    return {
      grant: local,
      effectiveLayer: "local",
      byLayer,
    }
  }

  if (tracked && !tracked.revoked) {
    return {
      grant: tracked,
      effectiveLayer: "project",
      byLayer,
    }
  }

  return {
    grant: null,
    byLayer,
  }
}

export function mergePermissionStoreData(
  source: SkillSourceKind,
  layers: {
    readonly user?: PermissionStoreData
    readonly project?: PermissionStoreData
    readonly local?: PermissionStoreData
  },
): PermissionStoreData {
  const names = new Set<string>()

  if (source === "global") {
    for (const k of Object.keys(layers.user?.grants ?? {})) {
      names.add(k)
    }
  } else {
    for (const k of Object.keys(layers.project?.grants ?? {})) {
      names.add(k)
    }
    for (const k of Object.keys(layers.local?.grants ?? {})) {
      names.add(k)
    }
  }

  const grants: Record<string, PermissionGrant> = {}

  for (const name of names) {
    const resolved = resolveSkillPermission(name, source, layers)

    if (resolved.grant) {
      grants[name] = resolved.grant
    }
  }

  return {
    schemaVersion: 1,
    grants,
  }
}
