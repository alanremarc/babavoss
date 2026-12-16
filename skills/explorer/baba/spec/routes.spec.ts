// The page's routes to a file: a path names a line, a path escaped into a route reads back as itself, and every place
// the page opens a file goes through `opening`, so none can lose the escape alone.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "bun:test"
import { atLine, decoded, escaped, opening } from "../ui/routes.ts"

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
    expect(back(opening(path))).toEqual({ path, line: 0 })
    expect(back(opening(path, 12))).toEqual({ path, line: 12 })
    expect(back(opening(path, "12"))).toEqual({ path, line: 12 })
  }
  expect(opening("pct%20x/100%.ts", 3)).toBe("/open/pct%2520x/100%25.ts%3A3")
  expect(back("/open/50%.md")).toEqual({ path: "50%.md", line: 0 })
})

test("the page opens a file only by opening: from the tree and a tab, on a tab's close, from a kept piece, and from a piece's line", () => {
  const ui = join(import.meta.dir, "../ui")
  const code = (file: string) =>
    readFileSync(join(ui, file), "utf8")
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
      .join("\n")
  const calls = (file: string) => code(file).match(/\bopening\(/g)?.length ?? 0

  // index.tsx: the tree's and a tab's open, and a closed tab's neighbour; memory.tsx: a kept piece; reader.tsx: the file's
  // own view and a piece's line.
  expect({ index: calls("index.tsx"), memory: calls("memory.tsx"), reader: calls("reader.tsx") }).toEqual({ index: 2, memory: 1, reader: 2 })
  // No page goes to an `/open/` route it built itself, raw or escaped by hand.
  for (const file of ["index.tsx", "memory.tsx", "reader.tsx", "tree.tsx", "map.tsx", "session.ts"]) {
    expect(code(file).split("\n").filter((line) => /(navigate|useLive)\b.*\/open\//.test(line) || /navigate\(.*piece\.at/.test(line))).toEqual([])
  }
})
