// Read-only filesystem discovery and live watcher for Agent Skills (SKILL.md and references/*.md) wherever the host
// discovers skills, the project's and the home's, and the package's own root skill, babavoss, where neither has a copy.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync, watch, type FSWatcher } from "node:fs"
import { homedir } from "node:os"
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path"
import type { DiscoveredSkill, PromptDoc } from "./baba.ts"

export const MAX_DOC_BYTES = 256 * 1024

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/

/** Counts logical lines in a text file without double-counting a single trailing newline. */
export function countLines(text: string): number {
  if (!text) return 0

  const normalized = text.replace(/\r\n/g, "\n")
  const parts = normalized.split("\n")

  return parts[parts.length - 1] === "" ? parts.length - 1 : parts.length
}

/** Converts a slug or folder name into a readable title. */
export function displayTitle(raw: string): string {
  return raw
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ")
}

/** Normalizes arbitrary text into a lowercase kebab-case slug. */
export function toSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
}

/** Parses simple YAML frontmatter keys (`name`, `description`) from a SKILL.md document. */
export function parseFrontmatter(text: string): { name?: string; description?: string } {
  const match = FRONTMATTER_RE.exec(text)

  if (!match) return {}

  const block = match[1] ?? ""
  const out: { name?: string; description?: string } = {}

  for (const rawLine of block.split(/\r?\n/)) {
    const kv = /^(name|description)\s*:\s*(.*)$/.exec(rawLine.trim())

    if (!kv) continue

    const key = kv[1] as "name" | "description"
    const value = stripQuotes(kv[2]!.trim())

    if (value) out[key] = value
  }

  return out
}

const stripQuotes = (value: string): string => {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1).trim()
  }

  return value
}

