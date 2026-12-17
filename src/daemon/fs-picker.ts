// Local filesystem project discovery, path browsing/autocomplete, and opt-in native OS folder picker

import { lstat, readdir, readFile, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, join, resolve, sep } from "node:path"
import type {
  ApiFsBrowseResponse,
  ApiFsDiscoverResponse,
  ApiFsPickResponse,
  FsBreadcrumb,
  FsDirectoryEntry,
} from "../contracts/index.ts"

const DEFAULT_SCAN_ROOTS = [
  "Work",
  "work",
  "Projects",
  "projects",
  "Code",
  "code",
  "dev",
  "Dev",
  "src",
  "repos",
  "Repos",
  "workspace",
  "Workspace",
  ".t3/worktrees",
] as const

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  "target",
  "vendor",
  ".next",
  ".nuxt",
  ".cache",
  ".venv",
  "venv",
  "__pycache__",
  ".turbo",
  ".parcel-cache",
  "coverage",
])

export type NativeCommandRunner = (
  cmd: readonly string[],
) => Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }>

export interface FsPickerOptions {
  readonly homeDir?: string
  readonly scanRoots?: readonly string[]
  readonly extraRoots?: readonly string[]
  readonly platform?: NodeJS.Platform
  readonly runNative?: NativeCommandRunner
  readonly hasBinary?: (name: string) => boolean
}

async function defaultRunNative(
  cmd: readonly string[],
): Promise<{ readonly exitCode: number; readonly stdout: string; readonly stderr: string }> {
  const proc = Bun.spawn([...cmd], {
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])

  return { exitCode, stdout, stderr }
}

function defaultHasBinary(name: string): boolean {
  return Bun.which(name) !== null
}

export function shortenHomePath(absPath: string, homeDir: string): string {
  const cleanHome = homeDir.endsWith(sep) ? homeDir.slice(0, -1) : homeDir

  if (absPath === cleanHome) {
    return "~"
  }
  if (absPath.startsWith(cleanHome + sep)) {
    return `~${absPath.slice(cleanHome.length)}`
  }

  return absPath
}

export function expandUserPath(raw: string, homeDir: string): string {
  const trimmed = raw.trim()

  if (!trimmed || trimmed === "~") {
    return resolve(homeDir)
  }
  if (trimmed.startsWith("~/") || trimmed.startsWith(`~${sep}`)) {
    return resolve(homeDir, trimmed.slice(2))
  }

  return resolve(trimmed)
}

function buildBreadcrumbs(dir: string, homeDir: string): FsBreadcrumb[] {
  const cleanHome = resolve(homeDir)
  const cleanDir = resolve(dir)

  if (cleanDir === cleanHome || cleanDir.startsWith(cleanHome + sep)) {
    const crumbs: FsBreadcrumb[] = [{ label: "~", path: cleanHome }]
    const rel = cleanDir.slice(cleanHome.length).split(sep).filter(Boolean)
    let acc = cleanHome

    for (const part of rel) {
      acc = join(acc, part)
      crumbs.push({ label: part, path: acc })
    }

    return crumbs
  }

  const crumbs: FsBreadcrumb[] = [{ label: "/", path: "/" }]
  const parts = cleanDir.split(sep).filter(Boolean)
  let acc = ""

  for (const part of parts) {
    acc = `${acc}${sep}${part}`
    crumbs.push({ label: part, path: acc })
  }

  return crumbs
}

