// Skill-only harness provisioning: writes or removes baba's skill files (`SKILL.md` and `references/`) in a harness's
// skill folder, plus safe atomic file replacement (`replace` with backups) used where an adapter touches a project file
// (such as Codex's config.toml).
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import type { Keep, SetUp } from "./harness.ts"

/** The package's skill directory (`SKILL.md` and `references/`). */
const SKILL_DIR = fileURLToPath(new URL("../../../skill", import.meta.url))
/** Where the person's files are copied before baba changes them, in the project; each file's newest few are kept. */
export const BACKUPS = ".baba/.state/backups"
const KEPT = 10

/** A file of the person's that baba will not change as it is, said with what they can do; nothing was written. */
export class Unsafe extends Error {}

/** Writes `text` to `file` where it differs, and answers whether it did. For baba's own files: the person's go through `replace`. */
export const written = (file: string, text: string): boolean => {
  if (existsSync(file) && readFileSync(file, "utf8") === text) return false
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, text)

  return true
}

/** Removes `dir` where it is empty, and its parents up to `top` that are then empty. */
export const pruned = (dir: string, top: string) => {
  for (let at = dir; at.startsWith(`${top}/`) && existsSync(at) && !readdirSync(at).length; at = dirname(at)) rmdirSync(at)
}

/** Removes `file` and the folders it leaves empty up to `top`; answers whether it was there. */
export const removed = (file: string, top: string): boolean => {
  if (!lstatSync(file, { throwIfNoEntry: false })) return false
  rmSync(file, { recursive: true, force: true })
  pruned(dirname(file), top)

  return true
}

/** What `replace` did: whether the file changed, and the copy kept of what it was, from the project. */
export type Replaced = { changed: boolean; backup?: string }

/** Copies `file`, in `project`, to the backups as it is now, and answers the copy's path from the project. */
export function backup(project: string, file: string, now: Date = new Date()): string {
  const dir = join(project, BACKUPS)
  const name = relative(project, file).replaceAll(/[/\\]/g, "__")
  const stamp = now.toISOString().replaceAll(/[-:]/g, "").replace(/\.\d+Z$/, "Z")
  let to = join(dir, `${name}.${stamp}`)

  mkdirSync(dir, { recursive: true })
  for (let n = 1; existsSync(to); n++) to = join(dir, `${name}.${stamp}.${n}`)
  copyFileSync(file, to)

  const mine = readdirSync(dir)
    .filter((entry) => entry.startsWith(`${name}.`) && /^\d{8}T\d{6}Z(\.\d+)?$/.test(entry.slice(name.length + 1)))
    .map((entry) => ({ entry, at: statSync(join(dir, entry)).mtimeMs }))
    .sort((a, b) => b.at - a.at || b.entry.localeCompare(a.entry, undefined, { numeric: true }))

  for (const { entry } of mine.slice(KEPT)) rmSync(join(dir, entry), { force: true })

  return relative(project, to)
}

/**
 * Puts `text` in the place of `file`, one of the person's in `project`, or removes the file where `text` is undefined.
 * Nothing is done where the text is what is there. Otherwise backs up the original, writes beside it, validates, and swaps atomically.
 */
export function replace(project: string, file: string, text: string | undefined, check: (text: string) => void = () => {}, now?: Date): Replaced {
  const there = lstatSync(file, { throwIfNoEntry: false })
  const target = there?.isSymbolicLink() ? realpathSync(file) : file

  if (there && !statSync(target).isFile()) throw new Unsafe(`${file} is not a file: left as it is`)

  const before = there ? readFileSync(target, "utf8") : undefined

  if (before === text) return { changed: false }

  const kept = before === undefined ? undefined : backup(project, file, now)

  if (text === undefined) {
    removed(file, project)

    return { changed: true, backup: kept }
  }

  const beside = `${target}.baba-${process.pid}.tmp`

  mkdirSync(dirname(target), { recursive: true })
  try {
    writeFileSync(beside, text, { mode: there ? statSync(target).mode & 0o777 : 0o644 })

    const landed = readFileSync(beside, "utf8")

    if (landed !== text) throw new Error(`${file}: what was written is not what was meant`)
    check(landed)
    renameSync(beside, target)
  } catch (error) {
    rmSync(beside, { force: true })
    throw error
  }

  return { changed: true, backup: kept }
}

/** One sentence saying where `file` was copied before it was changed, where it was; empty otherwise. */
export const backedUp = (file: string, done: Replaced): string[] => (done.backup ? [`${file} was backed up to ${done.backup}`] : [])

const isBabaSkill = (file: string): boolean => !existsSync(file) || /^name:\s*baba\s*$/m.test(readFileSync(file, "utf8"))

/** Every file shipped under `skill/`, relative to it, with `SKILL.md` first. */
function skillFiles(dir = SKILL_DIR, prefix = ""): string[] {
  const out: string[] = []

  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name

    if (entry.isDirectory()) out.push(...skillFiles(join(dir, entry.name), rel))
    else if (entry.isFile()) out.push(rel)
  }

  return out.sort((a, b) => (a === "SKILL.md" ? -1 : b === "SKILL.md" ? 1 : a.localeCompare(b)))
}

/** Installs baba's skill files (`SKILL.md` and `references/`) in `skill` under `project`, refusing to overwrite an unrelated skill file. */
export function installSkill(project: string, skill: string): SetUp {
  const entry = join(project, skill, "SKILL.md")

  if (!isBabaSkill(entry)) throw new Unsafe(`${skill}/SKILL.md is not baba's: left as it is`)

  const paths: string[] = []

  for (const rel of skillFiles()) {
    const dest = `${skill}/${rel}`

    if (written(join(project, dest), readFileSync(join(SKILL_DIR, rel), "utf8"))) paths.push(dest)
  }

  return { paths }
}

/** Checks whether baba's skill files are present in `skill` under `project`. */
export const installedSkill = (project: string, skill: string): boolean => {
  const entry = join(project, skill, "SKILL.md")

  return existsSync(entry) && isBabaSkill(entry) && skillFiles().every((rel) => existsSync(join(project, skill, rel)))
}

/** Removes baba's skill files (and empty parent folders) under `project` unless another enabled harness shares them (`keep.skill`). */
export function uninstallSkill(project: string, skill: string, keep?: Keep): SetUp {
  if (keep?.skill) return { paths: [] }

  const entry = join(project, skill, "SKILL.md")

  if (!existsSync(entry) || !isBabaSkill(entry)) return { paths: [] }

  const paths: string[] = []

  for (const rel of [...skillFiles()].reverse()) {
    const dest = `${skill}/${rel}`

    if (removed(join(project, dest), project)) paths.unshift(dest)
  }

  return { paths }
}
