// A baba's health in Edit Mode: what it can be wrong about without a failing spec. Its page builds as the shell builds
// it, its source, page and specs type-check against babavoss's entries, it imports the framework only by those entries
// (the border, which spec/border.spec.ts holds this repository's own babas to), and the root's microscope finds no
// warning in its skill's text. Each is one line: passed, failed with the first reason (file:line where there is one),
// or skipped with why, and its time.
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { buildBabaUi } from "../../../core/baba/bundle.ts"

export type HealthName = "page" | "types" | "border" | "promptware"

export type HealthCheck = {
  name: HealthName
  label: string
  status: "passed" | "failed" | "skipped"
  durationMs: number
  /** Why it failed or was skipped: the first error, file:line first where there is one. */
  reason?: string
}

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..")
const TYPES_TIMEOUT_MS = 30_000

/** What a check found: nothing (it passed), a reason it failed, or a reason it was not run. */
type Found = { failed: string } | { skipped: string } | undefined

const timed = async (name: HealthName, label: string, run: () => Promise<Found>): Promise<HealthCheck> => {
  const started = performance.now()
  let found: Found

  try {
    found = await run()
  } catch (error) {
    found = { failed: error instanceof Error ? error.message : String(error) }
  }

  const durationMs = Math.round(performance.now() - started)

  if (!found) return { name, label, status: "passed", durationMs }

  return "failed" in found
    ? { name, label, status: "failed", durationMs, reason: found.failed }
    : { name, label, status: "skipped", durationMs, reason: found.skipped }
}

const where = (file: string | undefined, line: number | undefined, babaDir: string) =>
  file ? `${relative(babaDir, file) || file}${line ? `:${line}` : ""}: ` : ""

/** Its page bundled as the shell bundles it; a failure is the bundler's first message. */
async function page(babaDir: string): Promise<Found> {
  const uiDir = join(babaDir, "ui")

  if (!existsSync(join(uiDir, "index.tsx"))) return { skipped: "no ui/index.tsx" }

  const out = mkdtempSync(join(tmpdir(), "baba-health-page-"))

  try {
    await buildBabaUi(uiDir, out, "/_s/health", { dev: true })
  } catch (error) {
    type BuildMessage = { message?: string; position?: { file?: string; line?: number } }
    const first = error instanceof AggregateError ? (error.errors[0] as BuildMessage | undefined) : undefined

    if (first) return { failed: `${where(first.position?.file, first.position?.line, babaDir)}${first.message ?? String(first)}` }

    return { failed: error instanceof Error ? error.message : String(error) }
  } finally {
    rmSync(out, { recursive: true, force: true })
  }

  return undefined
}

/** TypeScript's compiler: the package's own, else the baba's. */
const tscOf = (babaDir: string): string | undefined => {
  for (const from of [packageRoot, babaDir]) {
    try {
      return Bun.resolveSync("typescript/bin/tsc", from)
    } catch {}
  }

  return undefined
}

/**
 * Its src/, ui/ and spec/ checked by a tsconfig made for the run in a temp dir: babavoss's entries resolve to this
 * package's, as the page bundler resolves them, and everything else as the baba resolves it: from where its files are,
 * past any link to it, as the supervisor runs it, so a skill linked into a project finds its checkout's packages.
 */
