// Skill-native project discovery and standalone baba package resolution. Babas live inside agent skill folders
// (`<project>/.agents/skills/<name>/baba`, `<project>/.claude/skills/<name>/baba`, `~/.agents/skills/<name>/baba`,
// `~/.claude/skills/<name>/baba`) or can be opened ad-hoc by any local directory path; the root skill's, `babavoss`, whose
// baba is the shell's own, is always this package's: an installed copy's baba is skipped. Metadata is read from
// `package.json` `"baba"` and sibling `SKILL.md` frontmatter without spawning any child process until a tab opens.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, relative, resolve } from "node:path"
import { NAME, RESERVED } from "./provision.ts"

export const SKILL_BABA_SUBDIR = "baba"
export const SKILL_ROOTS = [".agents/skills", ".claude/skills"] as const

/** This package, whose SDK a bundled baba is linked to. */
const PACKAGE_ROOT = join(import.meta.dir, "../..")
/** The root skill, `babavoss`, whose baba is the shell's own, in every project: this package's, never an installed copy. */
export const OWN_SKILL = "babavoss"
export const PACKAGE_SKILL = join(PACKAGE_ROOT, "skill")

export type BabaScope = "project" | "global" | "adhoc"

export type PackageBabaMeta = {
  description?: string
  icon?: string
  serve?: string | string[]
}

export type ResolvedBaba = {
  name: string
  source: string
  dir: string
  description: string
  icon?: string
  scope?: BabaScope
  skillDir?: string
  serve?: string[]
  uiDir?: string
  broken?: string
}

export type ProjectLocation = {
  root: string
}

export type LoadedProject = ProjectLocation & {
  title: string
  babas: ResolvedBaba[]
}

const REMOTE_PREFIX = /^(?:github:|npm:|jsr:|https?:\/\/)/i
const unquote = (token: string): string => token.replace(/"([^"]*)"|'([^']*)'/g, (_, dq: string | undefined, sq: string | undefined) => dq ?? sq ?? "")

