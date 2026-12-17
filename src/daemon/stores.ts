// File-backed SaveStore, PermissionStore, AuditLog, and DaemonInfo adapters under SURFACE_HOME

import { appendFile, mkdir, readdir, readFile, unlink } from "node:fs/promises"
import { join } from "node:path"
import type {
  AuditEvent,
  AuditLog,
  DaemonInfo,
  PermissionGrant,
  PermissionStore,
  PermissionStoreData,
  SaveEnvelope,
  SaveStore,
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

  savePath(session: string, skill: string): string {
    return join(this.paths.sessionsDir, session, `${skill}.save.json`)
  }

  async load(session: string, skill: string): Promise<SaveEnvelope | null> {
    try {
      const raw = await readFile(this.savePath(session, skill), "utf8")
      const parsed = JSON.parse(raw) as SaveEnvelope

      if (parsed && parsed.schemaVersion === 1 && typeof parsed.gen === "number") {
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
    const file = this.savePath(envelope.session, envelope.skill)
    await writeFileAtomic(file, `${JSON.stringify(envelope, null, 2)}\n`)
  }

  async listSessions(): Promise<readonly string[]> {
    try {
      const entries = await readdir(this.paths.sessionsDir, { withFileTypes: true })

      return entries.filter((e) => e.isDirectory()).map((e) => e.name).sort()
    } catch (err) {
      if (isNotFound(err)) {
        return []
      }
      throw err
    }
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

  auditPath(session: string): string {
    return join(this.paths.auditDir, `${session}.jsonl`)
  }

  async append(event: AuditEvent): Promise<void> {
    await mkdir(this.paths.auditDir, { recursive: true })
    await appendFile(this.auditPath(event.session), `${JSON.stringify(event)}\n`, "utf8")
  }

  async read(session: string): Promise<readonly AuditEvent[]> {
    try {
      const raw = await readFile(this.auditPath(session), "utf8")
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
