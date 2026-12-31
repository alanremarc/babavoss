// Spec for the dependency direction in hud: contracts, then core, then adapters and ui, then views

import { expect, test } from "bun:test"
import { Glob } from "bun"
import { dirname, relative, resolve } from "node:path"
import ts from "typescript"

const repo = resolve(import.meta.dir, "../..")
const hud = resolve(repo, "hud")

/** What each folder of hud may import, besides itself. A file directly in hud is the entry or the framework. */
const allowed: Readonly<Record<string, readonly string[]>> = {
  contracts: [],
  core: ["contracts"],
  adapters: ["contracts", "core"],
  ui: ["contracts", "core"],
  views: ["contracts", "core", "adapters", "ui"],
  "(root)": ["contracts", "core", "adapters", "ui", "views"],
  babas: ["contracts", "core", "adapters", "ui", "views", "(root)"],
}

/**
 * The imports that break the direction today, as "file -> file", each with what it is.
 * A new one fails the spec, and so does a line here that no import needs any more.
 */
const known: Readonly<Record<string, string>> = {}

/** The folder of hud a file stands in, from its path under hud. */
function folderOf(path: string): string {
  if (path.startsWith("..")) return "(outside)"
  return path.includes("/") ? path.slice(0, path.indexOf("/")) : "(root)"
}

/** The rule an import breaks, or undefined when the direction allows it. */
function broken(from: string, to: string): string | undefined {
  const may = allowed[from]
  if (may === undefined) return `hud/${from} stands in no ring of AGENTS.md`
  if (to === from || may.includes(to)) return undefined
  if (to === "(outside)") return "hud imports nothing of the repository outside hud"
  if ((from === "adapters" && to === "ui") || (from === "ui" && to === "adapters"))
    return "adapters and ui stand side by side and never import each other"
  const list = may.length === 0 ? "nothing else of hud" : `${may.join(", ")} only`
  return `${from === "(root)" ? "the entry and the framework" : from} may import ${list}`
}

/** The files of the repository that the paths of tsconfig.json give a name, such as `voss`. */
async function aliases(): Promise<ReadonlyMap<string, string>> {
  const config = ts.parseConfigFileTextToJson("tsconfig.json", await Bun.file(resolve(repo, "tsconfig.json")).text())
  const paths: Record<string, readonly string[]> = config.config?.compilerOptions?.paths ?? {}
  return new Map(Object.entries(paths).flatMap(([name, [file]]) => (file ? [[name, resolve(repo, file)]] : [])))
}

/** Every import of a source file in hud that leads to another file of the repository. */
async function imports(): Promise<readonly { from: string; to: string }[]> {
  const named = await aliases()
  const found: { from: string; to: string }[] = []
  for await (const from of new Glob("**/*.{ts,tsx}").scan({ cwd: hud })) {
    if (from.split("/").some((part) => part === "dist" || part === "node_modules")) continue
    const source = await Bun.file(resolve(hud, from)).text()
    for (const { fileName } of ts.preProcessFile(source, true, true).importedFiles) {
      const target = fileName.startsWith(".") ? resolve(hud, dirname(from), fileName) : named.get(fileName)
      if (target !== undefined && /\.tsx?$/.test(target)) found.push({ from, to: relative(hud, target) })
    }
  }
  return found
}

test("hud imports inward only: contracts, core, adapters and ui, views", async () => {
  const all = await imports()
  expect(all.length).toBeGreaterThan(100)
  const failures: string[] = []
  const seen = new Set<string>()
  for (const { from, to } of all) {
    const rule = broken(folderOf(from), folderOf(to))
    if (rule === undefined) continue
    const key = `hud/${from} -> ${relative(repo, resolve(hud, to))}`
    if (key in known) seen.add(key)
    else failures.push(`hud/${from} imports ${relative(repo, resolve(hud, to))}: ${rule}`)
  }
  for (const key of Object.keys(known))
    if (!seen.has(key)) failures.push(`${key}: listed as a known exception, but the import is gone; remove the line`)
  expect(failures.sort()).toEqual([])
})

test("the direction says which folder may import which", () => {
  expect(broken("contracts", "contracts")).toBeUndefined()
  expect(broken("contracts", "core")).toBe("contracts may import nothing else of hud")
  expect(broken("core", "contracts")).toBeUndefined()
  expect(broken("core", "ui")).toBe("core may import contracts only")
  expect(broken("adapters", "ui")).toBe("adapters and ui stand side by side and never import each other")
  expect(broken("ui", "views")).toBe("ui may import contracts, core only")
  expect(broken("views", "adapters")).toBeUndefined()
  expect(broken("views", "(root)")).toBe("views may import contracts, core, adapters, ui only")
  expect(broken("(root)", "babas")).toBe(
    "the entry and the framework may import contracts, core, adapters, ui, views only"
  )
  expect(broken("babas", "(root)")).toBeUndefined()
  expect(broken("ui", "(outside)")).toBe("hud imports nothing of the repository outside hud")
  expect(broken("other", "core")).toBe("hud/other stands in no ring of AGENTS.md")
})
