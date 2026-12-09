// Project discovery and standalone surface package resolution. Surfaces live inside agent skill directories
// (`<project>/.agents/skills/<name>/surface`, `<project>/.claude/skills/<name>/surface`, `~/.agents/skills/<name>/surface`,
// `~/.claude/skills/<name>/surface`), can be opened ad-hoc by any local directory path, or declared in legacy `baba.json`
// / `.baba/surfaces/*`. Each surface package's `package.json` `"baba"` metadata and sibling `SKILL.md` frontmatter let the
// shell list surfaces without spawning any child process until a tab is opened.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, relative, resolve } from "node:path"
import { checkConfig, loadConfig, titleOf, type Config } from "./config.ts"
import { NAME, RESERVED, surfaces as discoverSurfaces, SURFACES_DIR } from "./provision.ts"

export const MANIFEST_FILE = "baba.json"
export const SKILL_SURFACE_SUBDIR = "surface"
export const SKILL_ROOTS = [".agents/skills", ".claude/skills"] as const

export type SurfaceScope = "project" | "global" | "adhoc"

export type SurfaceObjectSpec = {
  source: string
  serve?: string | string[]
  description?: string
  icon?: string
}

export type SurfaceSpec = string | SurfaceObjectSpec

export type Manifest = {
  title?: string
  dev?: boolean
  surfaces?: Record<string, SurfaceSpec>
}

export type PackageBabaMeta = {
  description?: string
  icon?: string
  serve?: string | string[]
}

export type ResolvedSurface = {
  name: string
  source: string
  dir: string
  description: string
  icon?: string
  /** Where this surface was discovered: project skill, global user skill, or ad-hoc path. */
  scope?: SurfaceScope
  /** Parent skill directory when this surface lives inside a skill (`<skillDir>/surface`). */
  skillDir?: string
  /** Command + argv to run this surface in its own process, when it provides `baba.serve` or `src/serve.ts`. */
  serve?: string[]
  /** In-process `src/surface.ts` path when present (fallback or fast-spec entry). */
  surfaceFile?: string
  /** UI directory (`ui/`) when `ui/index.tsx` exists. */
  uiDir?: string
  /** Why this declared surface cannot be loaded or started. */
  broken?: string
}

export type ProjectLocation = {
  root: string
  baba?: string
  manifestFile?: string
}

export type LoadedProject = ProjectLocation & {
  title: string
  dev?: boolean
  surfaces: ResolvedSurface[]
}

const REMOTE_PREFIX = /^(?:github:|npm:|jsr:|https?:\/\/)/i

