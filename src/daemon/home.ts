// Runtime home path resolution and crash-safe atomic file writer for SURFACE_HOME

import { mkdir, open, rename, unlink } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"

export interface SurfaceHomePaths {
  readonly root: string
  readonly daemonFile: string
  readonly permissionsFile: string
  readonly settingsFile: string
  readonly projectsFile: string
  readonly savesDir: string
  readonly auditDir: string
  readonly globalSkillsDir: string
  readonly globalSkillDirs: readonly string[]
}

export function resolveSurfaceHome(override?: string): SurfaceHomePaths {
  const defaultRoot = resolve(join(homedir(), ".surface"))
  const raw = override ?? process.env.SURFACE_HOME ?? defaultRoot
  const root = resolve(raw)
  const globalSkillsDir = join(root, "skills")
  const globalSkillDirs =
    root === defaultRoot
      ? [join(homedir(), ".agents", "skills"), join(homedir(), ".claude", "skills")]
      : [globalSkillsDir]

  return {
    root,
    daemonFile: join(root, "daemon.json"),
    permissionsFile: join(root, "permissions.json"),
    settingsFile: join(root, "settings.json"),
    projectsFile: join(root, "projects.json"),
    savesDir: join(root, "saves"),
    auditDir: join(root, "audit"),
    globalSkillsDir,
    globalSkillDirs,
  }
}

export function resolveDaemonPort(override?: number): number {
  if (override !== undefined) {
    return override
  }
  const envPort = process.env.SURFACE_PORT

  if (envPort !== undefined && envPort.trim() !== "") {
    const parsed = Number(envPort)

    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535) {
      return parsed
    }
  }

  return 7777
}

export async function writeFileAtomic(filePath: string, content: string | Uint8Array): Promise<void> {
  const dir = dirname(filePath)
  await mkdir(dir, { recursive: true })
  const tmpPath = `${filePath}.tmp.${process.pid}.${crypto.randomUUID()}`

  try {
    const handle = await open(tmpPath, "w", 0o600)

    try {
      if (typeof content === "string") {
        await handle.writeFile(content, "utf8")
      } else {
        await handle.writeFile(content)
      }
      await handle.sync()
    } finally {
      await handle.close()
    }

    await rename(tmpPath, filePath)
  } catch (err) {
    await unlink(tmpPath).catch(() => {})
    throw err
  }
}
