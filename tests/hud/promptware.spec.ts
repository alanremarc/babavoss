// Confirm that rendered Markdown, file references and source addresses agree.
import { expect, test } from "bun:test"
import { destination, documentIndex, library } from "../../examples/repository/babas/promptware/document.ts"

const path = "skills/guide/SKILL.md"
const ref = "skills/guide/references/writing guide.md"
const files = {
  [path]: [
    "---",
    "description: >-",
    "  Follow this guide",
    "  to write.",
    "---",
    "# Guide",
    "~~~",
    "# Example",
    "[Ignore](bad.md)",
    "~~~",
    "## **Writing** tips",
    "[See](references/writing%20guide.md#start)",
    "[Again](references/writing%20guide.md)",
  ].join("\r\n"),
  [ref]: "# Start",
  "skills/guide/bad.md": "",
}

test("front matter and fenced examples preserve original heading positions", () => {
  const { headings, markdown, description } = documentIndex(files[path])
  expect(headings.map(({ line, title }) => [line, title])).toEqual([
    [6, "Guide"],
    [11, "Writing tips"],
  ])
  expect(markdown.split(/\r?\n/)[5]).toBe("# Guide")
  expect(description).toBe("Follow this guide to write.")
  expect(destination(files, path, "references/writing%20guide.md#start")).toBe(ref)
})

test("only tracked local Markdown destinations participate in navigation", () => {
  for (const href of [
    "https://example.com/",
    "//example.com/",
    "javascript:void(0)",
    "missing.md",
    "%FE",
    "../other.md",
  ]) {
    expect(destination(files, path, href)).toBeUndefined()
  }
  expect(destination(files, ref, "../SKILL.md")).toBe(path)
})

test("the nearest skill owns both local instructions and references without a link from its root", () => {
  const docs = library({
    ...files,
    "AGENTS.md": "# Root",
    "skills/guide/AGENTS.md": "# Developer",
    "skills/guide/extra/SKILL.md": "# Extra",
    "skills/guide/extra/references/faq.md": "# FAQ",
    "examples/archive/references/help.md": "# Help",
  })
  const entry = (file: string) => docs.find((doc) => doc.path === file)
  expect(entry("AGENTS.md")).toMatchObject({ title: "Project instructions", type: "AGENTS.md" })
  expect(entry(path)).toMatchObject({ title: "guide", owner: path, type: "SKILL.md" })
  expect(entry(ref)).toMatchObject({ label: "guide / Start", owner: path, type: "ref" })
  expect(entry("skills/guide/AGENTS.md")).toMatchObject({ label: "guide / Instructions", owner: path })
  expect(entry("skills/guide/extra/references/faq.md")?.owner).toBe("skills/guide/extra/SKILL.md")
  expect(entry("examples/archive/references/help.md")?.owner).toBeUndefined()
})

test("skills with the same name keep their references separate", () => {
  const docs = library({ ...files, "examples/guide/SKILL.md": "# Other", "examples/guide/a.md": "# Start" })
  expect(docs.filter((d) => d.title === "Start").map((d) => d.label)).toEqual([
    "examples/guide / Start",
    "skills/guide / Start",
  ])
})
