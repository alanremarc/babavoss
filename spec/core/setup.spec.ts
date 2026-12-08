// How a harness is set up in a project (framework/core/harness/setup.ts): skill-only provisioning, atomic file writes
// with backups for Codex's config.toml, idempotent re-runs, and clean withdrawal that leaves the person's own files untouched.
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { ADAPTERS, antigravity, codex } from "../../framework/core/harness/index.ts"
import { BACKUPS, backup, replace, Unsafe } from "../../framework/core/harness/setup.ts"

let project: string
let file: string

beforeEach(() => {
  project = realpathSync(mkdtempSync(join(tmpdir(), "setup-")))
  file = join(project, ".codex/config.toml")
  mkdirSync(dirname(file), { recursive: true })
})
afterEach(() => {
  if (existsSync(dirname(file))) chmodSync(dirname(file), 0o755)
  rmSync(project, { recursive: true, force: true })
})

const text = () => readFileSync(file, "utf8")
const backups = () => (existsSync(join(project, BACKUPS)) ? readdirSync(join(project, BACKUPS)).sort() : [])
const beside = () => readdirSync(dirname(file))

describe("replace and backup write safely in place", () => {
  const at = (second: number) => new Date(Date.UTC(2026, 10, 18, 12, 0, second))

  test("what is written is checked before it takes the file's place; a failing check leaves the file untouched", () => {
    writeFileSync(file, 'model = "o3"\n')
    expect(() =>
      replace(project, file, "not what was meant", () => {
        throw new Error("not valid")
      })
    ).toThrow("not valid")
    expect(text()).toBe('model = "o3"\n')
    expect(beside()).toEqual(["config.toml"])
  })

  test("every change is preceded by a copy preserving mode, with bounded retention per file", () => {
    writeFileSync(file, 'model = "o3"\n')
    chmodSync(file, 0o600)

    const other = join(project, ".other/file.txt")

    mkdirSync(dirname(other))
    writeFileSync(other, "keep\n")

    const others = backup(project, other, at(0))
    const first = backup(project, file, at(1))

    expect(first).toBe(".baba/.state/backups/.codex__config.toml.20261118T120001Z")
    expect(statSync(join(project, first)).mode & 0o777).toBe(0o600)
    expect(backup(project, file, at(1))).toBe(".baba/.state/backups/.codex__config.toml.20261118T120001Z.1")
    for (let second = 2; second < 20; second++) backup(project, file, at(second))

    const kept = backups().filter((name) => name.startsWith(".codex__"))

    expect(kept).toHaveLength(10)
    expect(kept.at(-1)).toBe(".codex__config.toml.20261118T120019Z")
    expect(kept).not.toContain(".codex__config.toml.20261118T120001Z")
    expect(existsSync(join(project, others))).toBe(true)
  })

  test("a symlink is written through while staying a symlink; a directory in place throws Unsafe", () => {
    const real = join(project, "real-config.toml")

    writeFileSync(real, 'model = "o3"\n')
    symlinkSync(real, file)
    replace(project, file, 'model = "o4"\n')
    expect(lstatSync(file).isSymbolicLink()).toBe(true)
    expect(readFileSync(real, "utf8")).toBe('model = "o4"\n')
    rmSync(file)
    mkdirSync(file)
    expect(() => replace(project, file, "x\n")).toThrow(Unsafe)
    expect(lstatSync(file).isDirectory()).toBe(true)
  })
})

describe("skill-only adapter provisioning", () => {
  const SKILLS = {
    claude: ".claude/skills/baba",
    codex: ".agents/skills/baba",
    antigravity: ".agents/skills/baba",
  }
  const words = readFileSync(new URL("../../skill/SKILL.md", import.meta.url), "utf8")
  const building = readFileSync(new URL("../../skill/references/building.md", import.meta.url), "utf8")

  for (const adapter of ADAPTERS) {
    const skill = SKILLS[adapter.name as keyof typeof SKILLS]

    test(`${adapter.name}: installs skill files only (zero hook files), idempotent, and withdraws cleanly`, () => {
      const set = adapter.provision(project, adapter.defaults)

      expect(set.paths).toEqual([`${skill}/SKILL.md`, `${skill}/references/building.md`])
      expect(readFileSync(join(project, skill, "SKILL.md"), "utf8")).toBe(words)
      expect(readFileSync(join(project, skill, "references/building.md"), "utf8")).toBe(building)
      expect(readdirSync(join(project, skill)).sort()).toEqual(["SKILL.md", "references"])
      expect(existsSync(join(project, ".claude/settings.json"))).toBe(false)
      expect(existsSync(join(project, ".codex/hooks.json"))).toBe(false)
      expect(existsSync(join(project, ".agents/hooks.json"))).toBe(false)
      // Idempotent on second run.
      expect(adapter.provision(project, adapter.defaults).paths).toEqual([])

      // A personal note beside the skill stays when baba's skill goes.
      writeFileSync(join(project, skill, "notes.md"), "mine\n")
      expect(adapter.withdraw(project).paths).toEqual([`${skill}/SKILL.md`, `${skill}/references/building.md`])
      expect(readdirSync(join(project, skill))).toEqual(["notes.md"])
      expect(adapter.withdraw(project).paths).toEqual([])
    })

    test(`${adapter.name}: refuses to overwrite a non-baba skill folder`, () => {
      mkdirSync(join(project, skill), { recursive: true })
      writeFileSync(join(project, skill, "SKILL.md"), "---\nname: other\ndescription: mine\n---\n")
      expect(() => adapter.provision(project, adapter.defaults)).toThrow("is not baba's")
      expect(adapter.withdraw(project).paths).toEqual([])
      expect(readdirSync(join(project, skill))).toEqual(["SKILL.md"])
    })
  }

  test("antigravity withdraw with keep.skill preserves shared .agents/skills/baba", () => {
    antigravity.provision(project, antigravity.defaults)
    expect(antigravity.withdraw(project, { skill: true }).paths).toEqual([])
    expect(existsSync(join(project, ".agents/skills/baba/SKILL.md"))).toBe(true)
    expect(existsSync(join(project, ".agents/skills/baba/references/building.md"))).toBe(true)
    expect(antigravity.withdraw(project).paths).toEqual([".agents/skills/baba/SKILL.md", ".agents/skills/baba/references/building.md"])
    expect(existsSync(join(project, ".agents"))).toBe(false)
  })

  test("Codex config.toml network option backs up before editing and rejects invalid TOML", () => {
    const toml = join(project, ".codex/config.toml")

    writeFileSync(toml, 'model = "o3"\n')

    const set = codex.provision(project, { ...codex.defaults, network: true })

    expect(set.said).toContain(`.codex/config.toml as it was is kept at ${BACKUPS}/.codex__config.toml.`)
    expect(Bun.TOML.parse(readFileSync(toml, "utf8"))).toEqual({ model: "o3", sandbox_workspace_write: { network_access: true } })
    codex.provision(project, codex.defaults)
    expect(readFileSync(toml, "utf8")).toBe('model = "o3"\n')
    writeFileSync(toml, 'model = "o3\n')
    expect(() => codex.provision(project, { ...codex.defaults, network: true })).toThrow()
    expect(readFileSync(toml, "utf8")).toBe('model = "o3\n')
    expect(readdirSync(dirname(toml)).filter((name) => name.includes(".tmp"))).toEqual([])
  })
})