/** Splits a shell-like command string into argv tokens, rewriting a leading `bun` to the running Bun binary. */
export function parseServeCommand(serve: string | string[]): string[] {
  const parts = Array.isArray(serve) ? serve.filter((part) => part.length > 0) : (serve.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map((s) => s.replace(/^["']|["']$/g, ""))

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

      const joined = folded.join(" ").trim()

      return joined || undefined
    }
  } catch {}

  return undefined
}

/**
 * Finds the nearest project root at or above `from`: a directory containing `baba.json`, `.baba/package.json`,
 * `.git`, or project-local `.agents/skills` / `.claude/skills` (excluding `home` itself so `~/.agents/skills` is not
 * mistaken for a project root). Falls back to `resolve(from)` so Baba works in any directory with zero setup.
 */
export function findProject(from: string, home = homedir()): ProjectLocation {
  const start = resolve(from)
  const resolvedHome = resolve(home)

  for (let dir = start; ; dir = dirname(dir)) {
    const root = basename(dir) === ".baba" ? dirname(dir) : dir
    const manifestFile = join(root, MANIFEST_FILE)
    const babaDir = join(root, ".baba")
    const hasManifest = existsSync(manifestFile)
    const hasBaba = existsSync(join(babaDir, "package.json"))
    const hasGit = existsSync(join(root, ".git"))
    const hasLocalSkills = root !== resolvedHome && SKILL_ROOTS.some((sub) => existsSync(join(root, sub)))

    if (hasManifest || hasBaba || hasLocalSkills || hasGit) {
      return {
        root,
        ...(hasBaba && { baba: babaDir }),
        ...(hasManifest && { manifestFile }),
      }
    }
    if (dir === dirname(dir)) return { root: start }
  }
}

/** Expands a local source specifier (`~/...`, relative, or absolute) against `projectRoot`, or rejects remote ones. */
export function resolveSourcePath(source: string, projectRoot: string, home = homedir()): { dir: string } | { error: string } {
  const trimmed = source.trim()

  if (!trimmed) return { error: "surface source path is empty" }
  if (REMOTE_PREFIX.test(trimmed)) return { error: `remote surface source "${trimmed}" is not yet supported; use a local path` }

  const expanded = trimmed === "~" ? home : trimmed.startsWith("~/") ? join(home, trimmed.slice(2)) : trimmed
  const dir = resolve(projectRoot, expanded)

  if (!existsSync(dir)) return { error: `surface directory not found: ${trimmed}` }

  return { dir }
}

/** Reads optional `"baba"` metadata from a surface package's `package.json`. */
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
    const description = typeof baba.description === "string" && baba.description.trim()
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

/** Resolves one surface declaration against `projectRoot`, inspecting its `package.json` without spawning anything. */
export function resolveSurfacePackage(
  name: string,
  spec: SurfaceSpec,
  projectRoot: string,
  home = homedir(),
  extra: { scope?: SurfaceScope; skillDir?: string; fallbackDescription?: string } = {}
): ResolvedSurface {
  const normalized: SurfaceObjectSpec = typeof spec === "string" ? { source: spec } : spec
  const located = resolveSourcePath(normalized.source, projectRoot, home)

  if ("error" in located) {
    return {
      name,
      source: normalized.source,
      dir: resolve(projectRoot, normalized.source),
      description: normalized.description ?? extra.fallbackDescription ?? "",
      ...(normalized.icon && { icon: normalized.icon }),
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
      source: normalized.source,
      dir,
      description: normalized.description ?? extra.fallbackDescription ?? "",
      ...(normalized.icon && { icon: normalized.icon }),
      ...(extra.scope && { scope: extra.scope }),
      ...(extra.skillDir && { skillDir: extra.skillDir }),
      broken: pkg.error,
    }
  }

  const meta = pkg.meta ?? {}
  const serveEntry = join(dir, "src/serve.ts")
  const surfacePath = join(dir, "src/surface.ts")
  const uiIndex = join(dir, "ui/index.tsx")
  const rawServe = normalized.serve ?? meta.serve
  const serve = rawServe !== undefined ? parseServeCommand(rawServe) : existsSync(serveEntry) ? [process.execPath, "src/serve.ts"] : undefined
  const surfaceFile = existsSync(surfacePath) ? surfacePath : undefined
  const uiDir = existsSync(uiIndex) ? join(dir, "ui") : undefined
  const description = normalized.description ?? meta.description ?? extra.fallbackDescription ?? `${name} surface`
  const icon = normalized.icon ?? meta.icon
  const broken = !serve?.length && !surfaceFile ? `surface package at ${normalized.source} has neither src/serve.ts (or package.json "baba".serve) nor src/surface.ts` : undefined

  return {
    name,
    source: normalized.source,
    dir,
    description,
    ...(icon && { icon }),
    ...(extra.scope && { scope: extra.scope }),
    ...(extra.skillDir && { skillDir: extra.skillDir }),
    ...(serve?.length && { serve }),
    ...(surfaceFile && { surfaceFile }),
    ...(uiDir && { uiDir }),
    ...(broken && { broken }),
  }
}

/**
 * Discovers UI-capable skills in project and user skill directories, project overriding global:
 * 1. `<projectRoot>/.agents/skills/<name>/surface`
 * 2. `<projectRoot>/.claude/skills/<name>/surface`
 * 3. `<home>/.agents/skills/<name>/surface`
 * 4. `<home>/.claude/skills/<name>/surface`
 */
export function discoverSkillSurfaces(projectRoot: string, home = homedir()): ResolvedSurface[] {
  const resolvedProject = resolve(projectRoot)
  const resolvedHome = resolve(home)
  const roots: { base: string; scope: "project" | "global"; prefix: string }[] = [
    ...SKILL_ROOTS.map((sub) => ({ base: join(resolvedProject, sub), scope: "project" as const, prefix: `./${sub}` })),
    ...(resolvedProject === resolvedHome
      ? []
      : SKILL_ROOTS.map((sub) => ({ base: join(resolvedHome, sub), scope: "global" as const, prefix: `~/${sub}` }))),
  ]
  const seen = new Set<string>()
  const out: ResolvedSurface[] = []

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
      const surfaceDir = join(skillDir, SKILL_SURFACE_SUBDIR)

      try {
        if (!statSync(surfaceDir).isDirectory()) continue
      } catch {
        continue
      }
      seen.add(entry)

      const fallbackDescription = readSkillDescription(skillDir)
      const source = `${prefix}/${entry}/${SKILL_SURFACE_SUBDIR}`

      out.push(resolveSurfacePackage(entry, source, resolvedProject, resolvedHome, { scope, skillDir, fallbackDescription }))
    }
  }

  return out
}

