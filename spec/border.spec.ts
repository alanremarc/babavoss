// The border between the framework and a project's surfaces: the package exports only its entries, and nothing a project
// keeps, here .baba/ and the template a new surface starts from, imports the framework by any other path. Any repository
// surface that must reach a framework internal is allow-listed in INTERNALS with why.
import { Glob } from "bun"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { dirname, join, relative, resolve } from "node:path"
import { describe, expect, test } from "bun:test"

const checkout = join(import.meta.dir, "..")

/** What a project may import, each for whom: these and the package's package.json are all the package exports. */
const ENTRIES: Record<string, { target: string; why: string }> = {
  "./core": { target: "./framework/core/index.ts", why: "a surface's source and specs: surfaces, views, actions, stories, serveSurface" },
  "./kit": { target: "./framework/kit/index.ts", why: "a page: the kit's primitives, layouts, cn and the theme" },
  "./ui": { target: "./framework/ui/index.tsx", why: "a page: its tab, its live views, the shell's services, conventions, and mountSurface" },
  "./styles.css": { target: "./framework/kit/styles.css", why: "a page's stylesheet: the kit's design language" },
}

/**
 * The allow-list: the framework's internals this repository's own surfaces may reach, by a relative path into the checkout,
 * and why. It holds here because .baba/'s framework is this checkout; it is not part of what a project may import, and
 * the package does not export it.
 */
const INTERNALS: Record<string, { why: string; files: string[] }> = {}

const exported = (JSON.parse(readFileSync(join(checkout, "package.json"), "utf8")) as { exports: Record<string, string> }).exports
const SPECIFIER = /(?:\bfrom|\bimport)\s*\(?\s*["']([^"'\n]+)["']/g

/** Every module a file imports, by its specifier: an import, an export from, a dynamic import, a stylesheet's @import. */
const imports = (file: string) => [...readFileSync(file, "utf8").matchAll(SPECIFIER)].map((m) => m[1]!)

/** What a project keeps, from the checkout: its skill surfaces under skills/, .agents/skills and .claude/skills. */
const kept = () => {
  const seen = new Set<string>()
  const files: string[] = []

  for (const pattern of ["skills/*/surface/**/*.{ts,tsx,css}", ".agents/skills/*/surface/**/*.{ts,tsx,css}", ".claude/skills/*/surface/**/*.{ts,tsx,css}"]) {
    for (const file of new Glob(pattern).scanSync({ cwd: checkout, dot: true })) {
      if (file.includes("/node_modules/")) continue

      const real = realpathSync(join(checkout, file))

      if (seen.has(real)) continue
      seen.add(real)
      files.push(file)
    }
  }

  return files
}

describe("the border", () => {
  test("the package exports its entries and nothing else", () => {
    expect(
      Object.keys(exported).sort(),
      "package.json's exports are the package's entries. Put what a surface needs into one of them, babavoss/core for its source, babavoss/kit or babavoss/ui for a page, rather than exporting a file; a new entry is the person's decision, written in AGENTS.md and skill/SKILL.md, and in ENTRIES here",
    ).toEqual([...Object.keys(ENTRIES), "./package.json"].sort())
    for (const [entry, target] of Object.entries(exported)) {
      const want = entry === "./package.json" ? "./package.json" : ENTRIES[entry]!.target

      expect(target, `${entry} maps to its expected framework target`).toBe(want)
      expect(existsSync(join(checkout, target)), `${entry} names ${target}, which is not there`).toBe(true)
    }
  })

  test("nothing a project keeps imports the framework outside its entries; this repository's own surfaces reach only the internals allowed", () => {
    const found: string[] = []
    const reached = new Set<string>()

    for (const file of kept()) {
      const skillMatch = /^(?:\.(?:agents|claude)\/)?skills\/([^/]+)\/surface\//.exec(file)
      const surface = skillMatch?.[1]
      const home = file.split("/surface/")[0] + "/surface"

      for (const specifier of imports(join(checkout, file))) {
        if (specifier === "babavoss" || specifier.startsWith("babavoss/")) {
          const entry = `.${specifier.slice("babavoss".length)}`

          if (!(entry in exported))
            found.push(
              `${file} imports ${specifier}, which the package does not export: import from babavoss/core in a surface's source and specs, babavoss/kit and babavoss/ui in a page; what it needs beyond them belongs in the surface's own folder`,
            )
          continue
        }
        if (!specifier.startsWith(".")) continue

        const at = relative(checkout, resolve(dirname(join(checkout, file)), specifier))

        if (at === home || at.startsWith(`${home}/`)) continue
        if (surface && INTERNALS[surface]?.files.some((f) => at === `framework/${f}`)) {
          reached.add(`${surface} ${at}`)
          continue
        }
        found.push(
          `${file} reaches ${at} by a relative path, outside what a project keeps: import the framework by its entries, babavoss/core, babavoss/kit or babavoss/ui; only this repository's own surfaces that show or run an internal reach it, listed with why in INTERNALS in spec/border.spec.ts`,
        )
      }
    }
    expect(found).toEqual([])

    // The allow-list holds only what is reached: an internal no longer used comes off it.
    const listed = Object.entries(INTERNALS).flatMap(([surface, { files }]) => files.map((f) => `${surface} framework/${f}`))

    expect(
      listed.filter((entry) => !reached.has(entry)),
      "INTERNALS in spec/border.spec.ts lists an internal its surface no longer imports: take it off the list",
    ).toEqual([])
  })

  test("knows an import when it sees one", () => {
    const seen = (text: string) => [...text.matchAll(SPECIFIER)].map((m) => m[1])

    expect(seen('import { a } from "babavoss/kit/cn.ts"\nimport type { B } from "x"\nexport { c } from "./c.ts"\nawait import("y")\n@import "z.css";')).toEqual([
      "babavoss/kit/cn.ts",
      "x",
      "./c.ts",
      "y",
      "z.css",
    ])
  })
})
