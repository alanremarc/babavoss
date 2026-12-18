// File-backed per-page SaveStore, PermissionStore, AuditLog, and DaemonInfo adapters

import { appendFile, mkdir, readdir, readFile, unlink } from "node:fs/promises"
import { basename, join, resolve } from "node:path"
import { DEFAULT_STUDIO_SETTINGS } from "../contracts/index.ts"
import type {
  AuditEvent,
  AuditLog,
  AuditSettingsPatch,
  ConfigLayer,
  DaemonInfo,
  PermissionGrant,
  PermissionStore,
  PermissionStoreData,
  ProjectRecord,
  ProjectStore,
  SaveEnvelope,
  SaveStore,
  SettingsStore,
  StudioSettings,
  StudioSettingsPatch,
} from "../contracts/index.ts"
import { sanitizeAuditSettingsPatch, sanitizeSettingsPatch } from "../core/index.ts"
import { writeFileAtomic } from "./home.ts"
import type { SurfaceHomePaths } from "./home.ts"

export function projectConfigFile(
  projectDir: string,
  kind: "permissions" | "settings" | "audit",
  layer: "project" | "local",
): string {
  const filename = layer === "local" ? `${kind}.local.json` : `${kind}.json`

  return join(resolve(projectDir), ".baba", filename)
}

function isNotFound(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && (err as { code?: string }).code === "ENOENT"
}

export class FileSaveStore implements SaveStore {
  private readonly paths: SurfaceHomePaths

  constructor(paths: SurfaceHomePaths) {
    this.paths = paths
  }

  savePath(pageId: string): string {
    return join(this.paths.savesDir, `${pageId}.save.json`)
  }

  async load(pageId: string): Promise<SaveEnvelope | null> {
    try {
      const raw = await readFile(this.savePath(pageId), "utf8")
      const parsed = JSON.parse(raw) as SaveEnvelope

      if (parsed && parsed.schemaVersion === 1 && typeof parsed.gen === "number" && typeof parsed.pageId === "string") {
        return parsed
      }

      return null
    } catch (err) {
      if (isNotFound(err)) {
        return null
      }
      throw err
    }
  }

  async save(envelope: SaveEnvelope): Promise<void> {
    const file = this.savePath(envelope.pageId)
    await writeFileAtomic(file, `${JSON.stringify(envelope, null, 2)}\n`)
  }

  async list(): Promise<readonly SaveEnvelope[]> {
    try {
      const entries = await readdir(this.paths.savesDir, { withFileTypes: true })
      const envelopes: SaveEnvelope[] = []

      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith(".save.json")) {
          continue
        }
        const pageId = entry.name.slice(0, -".save.json".length)
        const env = await this.load(pageId).catch(() => null)

        if (env) {
          envelopes.push(env)
        }
      }

      return envelopes.sort((a, b) => b.savedAt.localeCompare(a.savedAt) || a.pageId.localeCompare(b.pageId))
    } catch (err) {
      if (isNotFound(err)) {
        return []
      }
      throw err
    }
  }

  async remove(pageId: string): Promise<void> {
    await unlink(this.savePath(pageId)).catch(() => {})
  }
}

export class FilePermissionStore implements PermissionStore {
  private readonly paths: SurfaceHomePaths

  constructor(paths: SurfaceHomePaths) {
    this.paths = paths
  }

  private fileForLayer(layer: ConfigLayer, projectDir?: string): string {
    if (layer === "user") {
      return this.paths.permissionsFile
    }
    if (!projectDir) {
      throw new Error(`Project directory is required for "${layer}" permission layer`)
    }

    return projectConfigFile(projectDir, "permissions", layer)
  }

  layerFiles(projectDir?: string): { readonly user: string; readonly project?: string; readonly local?: string } {
    return {
      user: this.paths.permissionsFile,
      ...(projectDir
        ? {
            project: projectConfigFile(projectDir, "permissions", "project"),
            local: projectConfigFile(projectDir, "permissions", "local"),
          }
        : {}),
    }
  }

