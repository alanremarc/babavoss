// A headless observation uses the same filters and address as the open reader.
import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

type Observation = (
  frame: Record<string, string>,
  source: unknown
) => { title: string; attention: { key: string; url: string }[] }

const script = readFileSync(resolve(import.meta.dir, "../../examples/repository/babas/promptware/baba.js"), "utf8")
const observe: Observation = Function(script + "\nreturn observe")()
const files = { "AGENTS.md": "Rules\n\nNever guess", "skills/voss/SKILL.md": "Open a view" }

test("a pinned line reports its text and asks for attention once it is gone", () => {
  expect(observe({ file: "AGENTS.md", line: "3" }, files)).toEqual({
    title: "AGENTS.md · 3 · Never guess",
    attention: [],
  })
  expect(observe({ file: "AGENTS.md", line: "9" }, files).attention).toMatchObject([
    { key: "line", url: "./promptware?file=AGENTS.md" },
  ])
  expect(observe({ file: "gone.md" }, files).attention).toMatchObject([{ key: "missing" }])
})

test("a pinned search counts the documents that still match", () => {
  expect(observe({ q: "never" }, files).title).toStartWith("1 ")
  expect(observe({ type: "SKILL.md" }, files).title).toStartWith("1 ")
  expect(observe({ q: "absent" }, files)).toMatchObject({ attention: [] })
})