async function readGitInfo(dir: string): Promise<{ isGit: boolean; isWorktree: boolean; branch?: string }> {
  const gitPath = join(dir, ".git")

  try {
    const info = await lstat(gitPath)

    if (info.isDirectory()) {
      const head = await readFile(join(gitPath, "HEAD"), "utf8").catch(() => "")
      const branch = parseGitHead(head)

      return { isGit: true, isWorktree: false, ...(branch ? { branch } : {}) }
    }
    if (info.isFile()) {
      // Git worktrees and submodules use a `.git` file containing `gitdir: <path>`
      const content = await readFile(gitPath, "utf8").catch(() => "")
      const match = /^gitdir:\s*(.+)$/m.exec(content)
      const isWorktree = Boolean(match?.[1] && match[1].includes(`${sep}worktrees${sep}`))
      let branch: string | undefined

      if (match?.[1]) {
        const gitDir = resolve(dir, match[1].trim())
        const head = await readFile(join(gitDir, "HEAD"), "utf8").catch(() => "")
        branch = parseGitHead(head)
      }

      return { isGit: true, isWorktree, ...(branch ? { branch } : {}) }
    }
  } catch {
    // Not a git repository
  }

  return { isGit: false, isWorktree: false }
}

function parseGitHead(raw: string): string | undefined {
  const trimmed = raw.trim()

  if (!trimmed) {
    return undefined
  }
  const refMatch = /^ref:\s+refs\/heads\/(.+)$/.exec(trimmed)

  if (refMatch?.[1]) {
    return refMatch[1].trim()
  }
  if (/^[0-9a-f]{7,40}$/i.test(trimmed)) {
    return trimmed.slice(0, 7)
  }

  return undefined
}

async function countDirSkills(dir: string): Promise<{ skillCount: number; babaCount: number }> {
  const seenSkills = new Set<string>()
  const seenBabas = new Set<string>()
  const candidates = [join(dir, ".agents", "skills"), join(dir, ".claude", "skills"), join(dir, "skills")]

  for (const root of candidates) {
    let entries

    try {
      entries = await readdir(root, { withFileTypes: true })
    } catch {
      continue
    }

    for (const entry of entries) {
      if (entry.name.startsWith(".")) {
        continue
      }
      const skillDir = join(root, entry.name)
      const isDir = entry.isDirectory() || (entry.isSymbolicLink() && (await stat(skillDir).then((s) => s.isDirectory()).catch(() => false)))

      if (!isDir) {
        continue
      }

      const [hasSkillMd, hasSurfaceJson] = await Promise.all([
        stat(join(skillDir, "SKILL.md")).then((s) => s.isFile()).catch(() => false),
        stat(join(skillDir, "surface.json")).then((s) => s.isFile()).catch(() => false),
      ])

      if (hasSkillMd) {
        seenSkills.add(entry.name)
      }
      if (hasSurfaceJson) {
        seenBabas.add(entry.name)
      }
    }
  }

  return { skillCount: seenSkills.size, babaCount: seenBabas.size }
}

export async function inspectDirectoryEntry(dir: string, homeDir: string): Promise<FsDirectoryEntry> {
  const abs = resolve(dir)
  const [git, skills, dirStat] = await Promise.all([
    readGitInfo(abs),
    countDirSkills(abs),
    stat(abs).catch(() => null),
  ])
  const rawName = basename(abs) || abs
  const parentName = basename(dirname(abs))
  const name =
    git.isWorktree && /^t3-[0-9a-f]{6,}/i.test(rawName) && parentName && parentName !== "worktrees"
      ? `${parentName} (worktree)`
      : rawName

  return {
    name,
    path: abs,
    displayPath: shortenHomePath(abs, homeDir),
    isGit: git.isGit,
    isWorktree: git.isWorktree,
    ...(git.branch ? { branch: git.branch } : {}),
    skillCount: skills.skillCount,
    babaCount: skills.babaCount,
    ...(dirStat ? { updatedAt: dirStat.mtime.toISOString() } : {}),
  }
}

function compareEntries(a: FsDirectoryEntry, b: FsDirectoryEntry): number {
  const aScore = (a.babaCount > 0 ? 4 : 0) + (a.skillCount > 0 ? 2 : 0) + (a.isGit ? 1 : 0)
  const bScore = (b.babaCount > 0 ? 4 : 0) + (b.skillCount > 0 ? 2 : 0) + (b.isGit ? 1 : 0)

  if (aScore !== bScore) {
    return bScore - aScore
  }

  return a.name.localeCompare(b.name)
}

