// What the highlighter writes becomes lines that can be drawn one by one, with the same text.
import { expect, test } from "bun:test"
import hljs from "../../hud/node_modules/highlight.js/lib/common"
import { coloredLines } from "../../hud/core/colors.ts"
import { nestPaths } from "../../hud/core/file-tree.ts"

test("a comment over two lines keeps its color, and no text is lost", () => {
  const code = 'const a = `x ${b}` // <hi> & "bye"\n/* two\nlines */ type A = number\n'
  const lines = coloredLines(hljs.highlight(code, { language: "typescript" }).value)
  expect(lines.map((l) => l.map((p) => p.text).join("")).join("\n")).toBe(code)
  expect(lines[1]).toEqual([{ text: "/* two", color: "comment" }])
  expect(lines[2]![0]).toEqual({ text: "lines */", color: "comment" })
})

test("paths nest, folders first, and a lonely folder shares its row", () => {
  const tree = nestPaths(["b.ts", "src/deep/a10.ts", "src/deep/a9.ts", "z/one/x", "z/two"], (p) => p)
  expect(tree.map((n) => [n.id, n.title, n.items?.map((i) => i.title)])).toEqual([
    ["src/deep", "src/deep", ["a9.ts", "a10.ts"]],
    ["z", "z", ["one", "two"]],
    ["b.ts", "b.ts", undefined],
  ])
})
