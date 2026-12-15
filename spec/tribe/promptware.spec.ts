// Edit Mode's Promptware view: a skill's SKILL.md then references/*.md, read only from inside the skill, and frontmatter shown as facts.
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "bun:test"
import { promptware } from "../../framework/tribe/src/promptware.ts"
import { fronted } from "../../framework/tribe/ui/edit/promptware.tsx"

describe("a skill's promptware", () => {
  const outside = mkdtempSync(join(tmpdir(), "promptware-out-"))
  const skill = mkdtempSync(join(tmpdir(), "promptware-skill-"))

  writeFileSync(join(outside, "secret.md"), "not the skill's\n")
  writeFileSync(join(skill, "SKILL.md"), "---\nname: notes\n---\n# Notes\n")
  mkdirSync(join(skill, "references"))
  writeFileSync(join(skill, "references", "zeta.md"), "z\n")
  writeFileSync(join(skill, "references", "alpha.md"), "a\nb")
  writeFileSync(join(skill, "references", "data.json"), "{}")
  symlinkSync(join(outside, "secret.md"), join(skill, "references", "leak.md"))

  it("reads SKILL.md first, then the references alphabetically, each with its lines", () => {
    expect(promptware(skill)).toEqual([
      { path: "SKILL.md", text: "---\nname: notes\n---\n# Notes\n", lines: 4 },
      { path: "references/alpha.md", text: "a\nb", lines: 2 },
      { path: "references/zeta.md", text: "z\n", lines: 1 },
    ])
  })

  it("never follows a link out of the skill, and reads nothing where there is no skill", () => {
    expect(promptware(skill).map((f) => f.path)).not.toContain("references/leak.md")
    expect(promptware(join(skill, "gone"))).toEqual([])
  })

  it("shows frontmatter as facts above the body", () => {
    expect(fronted('---\nname: notes\ndescription: "Use when x"\n---\n# Notes\n')).toEqual({
      facts: [
        ["name", "notes"],
        ["description", "Use when x"],
      ],
      body: "# Notes\n",
    })
    expect(fronted("# Plain\n")).toEqual({ facts: [], body: "# Plain\n" })
  })
})