  private async readPermissionsFile(filePath: string): Promise<PermissionStoreData> {
    try {
      const raw = await readFile(filePath, "utf8")
      const parsed = JSON.parse(raw) as PermissionStoreData

      if (parsed && parsed.schemaVersion === 1 && typeof parsed.grants === "object" && parsed.grants !== null) {
        return parsed
      }

      return { schemaVersion: 1, grants: {} }
    } catch (err) {
      if (isNotFound(err)) {
        return { schemaVersion: 1, grants: {} }
      }
      throw err
    }
  }

  async load(): Promise<PermissionStoreData> {
    return this.readPermissionsFile(this.paths.permissionsFile)
  }

  async loadLayer(layer: ConfigLayer, projectDir?: string): Promise<PermissionStoreData> {
    if (layer !== "user" && !projectDir) {
      return { schemaVersion: 1, grants: {} }
    }

    return this.readPermissionsFile(this.fileForLayer(layer, projectDir))
  }

  async save(data: PermissionStoreData): Promise<void> {
    await writeFileAtomic(this.paths.permissionsFile, `${JSON.stringify(data, null, 2)}\n`)
  }

  async getGrant(skill: string): Promise<PermissionGrant | null> {
    const data = await this.load()

    return data.grants[skill] ?? null
  }

  async setGrant(skill: string, grant: PermissionGrant): Promise<void> {
    await this.setLayerGrant("user", skill, grant)
  }

  async setLayerGrant(
    layer: ConfigLayer,
    skill: string,
    grant: PermissionGrant,
    projectDir?: string,
  ): Promise<void> {
    const filePath = this.fileForLayer(layer, projectDir)
    const data = await this.readPermissionsFile(filePath)
    const next: PermissionStoreData = {
      schemaVersion: 1,
      grants: {
        ...data.grants,
        [skill]: grant,
      },
    }
    await writeFileAtomic(filePath, `${JSON.stringify(next, null, 2)}\n`)
  }

  async revokeGrant(skill: string): Promise<void> {
    await this.deleteLayerGrant("user", skill)
  }

  async deleteLayerGrant(layer: ConfigLayer, skill: string, projectDir?: string): Promise<void> {
    const filePath = this.fileForLayer(layer, projectDir)
    const data = await this.readPermissionsFile(filePath)
    const rest: Record<string, PermissionGrant> = {}

    for (const [key, value] of Object.entries(data.grants)) {
      if (key !== skill) {
        rest[key] = value
      }
    }

    await writeFileAtomic(filePath, `${JSON.stringify({ schemaVersion: 1, grants: rest }, null, 2)}\n`)
  }
}

export class FileAuditLog implements AuditLog {
  private readonly paths: SurfaceHomePaths

  constructor(paths: SurfaceHomePaths) {
    this.paths = paths
  }

  auditPath(pageId: string): string {
    return join(this.paths.auditDir, `${pageId}.jsonl`)
  }

  async append(event: AuditEvent): Promise<void> {
    await mkdir(this.paths.auditDir, { recursive: true })
    await appendFile(this.auditPath(event.pageId), `${JSON.stringify(event)}\n`, "utf8")
  }

  private async readFileLines(filePath: string): Promise<AuditEvent[]> {
    try {
      const raw = await readFile(filePath, "utf8")
      const events: AuditEvent[] = []

      for (const line of raw.split("\n")) {
        const trimmed = line.trim()

        if (!trimmed) {
          continue
        }
        try {
          events.push(JSON.parse(trimmed) as AuditEvent)
        } catch {
          // Ignore trailing partial line if a crash occurred mid-append
        }
      }

      return events
    } catch (err) {
      if (isNotFound(err)) {
        return []
      }
      throw err
    }
  }

  async read(pageId?: string): Promise<readonly AuditEvent[]> {
    if (pageId) {
      return this.readFileLines(this.auditPath(pageId))
    }

    try {
      const entries = await readdir(this.paths.auditDir, { withFileTypes: true })
      const all: AuditEvent[] = []

      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith(".jsonl")) {
          continue
        }
        const rows = await this.readFileLines(join(this.paths.auditDir, entry.name))
        all.push(...rows)
      }

