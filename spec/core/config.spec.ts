// The optional configuration of a .baba/ (title and dev mode) and skill syncing into .claude/skills/baba and .agents/skills/baba.
import { afterEach, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { checkConfig, config, titleOf } from "../../framework/core/config.ts"
import { SKILL_DIRS, syncSkills } from "../../framework/core/provision.ts"

const dirs: string[] = []

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

test("the root's title is the configuration's, else the project directory's name; invalid title or dev is refused", () => {
  expect(titleOf(config({ title: " Billing desk " }), "/work/billing/.baba")).toBe("Billing desk")
  expect(titleOf({}, "/work/billing/.baba")).toBe("billing")
  expect(titleOf(config({ title: "  " }), "/work/billing/.baba")).toBe("billing")
  expect(() => checkConfig(config({ title: "Billing desk", dev: true }))).not.toThrow()
  expect(() => checkConfig({ title: " " })).toThrow("title is a few words")
  expect(() => checkConfig({ title: 3 } as never)).toThrow("title is a few words")
  expect(() => checkConfig({ dev: "yes" } as never)).toThrow("dev is true or false")
})

test("syncSkills copies skill files to both .claude/skills/baba and .agents/skills/baba, idempotently, without touching non-baba skills", () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), "baba-sync-")))
  const words = readFileSync(new URL("../../skill/SKILL.md", import.meta.url), "utf8")
  const building = readFileSync(new URL("../../skill/references/building.md", import.meta.url), "utf8")
  const ui = readFileSync(new URL("../../skill/references/ui.md", import.meta.url), "utf8")

  dirs.push(project)

  const written = syncSkills(project)

  expect(written).toEqual([
    ".claude/skills/baba/SKILL.md",
    ".claude/skills/baba/references/building.md",
    ".claude/skills/baba/references/ui.md",
    ".agents/skills/baba/SKILL.md",
    ".agents/skills/baba/references/building.md",
    ".agents/skills/baba/references/ui.md",
  ])
  for (const dir of SKILL_DIRS) {
    expect(readFileSync(join(project, dir, "SKILL.md"), "utf8")).toBe(words)
    expect(readFileSync(join(project, dir, "references/building.md"), "utf8")).toBe(building)
    expect(readFileSync(join(project, dir, "references/ui.md"), "utf8")).toBe(ui)
    expect(readdirSync(join(project, dir)).sort()).toEqual(["SKILL.md", "references"])
  }
  expect(existsSync(join(project, ".claude/settings.json"))).toBe(false)
  expect(existsSync(join(project, ".codex/hooks.json"))).toBe(false)
  expect(existsSync(join(project, ".agents/hooks.json"))).toBe(false)
  expect(syncSkills(project)).toEqual([])

  // Refuses to overwrite a non-baba skill folder.
  const other = realpathSync(mkdtempSync(join(tmpdir(), "baba-other-")))

  dirs.push(other)
  mkdirSync(join(other, ".claude/skills/baba"), { recursive: true })
  writeFileSync(join(other, ".claude/skills/baba/SKILL.md"), "---\nname: other\ndescription: mine\n---\n")
  expect(() => syncSkills(other)).toThrow("is not baba's")
})
