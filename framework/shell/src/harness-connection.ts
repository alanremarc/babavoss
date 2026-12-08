// What the project has provisioned (skill files per harness) and their Git status.
import { lstatSync } from "node:fs"
import { basename, dirname, join } from "node:path"
import { HARNESS_CHOICES, loadConfig, sectionOf } from "../../core/config.ts"
import { ADAPTERS } from "../../core/harness/index.ts"

type Installation = "configured" | "missing" | "disabled" | "unreadable"

export type HarnessFile = {
  path: string
  tracking: "tracked" | "untracked" | "ignored" | "unavailable"
  status: "clean" | "dirty" | "absent" | "not-applicable" | "unavailable"
}

export type HarnessConnection = {
  hooks: { name: string; title: string; status: Installation; files: HarnessFile[] }[]
}

async function git(project: string, args: string[]): Promise<string | undefined> {
  try {
    const child = Bun.spawn(["git", "--no-optional-locks", "--literal-pathspecs", "-c", "core.fsmonitor=false", ...args], {
      cwd: project,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
    })
    const [out, code] = await Promise.all([new Response(child.stdout).text(), child.exited])

    return code === 0 ? out : undefined
  } catch {
    return undefined
  }
}

function stat(project: string, file: string) {
  try {
    return lstatSync(join(project, file), { throwIfNoEntry: false })
  } catch {
    return undefined
  }
}

async function filesIn(project: string, paths: string[]): Promise<Map<string, HarnessFile>> {
  const [prefix, indexed, changed] = await Promise.all([
    git(project, ["rev-parse", "--show-prefix"]),
    git(project, ["ls-files", "-z", "--full-name", "--", ...paths]),
    git(project, ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignored", "--", ...paths]),
  ])
  const root = prefix?.replace(/\r?\n$/, "")
  const tracked = new Set(indexed?.split("\0"))
  const dirty = new Set<string>()
  const ignored = new Set<string>()

  for (const entry of changed?.split("\0") ?? []) {
    if (!entry) continue
    const flags = entry.slice(0, 2)
    const path = entry.slice(3)

    if (flags === "!!") ignored.add(path)
    else {
      dirty.add(path)
      if (flags !== "??") tracked.add(path)
    }
  }

  return new Map(
    paths.map((path) => {
      const key = (root ?? "") + path
      const trackedFile = tracked.has(key)
      const exists = !!stat(project, path)
      const tracking =
        root === undefined || indexed === undefined || changed === undefined ? "unavailable" : trackedFile ? "tracked" : ignored.has(key) ? "ignored" : "untracked"
      const status = dirty.has(key) ? "dirty" : !exists ? "absent" : tracking === "ignored" ? "not-applicable" : tracking === "unavailable" ? "unavailable" : "clean"

      return [path, { path, tracking, status }]
    })
  )
}

export async function harnessConnection(baba: string, _directory: string): Promise<HarnessConnection> {
  const project = dirname(baba)
  const choices = `${basename(baba)}/${HARNESS_CHOICES}`
  const paths = ADAPTERS.map((adapter) => [
    choices,
    ...(adapter.files ?? []),
    stat(project, adapter.skill)?.isSymbolicLink() ? adapter.skill : `${adapter.skill}/SKILL.md`,
  ])
  const [config, files] = await Promise.all([loadConfig(baba).catch(() => undefined), filesIn(project, [...new Set(paths.flat())])])
  const hooks = ADAPTERS.map((adapter, index) => {
    let status: Installation = "unreadable"

    try {
      if (config) {
        const { enable } = sectionOf(config, adapter)

        status = !enable ? "disabled" : adapter.installed(project) ? "configured" : "missing"
      }
    } catch {}

    return { name: adapter.name, title: adapter.title, status, files: paths[index]!.map((path) => files.get(path)!) }
  })

  return { hooks }
}