const firstHeading = (text: string): string | undefined => {
  const body = text.replace(FRONTMATTER_RE, "")
  let inFence = false

  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim()

    if (/^(```|~~~)/.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue

    const match = /^#\s+(.+)$/.exec(line)

    if (match) return match[1]!.trim()
  }

  return undefined
}

const isInside = (root: string, target: string): boolean => target === root || target.startsWith(`${root}${sep}`)

const readSafeDoc = (realRoot: string, absFile: string, relLabel: string): PromptDoc | null => {
  try {
    const realFile = realpathSync(absFile)

    if (!isInside(realRoot, realFile)) return null

    const stat = statSync(realFile)

    if (!stat.isFile() || stat.size > MAX_DOC_BYTES) return null

    const text = readFileSync(realFile, "utf8")

    return { file: relLabel, lines: countLines(text), text }
  } catch {
    return null
  }
}

/** Reads `SKILL.md` (first) and `references/*.md` (alphabetical) inside a skill directory, enforcing realpath containment and size bounds. */
export function readPromptDocs(skillDir: string): PromptDoc[] {
  let realRoot: string

  try {
    realRoot = realpathSync(skillDir)
    if (!statSync(realRoot).isDirectory()) return []
  } catch {
    return []
  }

  const docs: PromptDoc[] = []
  const rootDoc = readSafeDoc(realRoot, join(skillDir, "SKILL.md"), "SKILL.md")

  if (rootDoc) docs.push(rootDoc)

  const refsDir = join(skillDir, "references")

  if (existsSync(refsDir)) {
    try {
      const realRefs = realpathSync(refsDir)

      if (isInside(realRoot, realRefs) && statSync(realRefs).isDirectory()) {
        const names = readdirSync(realRefs)
          .filter((name) => name.endsWith(".md"))
          .sort((a, b) => a.localeCompare(b))

        for (const name of names) {
          const doc = readSafeDoc(realRoot, join(realRefs, name), `references/${name}`)

          if (doc) docs.push(doc)
        }
      }
    } catch {
      // Ignore unreadable references directory.
    }
  }

  return docs
}

/** Resolves a custom skill path (relative to projectRoot or absolute) and reads its promptware markdown files. */
export function readCustomSkillDir(projectRoot: string, rawPath: string): PromptDoc[] {
  const trimmed = rawPath.trim()

  if (!trimmed) return []

  const abs = isAbsolute(trimmed) ? trimmed : resolve(projectRoot, trimmed)

  return readPromptDocs(abs)
}

type Candidate = { absDir: string; displayPath: string }

/** The root skill, babavoss, in the package that serves this baba: shown where neither the project nor home has a copy. */
const OWN_SKILL_DIR = resolve(import.meta.dir, "../..")

/** A folder as a reader finds it: from the project where it is inside, else from home, else whole. */
const shownPath = (projectRoot: string, home: string, dir: string): string => {
  const inProject = relative(projectRoot, dir)

  if (inProject && !inProject.startsWith("..") && !isAbsolute(inProject)) return inProject

  const inHome = relative(home, dir)

  return inHome && !inHome.startsWith("..") && !isAbsolute(inHome) ? `~/${inHome}` : dir
}

/** The folders whose children are skills, as the host discovers them: the project's, then home's unless home is the project. */
const skillParents = (projectRoot: string, home: string): { project: string[]; global: string[] } => ({
  project: [".agents/skills", ".claude/skills", "skills"].map((sub) => join(projectRoot, sub)),
  global: resolve(projectRoot) === resolve(home) ? [] : [".agents/skills", ".claude/skills"].map((sub) => join(home, sub)),
})

/** Every skill folder a reader may mean, first found first kept: the project's, its own `skill`, home's, then the package's root skill. */
const collectCandidates = (projectRoot: string, home: string): Candidate[] => {
  const parents = skillParents(projectRoot, home)
  const childrenOf = (absParent: string): Candidate[] => {
    if (!existsSync(absParent)) return []

    try {
      return readdirSync(absParent)
        .filter((name) => !name.startsWith("."))
        .sort((a, b) => a.localeCompare(b))
        .map((name) => join(absParent, name))
        .map((absDir) => ({ absDir, displayPath: shownPath(projectRoot, home, absDir) }))
    } catch {
      return []
    }
  }
  const bundledSkill = join(projectRoot, "skill")

  return [
    ...parents.project.flatMap(childrenOf),
    ...(existsSync(join(bundledSkill, "SKILL.md")) ? [{ absDir: bundledSkill, displayPath: "skill" }] : []),
    ...parents.global.flatMap(childrenOf),
    // Last, so a copy of the root skill, babavoss, in the project or home wins by its name.
    { absDir: OWN_SKILL_DIR, displayPath: shownPath(projectRoot, home, OWN_SKILL_DIR) },
  ]
}

/**
 * Scans the project's `.agents/skills/*`, `.claude/skills/*`, `skills/*` and `skill`, then home's `.agents/skills/*` and
 * `.claude/skills/*`, for SKILL.md directories, deduplicating symlinks by realpath and names first found first kept, and
 * then the package's own root skill, babavoss, where none of them is it.
 */
export function scanWorkspaceSkills(projectRoot: string, home = homedir()): DiscoveredSkill[] {
  const seenReal = new Set<string>()
  const seenSlugs = new Set<string>()
  const skills: DiscoveredSkill[] = []

  for (const candidate of collectCandidates(projectRoot, home)) {
    const skillMd = join(candidate.absDir, "SKILL.md")

    if (!existsSync(skillMd)) continue

    let realDir: string

    try {
      realDir = realpathSync(candidate.absDir)
      if (!statSync(realDir).isDirectory()) continue
    } catch {
      continue
    }

    if (seenReal.has(realDir)) continue
    seenReal.add(realDir)

    const files = readPromptDocs(candidate.absDir)
    const rootDoc = files.find((doc) => doc.file === "SKILL.md")

    if (!rootDoc) continue

    const fm = parseFrontmatter(rootDoc.text)
    const folderName = basename(candidate.absDir)
    const rawSlug = fm.name && SLUG_RE.test(fm.name.trim()) ? fm.name.trim() : toSlug(fm.name ?? folderName)

    if (!rawSlug || seenSlugs.has(rawSlug)) continue
    seenSlugs.add(rawSlug)

    const heading = firstHeading(rootDoc.text)
    const title = heading || displayTitle(fm.name ?? rawSlug)

    skills.push({
      slug: rawSlug,
      title,
      path: candidate.displayPath,
      ...(fm.description ? { description: fm.description } : {}),
      files,
    })
  }

  return skills
}

/** Returns the project directory injected by the Host supervisor or the current working directory. */
export const projectDir = (): string => process.env.BABAVOSS_PROJECT_DIR ?? process.cwd()

/** Watches workspace skill roots and emits debounced snapshots until aborted. */
export async function watchWorkspace(
  root: string,
  home: string,
  onSync: (project: string, skills: DiscoveredSkill[]) => void,
  signal: AbortSignal,
): Promise<void> {
  const watchers = new Map<string, FSWatcher>()
  let timer: ReturnType<typeof setTimeout> | undefined

  const syncWatchers = () => {
    const wanted = new Set<string>()
    const maybeAdd = (dir: string) => {
      try {
        if (existsSync(dir) && statSync(dir).isDirectory()) wanted.add(realpathSync(dir))
      } catch {
        // Ignore transient or missing dirs.
      }
    }

    const parents = skillParents(root, home)

    for (const parent of [...parents.project, ...parents.global]) maybeAdd(parent)
    maybeAdd(join(root, "skill"))
    maybeAdd(join(root, "skill", "references"))

    for (const candidate of collectCandidates(root, home)) {
      maybeAdd(candidate.absDir)
      maybeAdd(join(candidate.absDir, "references"))
    }

    for (const [dir, watcher] of watchers) {
      if (!wanted.has(dir)) {
        watcher.close()
        watchers.delete(dir)
      }
    }

    for (const dir of wanted) {
      if (watchers.has(dir)) continue
      try {
        const watcher = watch(dir, () => schedule())

        watcher.on("error", () => {
          watcher.close()
          watchers.delete(dir)
        })
        watchers.set(dir, watcher)
      } catch {
        // Ignore platforms or paths that refuse watching.
      }
    }
  }

  const emit = () => {
    if (signal.aborted) return
    syncWatchers()
    onSync(basename(root) || root, scanWorkspaceSkills(root, home))
  }

  const schedule = () => {
    if (signal.aborted) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(emit, 200)
  }

  emit()

  await new Promise<void>((done) => {
    if (signal.aborted) {
      done()

      return
    }
    signal.addEventListener("abort", () => done(), { once: true })
  })

  if (timer) clearTimeout(timer)
  for (const watcher of watchers.values()) watcher.close()
  watchers.clear()
}
