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

test("syncSkills copies the single baba skill (SKILL.md + references/) into .claude/skills/baba and .agents/skills/baba, idempotently, pruning stale files and legacy baba-author", () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), "baba-sync-")))
  const usage = readFileSync(new URL("../../skill/SKILL.md", import.meta.url), "utf8")
  const author = readFileSync(new URL("../../skill/references/author.md", import.meta.url), "utf8")
  const layouts = readFileSync(new URL("../../skill/references/layouts.md", import.meta.url), "utf8")
  const primitives = readFileSync(new URL("../../skill/references/primitives.md", import.meta.url), "utf8")
  const surface = readFileSync(new URL("../../skill/references/surface.md", import.meta.url), "utf8")

  dirs.push(project)

  // Seed a stale file and a legacy baba-author folder to verify pruning cleans both up.
  mkdirSync(join(project, ".claude/skills/baba/references"), { recursive: true })
  writeFileSync(join(project, ".claude/skills/baba/references/old.md"), "stale")
  mkdirSync(join(project, ".claude/skills/baba-author"), { recursive: true })
  writeFileSync(join(project, ".claude/skills/baba-author/SKILL.md"), "---\nname: baba-author\n---\n")

  const written = syncSkills(project)

  expect(written).toEqual([
    ".claude/skills/baba/SKILL.md",
    ".claude/skills/baba/references/author.md",
    ".claude/skills/baba/references/layouts.md",
    ".claude/skills/baba/references/primitives.md",
    ".claude/skills/baba/references/surface.md",
    ".agents/skills/baba/SKILL.md",
    ".agents/skills/baba/references/author.md",
    ".agents/skills/baba/references/layouts.md",
    ".agents/skills/baba/references/primitives.md",
    ".agents/skills/baba/references/surface.md",
  ])
  expect(SKILL_DIRS).toEqual([".claude/skills/baba", ".agents/skills/baba"])
  expect(existsSync(join(project, ".claude/skills/baba-author"))).toBe(false)
  for (const root of [".claude/skills", ".agents/skills"]) {
    expect(readFileSync(join(project, root, "baba/SKILL.md"), "utf8")).toBe(usage)
    expect(readdirSync(join(project, root, "baba")).sort()).toEqual(["SKILL.md", "references"])
    expect(readFileSync(join(project, root, "baba/references/author.md"), "utf8")).toBe(author)
    expect(readFileSync(join(project, root, "baba/references/layouts.md"), "utf8")).toBe(layouts)
    expect(readFileSync(join(project, root, "baba/references/primitives.md"), "utf8")).toBe(primitives)
    expect(readFileSync(join(project, root, "baba/references/surface.md"), "utf8")).toBe(surface)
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
