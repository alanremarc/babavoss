// Project manifest (`baba.json`) loading and standalone surface package resolution. A project root declares its
// surfaces in `baba.json` (or falls back to `.baba/surfaces/*` and `.baba/baba.config.ts` when no `baba.json` exists).
// Local package paths (in-repo, relative, absolute, or `~/`) are resolved now; remote specifiers (`github:`, `npm:`)
// fail with a clear error through the same resolver seam. Each surface package's `package.json` `"baba"` metadata lets
// the shell list surfaces without spawning any child process until a tab is opened.
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { checkConfig, loadConfig, titleOf, type Config } from "./config.ts"
import { NAME, RESERVED, surfaces as discoverSurfaces, SURFACES_DIR } from "./provision.ts"

export const MANIFEST_FILE = "baba.json"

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

/** Finds the nearest project root at or above `from`: a directory containing `baba.json` or `.baba/package.json`. */
export function findProject(from: string): ProjectLocation | undefined {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const root = basename(dir) === ".baba" ? dirname(dir) : dir
    const manifestFile = join(root, MANIFEST_FILE)
    const babaDir = join(root, ".baba")
    const hasManifest = existsSync(manifestFile)
    const hasBaba = existsSync(join(babaDir, "package.json"))

    if (hasManifest || hasBaba) {
      return {
        root,
        ...(hasBaba && { baba: babaDir }),
        ...(hasManifest && { manifestFile }),
      }
    }
    if (dir === dirname(dir)) return undefined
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
export function resolveSurfacePackage(name: string, spec: SurfaceSpec, projectRoot: string, home = homedir()): ResolvedSurface {
  const normalized: SurfaceObjectSpec = typeof spec === "string" ? { source: spec } : spec
  const located = resolveSourcePath(normalized.source, projectRoot, home)

  if ("error" in located) {
    return {
      name,
      source: normalized.source,
      dir: resolve(projectRoot, normalized.source),
      description: normalized.description ?? "",
      ...(normalized.icon && { icon: normalized.icon }),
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
      description: normalized.description ?? "",
      ...(normalized.icon && { icon: normalized.icon }),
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
  const description = normalized.description ?? meta.description ?? `${name} surface`
  const icon = normalized.icon ?? meta.icon
  const broken = !serve?.length && !surfaceFile ? `surface package at ${normalized.source} has neither src/serve.ts (or package.json "baba".serve) nor src/surface.ts` : undefined

  return {
    name,
    source: normalized.source,
    dir,
    description,
    ...(icon && { icon }),
    ...(serve?.length && { serve }),
    ...(surfaceFile && { surfaceFile }),
    ...(uiDir && { uiDir }),
    ...(broken && { broken }),
  }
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
 * Loads a project's manifest (`baba.json`) if present, or falls back to `.baba/baba.config.ts` and discovered
 * `.baba/surfaces/*` packages.
 */
export async function loadProject(from: string, home = homedir()): Promise<LoadedProject | undefined> {
  const located = findProject(from)

  if (!located) return undefined

  const fallbackConfig: Config = located.baba ? await loadConfig(located.baba).catch(() => ({})) : {}

  try {
    checkConfig(fallbackConfig)
  } catch {}

  if (located.manifestFile) {
    const { manifest, surfaces } = loadManifest(located.root, home)
    const title = manifest.title?.trim() || (located.baba ? titleOf(fallbackConfig, located.baba) : basename(located.root))
    const dev = manifest.dev ?? fallbackConfig.dev

    return { ...located, title, ...(dev !== undefined && { dev }), surfaces }
  }

  const discovered = located.baba ? discoverSurfaces(located.baba) : []
  const surfaces = discovered.map((name) => resolveSurfacePackage(name, `./.baba/${SURFACES_DIR}/${name}`, located.root, home))
  const title = located.baba ? titleOf(fallbackConfig, located.baba) : basename(located.root)

  return { ...located, title, ...(fallbackConfig.dev !== undefined && { dev: fallbackConfig.dev }), surfaces }
}
