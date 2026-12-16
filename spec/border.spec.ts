// The border between the framework and a project's babas: the package exports only its entries, and nothing a project
// keeps, here .baba/ and the template a new baba starts from, imports the framework by any other path. The rule is
// borderCrossings, which Edit Mode's health shows for any baba. Any repository baba that must reach a framework internal
// is allow-listed in INTERNALS with why.
import { Glob } from "bun"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, test } from "bun:test"
import { borderCrossings, specifiers } from "../host/shell/src/health.ts"

const checkout = join(import.meta.dir, "..")

/** What a project may import, each for whom: these and the package's package.json are all the package exports. */
const ENTRIES: Record<string, { target: string; why: string }> = {
  "./core": { target: "./core/index.ts", why: "a baba's source and specs: babas, views, actions, stories, serveBaba" },
  "./ui": { target: "./ui/index.tsx", why: "a page: the kit's primitives and layouts, its tab, its live views, the shell's services, conventions, and mountBaba" },
  "./styles.css": { target: "./ui/kit/styles.css", why: "a page's stylesheet: the kit's design language" },
}

/**
 * The allow-list: the framework's internals this repository's own babas may reach, by a relative path into the checkout,
 * and why. It holds here because .baba/'s framework is this checkout; it is not part of what a project may import, and
 * the package does not export it.
 */
const INTERNALS: Record<string, { why: string; files: string[] }> = {}

const exported = (JSON.parse(readFileSync(join(checkout, "package.json"), "utf8")) as { exports: Record<string, string> }).exports

/** What a project keeps, from the checkout: the babas of its skills under skill/, skills/, .agents/skills and .claude/skills. */
const kept = () => {
  const seen = new Set<string>()
  const babas: string[] = []

  for (const pattern of ["skill/baba/package.json", "skills/*/baba/package.json", ".agents/skills/*/baba/package.json", ".claude/skills/*/baba/package.json"]) {
    for (const file of new Glob(pattern).scanSync({ cwd: checkout, dot: true, followSymlinks: true })) {
      const real = realpathSync(join(checkout, file, ".."))

      if (seen.has(real)) continue
      seen.add(real)
      babas.push(real)
    }
  }

  return babas
}

describe("the border", () => {
  test("the package exports its entries and nothing else", () => {
    expect(
      Object.keys(exported).sort(),
      "package.json's exports are the package's entries. Put what a baba needs into one of them, babavoss/core for its source, babavoss/ui for a page, rather than exporting a file; a new entry is the person's decision, written in AGENTS.md and skill/SKILL.md, and in ENTRIES here",
    ).toEqual([...Object.keys(ENTRIES), "./package.json"].sort())
    for (const [entry, target] of Object.entries(exported)) {
      const want = entry === "./package.json" ? "./package.json" : ENTRIES[entry]!.target

      expect(target, `${entry} maps to its expected framework target`).toBe(want)
      expect(existsSync(join(checkout, target)), `${entry} names ${target}, which is not there`).toBe(true)
    }
  })

  test("nothing a project keeps imports the framework outside its entries; this repository's own babas reach only the internals allowed", () => {
    const found: string[] = []
    const reached = new Set<string>()

    for (const babaDir of kept()) {
      const home = relative(checkout, babaDir)
      const baba = /^skills\/([^/]+)\/baba$/.exec(home)?.[1]

      for (const { file, line, specifier, outside } of borderCrossings(babaDir)) {
        const at = outside && relative(checkout, outside)

        if (!at) {
          found.push(
            `${home}/${file}:${line} imports ${specifier}, which the package does not export: import from babavoss/core in a baba's source and specs, babavoss/ui in a page; what it needs beyond them belongs in the baba's own folder`,
          )
          continue
        }
        if (baba && INTERNALS[baba]?.files.some((f) => at === f)) {
          reached.add(`${baba} ${at}`)
          continue
        }
        found.push(
          `${home}/${file}:${line} reaches ${at} by a relative path, outside what a project keeps: import the framework by its entries, babavoss/core or babavoss/ui; only this repository's own babas that show or run an internal reach it, listed with why in INTERNALS in spec/border.spec.ts`,
        )
      }
    }
    expect(kept().length, "the repository's babas are found").toBeGreaterThan(3)
    expect(found).toEqual([])

    // The allow-list holds only what is reached: an internal no longer used comes off it.
    const listed = Object.entries(INTERNALS).flatMap(([baba, { files }]) => files.map((f) => `${baba} ${f}`))

    expect(
      listed.filter((entry) => !reached.has(entry)),
      "INTERNALS in spec/border.spec.ts lists an internal its baba no longer imports: take it off the list",
    ).toEqual([])
  })

  test("knows an import when it sees one", () => {
    const seen = (text: string) => specifiers(text).map((s) => s.specifier)

    expect(seen('import { a } from "babavoss/ui/cn.ts"\nimport type { B } from "x"\nexport { c } from "./c.ts"\nawait import("y")\n@import "z.css";')).toEqual([
      "babavoss/ui/cn.ts",
      "x",
      "./c.ts",
      "y",
      "z.css",
    ])
  })
})