const slugifySurfaceName = (raw: string): string => {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "")

  if (!slug || !/^[a-z]/.test(slug) || RESERVED.includes(slug)) return `s-${slug || "surface"}`

  return slug
}

/**
 * Resolves an ad-hoc directory path (either a surface package directory or a skill directory containing `surface/`)
 * into a `ResolvedSurface` ready to mount and open without modifying any manifest.
 */
export function resolveAdhocSurface(targetPath: string, cwd = process.cwd(), home = homedir()): ResolvedSurface {
  const located = resolveSourcePath(targetPath, cwd, home)

  if ("error" in located) {
    const fallbackName = slugifySurfaceName(basename(targetPath))

    return {
      name: fallbackName,
      source: targetPath,
      dir: resolve(cwd, targetPath),
      description: "",
      scope: "adhoc",
      broken: located.error,
    }
  }

  let dir = located.dir
  let skillDir: string | undefined
  const childSurface = join(dir, SKILL_SURFACE_SUBDIR)

  if (!existsSync(join(dir, "src/serve.ts")) && !existsSync(join(dir, "src/surface.ts")) && existsSync(childSurface)) {
    try {
      if (statSync(childSurface).isDirectory()) {
        skillDir = dir
        dir = childSurface
      }
    } catch {}
  } else if (basename(dir) === SKILL_SURFACE_SUBDIR && existsSync(join(dirname(dir), "SKILL.md"))) {
    skillDir = dirname(dir)
  }

  const name = slugifySurfaceName(basename(skillDir ?? dir))
  const fallbackDescription = skillDir ? readSkillDescription(skillDir) : undefined
  const rel = relative(cwd, dir)
  const source = rel && !rel.startsWith("..") ? `./${rel}` : dir

  return resolveSurfacePackage(name, source, cwd, home, { scope: "adhoc", skillDir, fallbackDescription })
}

