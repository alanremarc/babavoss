// The rows of one file's diff: a removed line's twin has its changed tokens marked, a mark nests around the highlight's
// tags, a hunk's head opens to the lines it skipped, a long line's height is the lines it wraps to, a path names a line,
// and a path escaped into a route reads back as itself.
import { expect, test } from "bun:test"
import type { Line } from "../src/git.ts"
import { atLine, decoded, differ, escaped, marked, rowsOf, wrapped } from "../ui/rows.ts"

test("a one-token change marks that token alone in both lines; two lines unlike each other mark nothing", () => {
  expect(differ("const port = 8677", "const port = 8678")).toEqual({ was: [[13, 17]], now: [[13, 17]] })
  expect(differ("import a from b", "}")).toBeUndefined()
})

test("a mark closes and opens again around each tag it crosses, and an entity is one character", () => {
  expect(marked('<span class="n">8677</span> &lt;', [[0, 6]])).toBe('<span class="n"><mark>8677</mark></span><mark> &lt;</mark>')
  expect(marked("plain", [])).toBe("plain")
})

test("a hunk's head says how many lines it skips, and opened shows them in its place, numbered on both sides", () => {
  const lines: Line[] = [
    { k: "@", a: 1, b: 1, t: "" },
    { k: "-", a: 1, b: 0, t: "let one = 1" },
    { k: "+", a: 0, b: 1, t: "let One = 1" },
    { k: "@", a: 5, b: 5, t: "" },
    { k: " ", a: 5, b: 5, t: "five" },
  ]
  const text = { before: ["one", "two", "three", "four", "five"], after: ["One", "two", "three", "four", "five"] }

  expect(rowsOf(lines, text, new Set()).map((row) => [row.k, row.skips])).toEqual([["@", 0], ["-", undefined], ["+", undefined], ["@", 3], [" ", undefined]])
  expect(rowsOf(lines, text, new Set([1])).slice(3).map((row) => [row.a, row.b, row.t, row.hunk])).toEqual([
    [2, 2, "two", 1],
    [3, 3, "three", undefined],
    [4, 4, "four", undefined],
    [5, 5, "five", undefined],
  ])
  expect(rowsOf(lines, text, new Set())[1]!.marks).toEqual([[4, 7]])
})

test("a line takes as many screen lines as it wraps to", () => {
  expect(wrapped("", 100)).toBe(1)
  expect(wrapped("x".repeat(160), 100)).toBe(2)
})

test("a path ending in a colon and a number names that line of the file; any other path names no line", () => {
  expect(atLine("docs/DESIGN.md:22")).toEqual({ path: "docs/DESIGN.md", line: 22 })
  expect(atLine("docs/DESIGN.md%3A22")).toEqual({ path: "docs/DESIGN.md", line: 22 })
  expect(atLine("docs/DESIGN.md")).toEqual({ path: "docs/DESIGN.md", line: 0 })
  expect(atLine("a:b/c.ts")).toEqual({ path: "a:b/c.ts", line: 0 })
})

test("a path escaped into a route reads back as itself, at its line where one is said, whatever escapes its name holds", () => {
  const back = (route: string) => atLine(decoded(route.split("/").filter(Boolean).slice(1)))

  for (const path of ["pct%20x/100%.ts", "docs/a b.md", "notes/café.md", "50%.md", "%41"]) {
    expect(back(escaped(`/open/${path}`))).toEqual({ path, line: 0 })
    expect(back(escaped(`/open/${path}:12`))).toEqual({ path, line: 12 })
  }
  expect(back("/open/50%.md")).toEqual({ path: "50%.md", line: 0 })
})
