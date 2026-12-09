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

test("syncSkills copies both baba (usage) and baba-author (authorship) skills into .claude/skills/ and .agents/skills/, idempotently, pruning stale files", () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), "baba-sync-")))
  const usage = readFileSync(new URL("../../skill/baba/SKILL.md", import.meta.url), "utf8")
  const author = readFileSync(new URL("../../skill/baba-author/SKILL.md", import.meta.url), "utf8")
  const layouts = readFileSync(new URL("../../skill/baba-author/references/layouts.md", import.meta.url), "utf8")
  const primitives = readFileSync(new URL("../../skill/baba-author/references/primitives.md", import.meta.url), "utf8")
  const surface = readFileSync(new URL("../../skill/baba-author/references/surface.md", import.meta.url), "utf8")

  dirs.push(project)

  // Seed a stale legacy file inside .claude/skills/baba/references to ensure pruning cleans it up.
  mkdirSync(join(project, ".claude/skills/baba/references"), { recursive: true })
  writeFileSync(join(project, ".claude/skills/baba/references/old.md"), "stale")

  const written = syncSkills(project)

  expect(written).toEqual([
    ".claude/skills/baba/SKILL.md",
    ".claude/skills/baba-author/SKILL.md",
    ".claude/skills/baba-author/references/layouts.md",
    ".claude/skills/baba-author/references/primitives.md",
    ".claude/skills/baba-author/references/surface.md",
    ".agents/skills/baba/SKILL.md",
    ".agents/skills/baba-author/SKILL.md",
    ".agents/skills/baba-author/references/layouts.md",
    ".agents/skills/baba-author/references/primitives.md",
    ".agents/skills/baba-author/references/surface.md",
  ])
  expect(SKILL_DIRS).toEqual([".claude/skills/baba", ".claude/skills/baba-author", ".agents/skills/baba", ".agents/skills/baba-author"])
  for (const root of [".claude/skills", ".agents/skills"]) {
    expect(readFileSync(join(project, root, "baba/SKILL.md"), "utf8")).toBe(usage)
    expect(readdirSync(join(project, root, "baba"))).toEqual(["SKILL.md"])
    expect(readFileSync(join(project, root, "baba-author/SKILL.md"), "utf8")).toBe(author)
    expect(readFileSync(join(project, root, "baba-author/references/layouts.md"), "utf8")).toBe(layouts)
    expect(readFileSync(join(project, root, "baba-author/references/primitives.md"), "utf8")).toBe(primitives)
    expect(readFileSync(join(project, root, "baba-author/references/surface.md"), "utf8")).toBe(surface)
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