/** Parses and validates a project's `baba.json` manifest. */
export function parseManifest(raw: unknown, file = MANIFEST_FILE): Manifest {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error(`${file} must be a JSON object`)

  const obj = raw as Record<string, unknown>

  if (obj.title !== undefined && (typeof obj.title !== "string" || !obj.title.trim())) throw new Error(`${file}: title must be a non-empty string`)
  if (obj.dev !== undefined && typeof obj.dev !== "boolean") throw new Error(`${file}: dev must be true or false`)
  if (obj.surfaces !== undefined) {
    if (!obj.surfaces || typeof obj.surfaces !== "object" || Array.isArray(obj.surfaces)) throw new Error(`${file}: surfaces must be an object mapping names to packages`)
    for (const [name, spec] of Object.entries(obj.surfaces as Record<string, unknown>)) {
      if (!NAME.test(name) || RESERVED.includes(name)) throw new Error(`${file}: invalid surface name "${name}" (use lowercase kebab-case, not ${RESERVED.join(", ")})`)
      if (typeof spec === "string") continue
      if (!spec || typeof spec !== "object" || Array.isArray(spec) || typeof (spec as { source?: unknown }).source !== "string") {
        throw new Error(`${file}: surface "${name}" must be a path string or { source: string, ... }`)
      }
      const s = spec as Record<string, unknown>

      if (s.serve !== undefined && typeof s.serve !== "string" && !(Array.isArray(s.serve) && s.serve.every((x) => typeof x === "string"))) {
        throw new Error(`${file}: surface "${name}".serve must be a string or string[]`)
      }
      if (s.description !== undefined && typeof s.description !== "string") throw new Error(`${file}: surface "${name}".description must be a string`)
      if (s.icon !== undefined && typeof s.icon !== "string") throw new Error(`${file}: surface "${name}".icon must be a string`)
    }
  }

  return obj as Manifest
}

/** Reads `baba.json` from `projectRoot` and resolves its declared surface packages. */
export function loadManifest(projectRoot: string, home = homedir()): { manifest: Manifest; surfaces: ResolvedSurface[] } {
  const file = join(projectRoot, MANIFEST_FILE)
  let raw: unknown

  try {
    raw = JSON.parse(readFileSync(file, "utf8"))
  } catch (error) {
    throw new Error(`${MANIFEST_FILE} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`)
  }

  const manifest = parseManifest(raw, MANIFEST_FILE)
  const declared = manifest.surfaces ?? {}
  const surfaces = Object.entries(declared).map(([name, spec]) => resolveSurfacePackage(name, spec, projectRoot, home))

  return { manifest, surfaces }
}

/**
 * Loads a project's surfaces by discovering project & global skill surfaces first, then merging any legacy `baba.json`
 * or `.baba/surfaces/*` declarations not already discovered. Always resolves even in a directory with zero Baba config.
 */
export async function loadProject(from: string, home = homedir()): Promise<LoadedProject> {
  const located = findProject(from, home)
  const fallbackConfig: Config = located.baba ? await loadConfig(located.baba).catch(() => ({})) : {}

  try {
    checkConfig(fallbackConfig)
  } catch {}

  const skillSurfaces = discoverSkillSurfaces(located.root, home)
  const seen = new Set(skillSurfaces.map((s) => s.name))

  if (located.manifestFile) {
    const { manifest, surfaces: manifestSurfaces } = loadManifest(located.root, home)
    const merged = [...skillSurfaces, ...manifestSurfaces.filter((s) => !seen.has(s.name))]
    const title = manifest.title?.trim() || (located.baba ? titleOf(fallbackConfig, located.baba) : basename(located.root))
    const dev = manifest.dev ?? fallbackConfig.dev

    return { ...located, title, ...(dev !== undefined && { dev }), surfaces: merged }
  }

  const legacyNames = located.baba ? discoverSurfaces(located.baba).filter((name) => !seen.has(name)) : []
  const legacySurfaces = legacyNames.map((name) => resolveSurfacePackage(name, `./.baba/${SURFACES_DIR}/${name}`, located.root, home))
  const title = located.baba ? titleOf(fallbackConfig, located.baba) : basename(located.root)

  return {
    ...located,
    title,
    ...(fallbackConfig.dev !== undefined && { dev: fallbackConfig.dev }),
    surfaces: [...skillSurfaces, ...legacySurfaces],
  }
}
