// How far a change reaches: the imports of a source text, the files it runs by a quoted path, the graph of a set of
// files, and what a set of touched files reaches by distance through it, up to the package's own entries (`bin` and
// `exports` in package.json). Pure: disk.ts reads the tree and the texts and hands them here.
import { dirname, join, normalize } from "node:path"

/** An entry of the package: a `bin` or `exports` key, and the file it opens. */
export type Entry = { name: string; file: string }
/** Who reaches each file, by path: the graph read backwards, which is the way a change travels. */
export type Importers = Record<string, string[]>
/** How one file reaches another: it imports it, or it names it by a quoted path, which is how a process is started. */
export type Link = "imports" | "runs"
/** Both kinds of edge, read backwards. */
export type Graph = { imports: Importers; runs: Importers }

const CODE = /\.(?:[cm]?[jt]sx?)$/
const TRIES = ["", ".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"]
const SPEC = /\.(?:spec|test)\.[cm]?[jt]sx?$/
const SPEC_DIR = /(?:^|\/)spec\//
/** A quoted path to a code file: `"../scripts/open.ts"`, `"bin/baba.ts"`. */
const QUOTED = /(["'`])((?:\.{1,2}\/)?[\w@.-]+(?:\/[\w@.-]+)*\.[cm]?[jt]sx?)\1/g

export const isCode = (path: string) => CODE.test(path)
/** A spec: a file named `*.spec.*` or `*.test.*`. What else stands under `spec/` is support or a fixture. */
export const isSpec = (path: string) => SPEC.test(path)
/** Code that ships: not a spec, and not under a `spec/` directory. */
export const ships = (path: string) => isCode(path) && !isSpec(path) && !SPEC_DIR.test(path)

/**
 * A source text without its comments, read left to right so a string holding `//` or `/*` stays and a line comment
 * holding `/*` ends at its line: an import a comment shows is not taken for one the code makes.
 */
const uncommented = (text: string) => text.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (_, kept?: string) => kept ?? "")

/** Every module a source text names: static and type imports, re-exports, side-effect imports and dynamic `import()`. */
export const imports = (text: string): string[] => {
  const found = new Set<string>()
  const patterns = [/\b(?:import|export)\b[^;"'`]*?\bfrom\s*["']([^"']+)["']/g, /\bimport\s*["']([^"']+)["']/g, /\bimport\(\s*["']([^"']+)["']\s*\)/g]
  const code = uncommented(text)

  for (const pattern of patterns) for (const it of code.matchAll(pattern)) found.add(it[1]!)

  return [...found]
}

/** The entries a package.json opens: each `bin` and each `exports` key, with the file it points to. */
export const entries = (json: string): Entry[] => {
  let pkg: { name?: string; bin?: string | Record<string, string>; exports?: unknown }

  try {
    pkg = JSON.parse(json) as typeof pkg
  } catch {
    return []
  }

  const name = pkg.name ?? ""
  const file = (to: unknown): string | undefined =>
    typeof to === "string" ? normalize(to) : to && typeof to === "object" ? Object.values(to as Record<string, unknown>).map(file).find(Boolean) : undefined
  const bins = typeof pkg.bin === "string" ? { [name]: pkg.bin } : (pkg.bin ?? {})
  const exported = typeof pkg.exports === "string" || (pkg.exports && typeof pkg.exports === "object" && !Object.keys(pkg.exports).some((key) => key.startsWith(".")))
    ? { ".": pkg.exports }
    : ((pkg.exports ?? {}) as Record<string, unknown>)

  return [
    ...Object.entries(bins).map(([bin, to]) => ({ name: `bin ${bin}`, file: normalize(to) })),
    ...Object.entries(exported).flatMap(([key, to]) => {
      const at = file(to)

      return at ? [{ name: key === "." ? name : `${name}/${key.replace(/^\.\//, "")}`, file: at }] : []
    }),
  ]
}

/** The file an import names, among `files`: a relative path tried with each extension, or the package's own name by its entries. */
export const resolved = (from: string, spec: string, files: Set<string>, own: Entry[]): string | undefined => {
  const entry = own.find((it) => it.name === spec)

  if (entry) return files.has(entry.file) ? entry.file : undefined
  if (!spec.startsWith(".")) return undefined

  const base = normalize(join(dirname(from), spec))

  return TRIES.map((end) => base + end).find((path) => files.has(path))
}

/** The code files a text names by a quoted path that is no import: read from the text's directory, else from the root. */
export const runs = (from: string, text: string, files: Set<string>): string[] => {
  const imported = new Set(imports(text))
  const found = new Set<string>()

  for (const it of uncommented(text).matchAll(QUOTED)) {
    const spec = it[2]!
    const to = imported.has(spec) ? undefined : [normalize(join(dirname(from), spec)), normalize(spec)].find((path) => files.has(path))

    if (to && to !== from) found.add(to)
  }

  return [...found]
}

/** Who reaches each file, by either edge: every code text read for its imports and its quoted paths, each resolved among `files`. */
export const graph = (texts: Record<string, string>, files: Set<string>, own: Entry[]): Graph => {
  const it: Graph = { imports: {}, runs: {} }
  const add = (kind: Link, from: string, to: string | undefined) => {
    if (to && to !== from && !(it[kind][to] ??= []).includes(from)) it[kind][to].push(from)
  }

  for (const [from, text] of Object.entries(texts)) {
    for (const spec of imports(text)) add("imports", from, resolved(from, spec, files, own))
    for (const to of runs(from, text, files)) add("runs", from, to)
  }
  for (const list of [...Object.values(it.imports), ...Object.values(it.runs)]) list.sort()

  return it
}

/** Who reaches a file by either edge, each with how. */
export const reachersOf = (file: string, g: Graph): { path: string; by: Link }[] => [
  ...(g.imports[file] ?? []).map((path) => ({ path, by: "imports" as const })),
  ...(g.runs[file] ?? []).filter((path) => !g.imports[file]?.includes(path)).map((path) => ({ path, by: "runs" as const })),
]

/** What a set of touched files reaches through the graph: each file that reaches one at 1, each that reaches one of those at 2, and so on. Touched files are not in it. */
export const reach = (touched: Iterable<string>, g: Graph): Map<string, number> => {
  const start = new Set(touched)
  const far = new Map<string, number>()
  let ring = [...start]

  for (let distance = 1; ring.length > 0; distance += 1) {
    const next: string[] = []

    for (const file of ring) {
      for (const { path } of reachersOf(file, g)) {
        if (start.has(path) || far.has(path)) continue
        far.set(path, distance)
        next.push(path)
      }
    }
    ring = next
  }

  return far
}

/** The specs that reach a file, nearest first. */
export const specsOf = (file: string, g: Graph): string[] =>
  [...reach([file], g)].filter(([path]) => isSpec(path)).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([path]) => path)
