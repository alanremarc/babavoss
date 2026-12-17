// File-backed per-page SaveStore, PermissionStore, AuditLog, and DaemonInfo adapters

import { appendFile, mkdir, readdir, readFile, unlink } from "node:fs/promises"
import { basename, join, resolve } from "node:path"
import { DEFAULT_SHELL_SETTINGS } from "../contracts/index.ts"
import type {
  AuditEvent,
  AuditLog,
  DaemonInfo,
  PermissionGrant,
  PermissionStore,
  PermissionStoreData,
  ProjectRecord,
  ProjectStore,
  SaveEnvelope,
  SaveStore,
  SettingsStore,
  ShellSettings,
  ShellSettingsPatch,
} from "../contracts/index.ts"
import { writeFileAtomic } from "./home.ts"
import type { SurfaceHomePaths } from "./home.ts"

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

  async load(): Promise<PermissionStoreData> {
    try {
      const raw = await readFile(this.paths.permissionsFile, "utf8")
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

  async save(data: PermissionStoreData): Promise<void> {
    await writeFileAtomic(this.paths.permissionsFile, `${JSON.stringify(data, null, 2)}\n`)
  }

  async getGrant(skill: string): Promise<PermissionGrant | null> {
    const data = await this.load()

    return data.grants[skill] ?? null
  }

  async setGrant(skill: string, grant: PermissionGrant): Promise<void> {
    const data = await this.load()
    const next: PermissionStoreData = {
      schemaVersion: 1,
      grants: {
        ...data.grants,
        [skill]: grant,
      },
    }
    await this.save(next)
  }

  async revokeGrant(skill: string): Promise<void> {
    const data = await this.load()
    const rest: Record<string, PermissionGrant> = {}

    for (const [key, value] of Object.entries(data.grants)) {
      if (key !== skill) {
        rest[key] = value
      }
    }

    await this.save({ schemaVersion: 1, grants: rest })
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

function normalizeSettings(raw: Partial<ShellSettings> | null | undefined, base: ShellSettings = DEFAULT_SHELL_SETTINGS): ShellSettings {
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

  async load(): Promise<ShellSettings> {
    try {
      const raw = await readFile(this.paths.settingsFile, "utf8")
      const parsed = JSON.parse(raw) as Partial<ShellSettings>

      return normalizeSettings(parsed)
    } catch (err) {
      if (isNotFound(err)) {
        return DEFAULT_SHELL_SETTINGS
      }
      throw err
    }
  }

  async save(settings: ShellSettings): Promise<void> {
    const normalized = normalizeSettings(settings)
    await writeFileAtomic(this.paths.settingsFile, `${JSON.stringify(normalized, null, 2)}\n`)
  }

  async patch(patch: ShellSettingsPatch): Promise<ShellSettings> {
    const current = await this.load()
    const next = normalizeSettings(patch, current)
    await this.save(next)

    return next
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