async function types(linked: string): Promise<Found> {
  const babaDir = existsSync(linked) ? realpathSync(linked) : linked
  const include = ["src", "ui", "spec"].map((dir) => join(babaDir, dir)).filter(existsSync)

  if (!include.length) return { skipped: "no src/, ui/ or spec/" }

  const tsc = tscOf(babaDir)

  if (!tsc) return { skipped: "TypeScript is not installed beside babavoss or the baba" }

  const scratch = mkdtempSync(join(tmpdir(), "baba-health-types-"))
  const config = {
    compilerOptions: {
      lib: ["ESNext", "DOM", "DOM.Iterable"],
      target: "ESNext",
      module: "Preserve",
      moduleDetection: "force",
      allowImportingTsExtensions: true,
      verbatimModuleSyntax: true,
      erasableSyntaxOnly: true,
      noEmit: true,
      strict: true,
      skipLibCheck: true,
      jsx: "react-jsx",
      types: ["node", "bun"],
      typeRoots: [join(packageRoot, "node_modules/@types"), join(babaDir, "node_modules/@types")],
      paths: { "babavoss/core": [join(packageRoot, "core/index.ts")], "babavoss/ui": [join(packageRoot, "ui/index.tsx")] },
    },
    include,
  }

  writeFileSync(join(scratch, "tsconfig.json"), JSON.stringify(config))

  try {
    const child = spawn(process.execPath, [tsc, "-p", join(scratch, "tsconfig.json"), "--pretty", "false"], { cwd: babaDir, stdio: ["ignore", "pipe", "pipe"] })
    let out = ""

    child.stdout?.setEncoding("utf8")
    child.stdout?.on("data", (chunk: string) => {
      out += chunk
    })

    const timer = setTimeout(() => child.kill("SIGKILL"), TYPES_TIMEOUT_MS)
    const code = await new Promise<number | null>((done, fail) => {
      child.once("error", fail)
      child.once("close", done)
    }).finally(() => clearTimeout(timer))

    if (code === 0) return undefined

    const first = out.split("\n").find((line) => / error TS\d+:/.test(line))
    const at = first && /^(.+?)\((\d+),\d+\): error (TS\d+: .*)$/.exec(first)

    if (at) return { failed: `${where(resolve(babaDir, at[1]!), Number(at[2]), babaDir)}${at[3]}` }

    return { failed: first ?? (code === null ? `tsc stopped after ${TYPES_TIMEOUT_MS}ms` : `tsc exited with code ${code}`) }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

const SPECIFIER = /(?:\bfrom|\bimport)\s*\(?\s*["']([^"'\n]+)["']/g

/** Every module a text imports, by its specifier and line: an import, an export from, a dynamic import, a stylesheet's @import. */
export const specifiers = (text: string): { specifier: string; line: number }[] =>
  [...text.matchAll(SPECIFIER)].map((m) => ({ specifier: m[1]!, line: text.slice(0, m.index).split("\n").length }))

/** A baba's .ts, .tsx and .css files, relative to it, outside node_modules. */
const sources = (babaDir: string, dir = ""): string[] =>
  readdirSync(join(babaDir, dir), { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const file = dir ? `${dir}/${entry.name}` : entry.name

      if (entry.isDirectory()) return entry.name === "node_modules" ? [] : sources(babaDir, file)

      return /\.(?:tsx?|css)$/.test(entry.name) ? [file] : []
    })

/** A baba's import across the border: a babavoss path the package does not export, or a relative path out of the baba. */
export type Crossing = { file: string; line: number; specifier: string; outside?: string }

/**
 * The border rule: a baba's files import the framework only by the package's exported entries, and reach nothing
 * outside the baba's own folder by a relative path. `file` is relative to the baba; `outside`, the absolute path a
 * relative import reaches.
 */
export function borderCrossings(babaDir: string): Crossing[] {
  const exported = (JSON.parse(readFileSync(join(packageRoot, "package.json"), "utf8")) as { exports: Record<string, string> }).exports
  const crossings: Crossing[] = []

  for (const file of sources(babaDir)) {
    for (const { specifier, line } of specifiers(readFileSync(join(babaDir, file), "utf8"))) {
      if (specifier === "babavoss" || specifier.startsWith("babavoss/")) {
        if (!(`.${specifier.slice("babavoss".length)}` in exported)) crossings.push({ file, line, specifier })
        continue
      }
      if (!specifier.startsWith(".")) continue

      const at = resolve(babaDir, dirname(file), specifier)

      if (at !== babaDir && !at.startsWith(`${babaDir}/`)) crossings.push({ file, line, specifier, outside: at })
    }
  }

  return crossings
}

async function border(babaDir: string): Promise<Found> {
  const crossings = borderCrossings(babaDir)
  const first = crossings[0]

  if (!first) return undefined

  const more = crossings.length > 1 ? ` (and ${crossings.length - 1} more)` : ""

  return {
    failed: first.outside
      ? `${first.file}:${first.line}: reaches ${first.specifier} outside the baba: import babavoss/core or babavoss/ui${more}`
      : `${first.file}:${first.line}: imports ${first.specifier}, which babavoss does not export${more}`,
  }
}

/** A skill's diagnostics as the root's microscope answers them at /skills/NAME. */
type MicroscopeSkill = { diagnostics?: { severity?: string; summary?: string; file?: string; line?: number }[] }

/** Its skill's warnings as the microscope computes them: read from its view, never computed here. */
async function promptware(read: () => Promise<unknown>): Promise<Found> {
  const view = (await read()) as MicroscopeSkill | undefined

  if (!view || !Array.isArray(view.diagnostics)) return { skipped: "the microscope does not know this skill" }

  const warnings = view.diagnostics.filter((d) => d.severity === "warn")
  const first = warnings[0]

  if (!first) return undefined

  const at = first.file ? `${first.file}${first.line ? `:${first.line}` : ""}: ` : ""

  return { failed: `${warnings.length} warning${warnings.length === 1 ? "" : "s"}; ${at}${first.summary ?? "a warning"}` }
}

/** Every health check of the baba at `babaDir`, at once; `readSkill` reads its skill at the root's microscope. */
export function runHealth(babaDir: string, readSkill: () => Promise<unknown>): Promise<HealthCheck[]> {
  return Promise.all([
    timed("page", "Page builds", () => page(babaDir)),
    timed("types", "Types check", () => types(babaDir)),
    timed("border", "Imports only babavoss's entries", () => border(babaDir)),
    timed("promptware", "Promptware", () => promptware(readSkill)),
  ])
}