      return all.sort((a, b) => a.ts.localeCompare(b.ts))
    } catch (err) {
      if (isNotFound(err)) {
        return []
      }
      throw err
    }
  }
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value))
}

function normalizeSettings(raw: Partial<StudioSettings> | null | undefined, base: StudioSettings = DEFAULT_STUDIO_SETTINGS): StudioSettings {
  const mode = raw?.mode === "light" || raw?.mode === "dark" || raw?.mode === "system" ? raw.mode : base.mode
  const theme = raw?.theme === "neutral" || raw?.theme === "absolutely" || raw?.theme === "ocean" || raw?.theme === "dynamic"
    ? raw.theme
    : base.theme
  const side = raw?.side === "left" || raw?.side === "right" ? raw.side : base.side
  const motion = raw?.motion === "full" || raw?.motion === "reduced" ? raw.motion : base.motion
  const hue = typeof raw?.hue === "number" && Number.isFinite(raw.hue) ? ((raw.hue % 360) + 360) % 360 : base.hue
  const tint = typeof raw?.tint === "number" && Number.isFinite(raw.tint) ? clamp(raw.tint, 0, 100) : base.tint
  const vivid = typeof raw?.vivid === "number" && Number.isFinite(raw.vivid) ? clamp(raw.vivid, 0, 100) : base.vivid
  const scale = typeof raw?.scale === "number" && Number.isFinite(raw.scale) ? clamp(raw.scale, 0.85, 1.25) : base.scale

  return {
    schemaVersion: 1,
    mode,
    theme,
    hue,
    tint,
    vivid,
    side,
    motion,
    scale,
  }
}

export class FileSettingsStore implements SettingsStore {
  private readonly paths: SurfaceHomePaths

  constructor(paths: SurfaceHomePaths) {
    this.paths = paths
  }

  private fileForLayer(layer: ConfigLayer, projectDir?: string): string {
    if (layer === "user") {
      return this.paths.settingsFile
    }
    if (!projectDir) {
      throw new Error(`Project directory is required for "${layer}" settings layer`)
    }

    return projectConfigFile(projectDir, "settings", layer)
  }

  layerFiles(projectDir?: string): { readonly user: string; readonly project?: string; readonly local?: string } {
    return {
      user: this.paths.settingsFile,
      ...(projectDir
        ? {
            project: projectConfigFile(projectDir, "settings", "project"),
            local: projectConfigFile(projectDir, "settings", "local"),
          }
        : {}),
    }
  }

  async load(): Promise<StudioSettings> {
    try {
      const raw = await readFile(this.paths.settingsFile, "utf8")
      const parsed = JSON.parse(raw) as Partial<StudioSettings>

      return normalizeSettings(parsed)
    } catch (err) {
      if (isNotFound(err)) {
        return DEFAULT_STUDIO_SETTINGS
      }
      throw err
    }
  }

  async loadLayer(layer: ConfigLayer, projectDir?: string): Promise<StudioSettingsPatch> {
    if (layer !== "user" && !projectDir) {
      return {}
    }
    try {
      const raw = await readFile(this.fileForLayer(layer, projectDir), "utf8")
      const parsed = JSON.parse(raw) as Partial<StudioSettingsPatch>

      return sanitizeSettingsPatch(parsed)
    } catch (err) {
      if (isNotFound(err)) {
        return {}
      }
      throw err
    }
  }

  async save(settings: StudioSettings): Promise<void> {
    const normalized = normalizeSettings(settings)
    await writeFileAtomic(this.paths.settingsFile, `${JSON.stringify(normalized, null, 2)}\n`)
  }

  async patch(patch: StudioSettingsPatch): Promise<StudioSettings> {
    const current = await this.load()
    const next = normalizeSettings(patch, current)
    await this.save(next)

    return next
  }