/** Splits a shell-like command string into argv tokens, rewriting a leading `bun` to the running Bun binary. */
export function parseServeCommand(serve: string | string[]): string[] {
  const parts = Array.isArray(serve) ? serve.filter((part) => part.length > 0) : (serve.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map(unquote)

  if (!parts.length) return []

  return parts[0] === "bun" ? [process.execPath, ...parts.slice(1)] : parts
}

/** Extracts the `description:` field from a skill's `SKILL.md` YAML frontmatter, if present. */
export function readSkillDescription(skillDir: string): string | undefined {
  const file = join(skillDir, "SKILL.md")

  if (!existsSync(file)) return undefined
  try {
    const text = readFileSync(file, "utf8")
    const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)

    if (!fm) return undefined

    const lines = fm[1]!.split(/\r?\n/)

    for (let i = 0; i < lines.length; i++) {
      const m = /^description:\s*(.*)$/.exec(lines[i]!)

      if (!m) continue
      const inline = m[1]!.trim()

      if (inline && inline !== ">" && inline !== "|" && inline !== ">-" && inline !== "|-") {
        return inline.replace(/^["']|["']$/g, "").trim() || undefined
      }

      const folded: string[] = []

      for (let j = i + 1; j < lines.length; j++) {
        if (/^\s+/.test(lines[j]!)) folded.push(lines[j]!.trim())
        else break
      }

      return folded.join(" ").trim() || undefined
    }
  } catch {}

  return undefined
}

/**
 * Finds the nearest project root at or above `from`: a directory containing `.git` or project-local `.agents/skills` /
 * `.claude/skills` (excluding `home` itself). Falls back to `resolve(from)` so Baba works anywhere with zero setup.
 */
export function findProject(from: string, home = homedir()): ProjectLocation {
  const start = resolve(from)
  const resolvedHome = resolve(home)

  for (let dir = start; ; dir = dirname(dir)) {
    const hasGit = existsSync(join(dir, ".git"))
    const hasLocalSkills = dir !== resolvedHome && SKILL_ROOTS.some((sub) => existsSync(join(dir, sub)))

    if (hasLocalSkills || hasGit) return { root: dir }
    if (dir === dirname(dir)) return { root: start }
  }
}

/** Expands a local source specifier (`~/...`, relative, or absolute) against `projectRoot`, rejecting remote URLs. */
export function resolveSourcePath(source: string, projectRoot: string, home = homedir()): { dir: string } | { error: string } {
  const trimmed = source.trim()

  if (!trimmed) return { error: "baba source path is empty" }
  if (REMOTE_PREFIX.test(trimmed)) return { error: `remote baba source "${trimmed}" is not supported; use a local path` }

  const expanded = trimmed === "~" ? home : trimmed.startsWith("~/") ? join(home, trimmed.slice(2)) : trimmed
  const dir = resolve(projectRoot, expanded)

  if (!existsSync(dir)) return { error: `baba directory not found: ${trimmed}` }

  return { dir }
}

function readPackageMeta(dir: string): { meta?: PackageBabaMeta; error?: string } {
  const file = join(dir, "package.json")

  if (!existsSync(file)) return {}
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as { description?: unknown; baba?: unknown }
    const raw = parsed.baba

    if (raw !== undefined && (!raw || typeof raw !== "object" || Array.isArray(raw))) {
      return { error: `invalid "baba" field in ${file}` }
    }

    const baba = (raw ?? {}) as Record<string, unknown>
    const description =
      typeof baba.description === "string" && baba.description.trim()
        ? baba.description.trim()
        : typeof parsed.description === "string" && parsed.description.trim()
          ? parsed.description.trim()
          : undefined
    const icon = typeof baba.icon === "string" && baba.icon.trim() ? baba.icon.trim() : undefined
    const serve =
      typeof baba.serve === "string" || (Array.isArray(baba.serve) && baba.serve.every((x) => typeof x === "string"))
        ? (baba.serve as string | string[])
        : undefined

    return { meta: { ...(description && { description }), ...(icon && { icon }), ...(serve && { serve }) } }
  } catch (error) {
    return { error: `invalid package.json in ${dir}: ${error instanceof Error ? error.message : String(error)}` }
  }
}

/** Resolves one baba package directory against `projectRoot` without spawning anything. */
export function resolveBabaPackage(
  name: string,
  source: string,
  projectRoot: string,
  home = homedir(),
  extra: { scope?: BabaScope; skillDir?: string; fallbackDescription?: string } = {}
): ResolvedBaba {
  const located = resolveSourcePath(source, projectRoot, home)

  if ("error" in located) {
    return {
      name,
      source,
      dir: resolve(projectRoot, source),
      description: extra.fallbackDescription ?? "",
      ...(extra.scope && { scope: extra.scope }),
      ...(extra.skillDir && { skillDir: extra.skillDir }),
      broken: located.error,
    }
  }

  const { dir } = located
  const pkg = readPackageMeta(dir)

  if (pkg.error) {
    return {
      name,
      source,
      dir,
      description: extra.fallbackDescription ?? "",
      ...(extra.scope && { scope: extra.scope }),
      ...(extra.skillDir && { skillDir: extra.skillDir }),
      broken: pkg.error,
    }
  }

  const meta = pkg.meta ?? {}
  const serveEntry = join(dir, "src/serve.ts")
  const uiIndex = join(dir, "ui/index.tsx")
  const serve = meta.serve !== undefined ? parseServeCommand(meta.serve) : existsSync(serveEntry) ? [process.execPath, "src/serve.ts"] : undefined
  const uiDir = existsSync(uiIndex) ? join(dir, "ui") : undefined
  const description = meta.description ?? extra.fallbackDescription ?? `${name} baba`
  const broken = !serve?.length ? `baba package at ${source} has no src/serve.ts (or package.json "baba".serve)` : undefined

  return {
    name,
    source,
    dir,
    description,
    ...(meta.icon && { icon: meta.icon }),
    ...(extra.scope && { scope: extra.scope }),
    ...(extra.skillDir && { skillDir: extra.skillDir }),
    ...(serve?.length && { serve }),
    ...(uiDir && { uiDir }),
    ...(broken && { broken }),
  }
}

/**
 * Discovers UI-capable skills in project and user skill directories (project overriding global):
 * 1. `<projectRoot>/.agents/skills/<name>/baba`
 * 2. `<projectRoot>/.claude/skills/<name>/baba`
 * 3. `<home>/.agents/skills/<name>/baba`
 * 4. `<home>/.claude/skills/<name>/baba`
 * and, first of all, this package's `skill/baba`: the root skill's, which no skill folder's `babavoss` replaces.
 */
export function discoverSkillBabas(projectRoot: string, home = homedir()): ResolvedBaba[] {
  const resolvedProject = resolve(projectRoot)
  const resolvedHome = resolve(home)
  const roots: { base: string; scope: "project" | "global"; prefix: string }[] = [
    ...SKILL_ROOTS.map((sub) => ({ base: join(resolvedProject, sub), scope: "project" as const, prefix: `./${sub}` })),
    ...(resolvedProject === resolvedHome
      ? []
      : SKILL_ROOTS.map((sub) => ({ base: join(resolvedHome, sub), scope: "global" as const, prefix: `~/${sub}` }))),
  ]
  const seen = new Set<string>()
  const out: ResolvedBaba[] = []

  for (const { base, scope, prefix } of roots) {
    if (!existsSync(base)) continue
    let entries: string[]

    try {
      entries = readdirSync(base).sort()
    } catch {
      continue
    }
    for (const entry of entries) {
      if (seen.has(entry) || !NAME.test(entry) || RESERVED.includes(entry)) continue

      const skillDir = join(base, entry)
      const babaDir = join(skillDir, SKILL_BABA_SUBDIR)

      try {
        if (!statSync(babaDir).isDirectory()) continue
      } catch {
        continue
      }
      seen.add(entry)

      const fallbackDescription = readSkillDescription(skillDir)
      const source = `${prefix}/${entry}/${SKILL_BABA_SUBDIR}`

      out.push(resolveBabaPackage(entry, source, resolvedProject, resolvedHome, { scope, skillDir, fallbackDescription }))
    }
  }
  // The host's own baba is this package's, so it is never older than the host that frames it and reads its settings.
  const babaDir = join(PACKAGE_SKILL, SKILL_BABA_SUBDIR)

  // An installed package has no node_modules/babavoss of its own to resolve its SDK from; a checkout links itself there.
  if (![babaDir, PACKAGE_ROOT].some((dir) => existsSync(join(dir, "node_modules", "babavoss")))) linkSdk(babaDir)

  const own = resolveBabaPackage(OWN_SKILL, babaDir, resolvedProject, resolvedHome, {
    scope: "global",
    skillDir: PACKAGE_SKILL,
    fallbackDescription: readSkillDescription(PACKAGE_SKILL),
  })

  return [own, ...out]
}

/** Links this package's SDK and its runtime peers into a bundled baba's `node_modules`, so it runs at once, offline. */
export function linkSdk(babaDir: string) {
  const nodeModules = join(babaDir, "node_modules")

  try {
    mkdirSync(nodeModules, { recursive: true })
    rmSync(join(nodeModules, "babavoss"), { recursive: true, force: true })
    symlinkSync(PACKAGE_ROOT, join(nodeModules, "babavoss"))
  } catch {}
  for (const pkg of ["lucide-react", "react", "react-dom"]) {
    const target = [join(PACKAGE_ROOT, "node_modules", pkg), join(PACKAGE_ROOT, "..", pkg)].find((p) => existsSync(p))

    if (!target) continue
    try {
      rmSync(join(nodeModules, pkg), { recursive: true, force: true })
      symlinkSync(target, join(nodeModules, pkg))
    } catch {}
  }
}

const slugifyBabaName = (raw: string): string => {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")

  if (!slug || !/^[a-z]/.test(slug) || RESERVED.includes(slug)) return `s-${slug || "baba"}`

  return slug
}

/** Resolves any ad-hoc baba or skill directory path into a `ResolvedBaba`. */
export function resolveAdhocBaba(targetPath: string, cwd = process.cwd(), home = homedir()): ResolvedBaba {
  const located = resolveSourcePath(targetPath, cwd, home)

  if ("error" in located) {
    return {
      name: slugifyBabaName(basename(targetPath)),
      source: targetPath,
      dir: resolve(cwd, targetPath),
      description: "",
      scope: "adhoc",
      broken: located.error,
    }
  }

  let dir = located.dir
  let skillDir: string | undefined
  const childBaba = join(dir, SKILL_BABA_SUBDIR)

  if (!existsSync(join(dir, "src/serve.ts")) && existsSync(childBaba)) {
    try {
      if (statSync(childBaba).isDirectory()) {
        skillDir = dir
        dir = childBaba
      }
    } catch {}
  } else if (basename(dir) === SKILL_BABA_SUBDIR && existsSync(join(dirname(dir), "SKILL.md"))) {
    skillDir = dirname(dir)
  }

  const name = slugifyBabaName(basename(skillDir ?? dir))
  const fallbackDescription = skillDir ? readSkillDescription(skillDir) : undefined
  const rel = relative(cwd, dir)
  const source = rel && !rel.startsWith("..") ? `./${rel}` : dir

  return resolveBabaPackage(name, source, cwd, home, { scope: "adhoc", skillDir, fallbackDescription })
}

/** Loads the babas discovered in a project's skills (works in any directory with zero Baba config). */
export async function loadProject(from: string, home = homedir()): Promise<LoadedProject> {
  const located = findProject(from, home)

  return {
    ...located,
    title: basename(located.root),
    babas: discoverSkillBabas(located.root, home),
  }
}