export function isNativeFolderPickerSupported(options: FsPickerOptions = {}): boolean {
  const platform = options.platform ?? process.platform
  const hasBinary = options.hasBinary ?? defaultHasBinary

  if (platform === "darwin") {
    return hasBinary("osascript")
  }
  if (platform === "linux") {
    return hasBinary("zenity") || hasBinary("kdialog")
  }

  return false
}

export async function discoverLocalProjects(options: FsPickerOptions = {}): Promise<ApiFsDiscoverResponse> {
  const homeDir = resolve(options.homeDir ?? homedir())
  const roots = new Set<string>()

  if (options.scanRoots) {
    for (const r of options.scanRoots) {
      roots.add(resolve(r))
    }
  } else {
    for (const rel of DEFAULT_SCAN_ROOTS) {
      roots.add(join(homeDir, rel))
    }
  }

  for (const extra of options.extraRoots ?? []) {
    if (extra) {
      roots.add(resolve(extra))
    }
  }

  const found = new Map<string, FsDirectoryEntry>()
  const MAX_PROJECTS = 80

  const scanDir = async (dir: string, depth: number) => {
    if (found.size >= MAX_PROJECTS) {
      return
    }
    let children

    try {
      children = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }

    for (const child of children) {
      if (found.size >= MAX_PROJECTS) {
        break
      }
      if (!child.isDirectory() || child.name.startsWith(".") || SKIP_DIRS.has(child.name)) {
        continue
      }

      const full = join(dir, child.name)

      if (found.has(full)) {
        continue
      }

      const entry = await inspectDirectoryEntry(full, homeDir)

      if (entry.isGit || entry.babaCount > 0 || entry.skillCount > 0) {
        found.set(full, entry)
        // Do not descend into nested repos once a project root is found
        continue
      }

      if (depth > 1) {
        await scanDir(full, depth - 1)
      }
    }
  }

  for (const root of roots) {
    const info = await stat(root).catch(() => null)

    if (!info?.isDirectory()) {
      continue
    }
    // Check if the root itself is a project, otherwise scan 2 levels deep (handles ~/.t3/worktrees/<repo>/<wt>)
    const rootEntry = await inspectDirectoryEntry(root, homeDir)

    if (rootEntry.isGit || rootEntry.babaCount > 0 || rootEntry.skillCount > 0) {
      found.set(root, rootEntry)
    } else {
      await scanDir(root, 2)
    }
  }

  const projects = [...found.values()].sort((a, b) => {
    const aHas = (a.babaCount > 0 ? 4 : 0) + (a.skillCount > 0 ? 2 : 0) + (a.isGit ? 1 : 0)
    const bHas = (b.babaCount > 0 ? 4 : 0) + (b.skillCount > 0 ? 2 : 0) + (b.isGit ? 1 : 0)

    if (aHas !== bHas) {
      return bHas - aHas
    }
    const timeDiff = (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")

    if (timeDiff !== 0) {
      return timeDiff
    }

    return a.name.localeCompare(b.name)
  })

  return {
    homeDir,
    nativePickerSupported: isNativeFolderPickerSupported(options),
    projects,
  }
}

export async function browseDirectory(rawPath: string | null | undefined, options: FsPickerOptions = {}): Promise<ApiFsBrowseResponse> {
  const homeDir = resolve(options.homeDir ?? homedir())
  const input = (rawPath ?? "").trim()
  const trailingSep = input === "/" || input === "~/" || input.endsWith("/") || input.endsWith(sep)

  let targetDir: string
  let prefix = ""

  if (!input || input === "~" || input === "~/") {
    targetDir = homeDir
  } else {
    const expanded = expandUserPath(input, homeDir)
    const st = await stat(expanded).catch(() => null)

    if (st?.isDirectory() && (trailingSep || expanded === homeDir || expanded === "/")) {
      targetDir = expanded
    } else if (st?.isDirectory()) {
      targetDir = expanded
    } else {
      targetDir = dirname(expanded)
      prefix = basename(expanded).toLowerCase()
    }
  }

  const dirStat = await stat(targetDir).catch(() => null)
  const exists = Boolean(dirStat?.isDirectory())
  const parent = targetDir === "/" ? null : dirname(targetDir)
  const parentDir = parent && parent !== targetDir ? parent : null

  if (!exists) {
    return {
      homeDir,
      dir: targetDir,
      displayDir: shortenHomePath(targetDir, homeDir),
      parentDir,
      prefix,
      exists: false,
      breadcrumbs: buildBreadcrumbs(targetDir, homeDir),
      entries: [],
    }
  }

  const showHidden = prefix.startsWith(".")
  const rawEntries = await readdir(targetDir, { withFileTypes: true }).catch(() => [])
  const matchingDirs: string[] = []

  for (const item of rawEntries) {
    if (SKIP_DIRS.has(item.name)) {
      continue
    }
    if (!showHidden && item.name.startsWith(".")) {
      continue
    }
    if (prefix && !item.name.toLowerCase().startsWith(prefix)) {
      continue
    }
    const full = join(targetDir, item.name)
    const isDir = item.isDirectory() || (item.isSymbolicLink() && (await stat(full).then((s) => s.isDirectory()).catch(() => false)))

    if (isDir) {
      matchingDirs.push(full)
    }
  }

  // Cap per-folder inspection so huge dirs stay instant (<15ms)
  const capped = matchingDirs.sort((a, b) => a.localeCompare(b)).slice(0, 60)
  const [current, entries] = await Promise.all([
    inspectDirectoryEntry(targetDir, homeDir),
    Promise.all(capped.map((d) => inspectDirectoryEntry(d, homeDir))),
  ])
  entries.sort(compareEntries)

  return {
    homeDir,
    dir: targetDir,
    displayDir: shortenHomePath(targetDir, homeDir),
    parentDir,
    prefix,
    exists: true,
    current,
    breadcrumbs: buildBreadcrumbs(targetDir, homeDir),
    entries,
  }
}

export async function pickNativeFolder(
  startDir?: string,
  options: FsPickerOptions = {},
): Promise<ApiFsPickResponse> {
  const platform = options.platform ?? process.platform
  const hasBinary = options.hasBinary ?? defaultHasBinary
  const runNative = options.runNative ?? defaultRunNative
  const homeDir = resolve(options.homeDir ?? homedir())
  const initial = startDir ? expandUserPath(startDir, homeDir) : homeDir

  if (platform === "darwin" && hasBinary("osascript")) {
    const res = await runNative([
      "osascript",
      "-e",
      `POSIX path of (choose folder with prompt "Select project folder" default location POSIX file "${initial.replace(/"/g, '\\"')}")`,
    ])

    if (res.exitCode !== 0) {
      return { ok: true, supported: true, cancelled: true }
    }
    const chosen = res.stdout.trim().replace(/\/+$/, "") || "/"

    return { ok: true, supported: true, path: chosen }
  }

  if (platform === "linux" && hasBinary("zenity")) {
    const filename = initial.endsWith("/") ? initial : `${initial}/`
    const res = await runNative([
      "zenity",
      "--file-selection",
      "--directory",
      "--title=Select project folder",
      `--filename=${filename}`,
    ])

    if (res.exitCode !== 0) {
      return { ok: true, supported: true, cancelled: true }
    }
    const chosen = res.stdout.trim()

    if (!chosen) {
      return { ok: true, supported: true, cancelled: true }
    }

    return { ok: true, supported: true, path: resolve(chosen) }
  }

  if (platform === "linux" && hasBinary("kdialog")) {
    const res = await runNative(["kdialog", "--getexistingdirectory", initial, "--title", "Select project folder"])

    if (res.exitCode !== 0) {
      return { ok: true, supported: true, cancelled: true }
    }
    const chosen = res.stdout.trim()

    if (!chosen) {
      return { ok: true, supported: true, cancelled: true }
    }

    return { ok: true, supported: true, path: resolve(chosen) }
  }

  return {
    ok: false,
    supported: false,
    message: "No native OS folder picker (zenity, kdialog, or osascript) found on this machine.",
  }
}