  async patchLayer(
    layer: ConfigLayer,
    patch: StudioSettingsPatch,
    projectDir?: string,
  ): Promise<StudioSettingsPatch> {
    if (layer === "user") {
      const next = await this.patch(patch)

      return sanitizeSettingsPatch(next)
    }
    const filePath = this.fileForLayer(layer, projectDir)
    const current = await this.loadLayer(layer, projectDir)
    const merged = sanitizeSettingsPatch({ ...current, ...patch })
    await writeFileAtomic(filePath, `${JSON.stringify({ schemaVersion: 1, ...merged }, null, 2)}\n`)

    return merged
  }

  async resetLayer(
    layer: ConfigLayer,
    keys?: readonly string[],
    projectDir?: string,
  ): Promise<StudioSettingsPatch> {
    if (layer === "user") {
      if (!keys || keys.length === 0) {
        await this.save(DEFAULT_STUDIO_SETTINGS)

        return {}
      }
      const cur = await this.load()
      const next: Record<string, unknown> = { ...cur }

      for (const k of keys) {
        if (k in DEFAULT_STUDIO_SETTINGS) {
          next[k] = DEFAULT_STUDIO_SETTINGS[k as keyof StudioSettings]
        }
      }
      const saved = normalizeSettings(next as Partial<StudioSettings>)
      await this.save(saved)

      return sanitizeSettingsPatch(saved)
    }

    const filePath = this.fileForLayer(layer, projectDir)

    if (!keys || keys.length === 0) {
      await unlink(filePath).catch(() => {})

      return {}
    }

    const current = await this.loadLayer(layer, projectDir)
    const next: Record<string, unknown> = { ...current }

    for (const k of keys) {
      delete next[k]
    }
    const clean = sanitizeSettingsPatch(next as Partial<StudioSettingsPatch>)

    if (Object.keys(clean).length === 0) {
      await unlink(filePath).catch(() => {})

      return {}
    }
    await writeFileAtomic(filePath, `${JSON.stringify({ schemaVersion: 1, ...clean }, null, 2)}\n`)

    return clean
  }
}

export class FileAuditSettingsStore {
  private readonly userFile: string

  constructor(paths: SurfaceHomePaths) {
    this.userFile = join(paths.root, "audit.json")
  }

  private fileForLayer(layer: ConfigLayer, projectDir?: string): string {
    if (layer === "user") {
      return this.userFile
    }
    if (!projectDir) {
      throw new Error(`Project directory is required for "${layer}" audit settings layer`)
    }

    return projectConfigFile(projectDir, "audit", layer)
  }

  layerFiles(projectDir?: string): { readonly user: string; readonly project?: string; readonly local?: string } {
    return {
      user: this.userFile,
      ...(projectDir
        ? {
            project: projectConfigFile(projectDir, "audit", "project"),
            local: projectConfigFile(projectDir, "audit", "local"),
          }
        : {}),
    }
  }

  async loadLayer(layer: ConfigLayer, projectDir?: string): Promise<AuditSettingsPatch> {
    if (layer !== "user" && !projectDir) {
      return {}
    }
    try {
      const raw = await readFile(this.fileForLayer(layer, projectDir), "utf8")
      const parsed = JSON.parse(raw) as Partial<AuditSettingsPatch>

      return sanitizeAuditSettingsPatch(parsed)
    } catch (err) {
      if (isNotFound(err)) {
        return {}
      }
      throw err
    }
  }

  async patchLayer(
    layer: ConfigLayer,
    patch: AuditSettingsPatch,
    projectDir?: string,
  ): Promise<AuditSettingsPatch> {
    const filePath = this.fileForLayer(layer, projectDir)
    const current = await this.loadLayer(layer, projectDir)
    const merged = sanitizeAuditSettingsPatch({
      ...(current.enabled !== undefined ? { enabled: current.enabled } : {}),
      ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
      thresholds: {
        ...(current.thresholds ?? {}),
        ...(patch.thresholds ?? {}),
      },
    })
    await writeFileAtomic(filePath, `${JSON.stringify({ schemaVersion: 1, ...merged }, null, 2)}\n`)

    return merged
  }

  async resetLayer(layer: ConfigLayer, projectDir?: string): Promise<AuditSettingsPatch> {
    await unlink(this.fileForLayer(layer, projectDir)).catch(() => {})

    return {}
  }
}

interface ProjectStoreFile {
  readonly schemaVersion: 1
  readonly projects: ProjectRecord[]
}

function slugifyProject(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")

  return cleaned || "workspace"
}

export class FileProjectStore implements ProjectStore {
  private readonly paths: SurfaceHomePaths

  constructor(paths: SurfaceHomePaths) {
    this.paths = paths
  }

  private async readAll(): Promise<ProjectRecord[]> {
    try {
      const raw = await readFile(this.paths.projectsFile, "utf8")
      const parsed = JSON.parse(raw) as Partial<ProjectStoreFile>

      if (parsed && parsed.schemaVersion === 1 && Array.isArray(parsed.projects)) {
        return parsed.projects.filter(
          (p): p is ProjectRecord =>
            Boolean(p) &&
            typeof p.slug === "string" &&
            typeof p.name === "string" &&
            typeof p.path === "string" &&
            typeof p.addedAt === "string" &&
            typeof p.lastSeenAt === "string",
        )
      }

      return []
    } catch (err) {
      if (isNotFound(err)) {
        return []
      }
      throw err
    }
  }

  private async writeAll(projects: readonly ProjectRecord[]): Promise<void> {
    const payload: ProjectStoreFile = {
      schemaVersion: 1,
      projects: [...projects],
    }
    await writeFileAtomic(this.paths.projectsFile, `${JSON.stringify(payload, null, 2)}\n`)
  }

  async list(): Promise<readonly ProjectRecord[]> {
    const all = await this.readAll()

    return [...all].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt) || a.slug.localeCompare(b.slug))
  }

  async getBySlug(slug: string): Promise<ProjectRecord | null> {
    const all = await this.readAll()

    return all.find((p) => p.slug === slug) ?? null
  }

  async getByPath(projectDir: string): Promise<ProjectRecord | null> {
    const normalized = resolve(projectDir)
    const all = await this.readAll()

    return all.find((p) => resolve(p.path) === normalized) ?? null
  }

  async touch(projectDir: string, name?: string): Promise<ProjectRecord> {
    const normalized = resolve(projectDir)
    const now = new Date().toISOString()
    const all = await this.readAll()
    const existingIdx = all.findIndex((p) => resolve(p.path) === normalized)

    if (existingIdx >= 0) {
      const existing = all[existingIdx]!
      const updated: ProjectRecord = {
        ...existing,
        ...(name?.trim() ? { name: name.trim() } : {}),
        lastSeenAt: now,
      }
      all[existingIdx] = updated
      await this.writeAll(all)

      return updated
    }

    const displayName = name?.trim() || basename(normalized) || "workspace"
    const baseSlug = slugifyProject(displayName)
    let slug = baseSlug
    let suffix = 2

    while (all.some((p) => p.slug === slug)) {
      slug = `${baseSlug}-${suffix}`
      suffix += 1
    }

    const created: ProjectRecord = {
      slug,
      name: displayName,
      path: normalized,
      addedAt: now,
      lastSeenAt: now,
    }
    all.push(created)
    await this.writeAll(all)

    return created
  }

  async remove(slug: string): Promise<boolean> {
    const all = await this.readAll()
    const next = all.filter((p) => p.slug !== slug)

    if (next.length === all.length) {
      return false
    }
    await this.writeAll(next)

    return true
  }
}

export async function readDaemonInfo(paths: SurfaceHomePaths): Promise<DaemonInfo | null> {
  try {
    const raw = await readFile(paths.daemonFile, "utf8")

    return JSON.parse(raw) as DaemonInfo
  } catch (err) {
    if (isNotFound(err)) {
      return null
    }
    throw err
  }
}

export async function writeDaemonInfo(paths: SurfaceHomePaths, info: DaemonInfo): Promise<void> {
  await writeFileAtomic(paths.daemonFile, `${JSON.stringify(info, null, 2)}\n`)
}

export async function removeDaemonInfo(paths: SurfaceHomePaths): Promise<void> {
  await unlink(paths.daemonFile).catch(() => {})
}
