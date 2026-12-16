// Skill-native project discovery, standalone baba package resolution, ad-hoc path mounting, and remote refusal.
import { Glob } from "bun"
import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  discoverSkillBabas,
  findProject,
  loadProject,
  PACKAGE_SKILL,
  parseServeCommand,
  resolveAdhocBaba,
  resolveBabaPackage,
} from "../../../host/runtime/manifest.ts"

const dirs: string[] = []
const makeDir = (prefix: string) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))

  dirs.push(dir)

  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

test("parseServeCommand rewrites leading bun to process.execPath and preserves arguments including quoted flag values", () => {
  expect(parseServeCommand("bun src/serve.ts --flag")).toEqual([process.execPath, "src/serve.ts", "--flag"])
  expect(parseServeCommand('bun src/serve.ts --flag="a b" \'my path\'')).toEqual([process.execPath, "src/serve.ts", "--flag=a b", "my path"])
  expect(parseServeCommand(["bun", "run", "serve"])).toEqual([process.execPath, "run", "serve"])
  expect(parseServeCommand("node dist/serve.js")).toEqual(["node", "dist/serve.js"])
})

test("resolveBabaPackage reads package.json baba metadata and rejects missing or remote paths", () => {
  const project = makeDir("baba-pkg-")
  const localPkg = join(project, "my-baba")

  mkdirSync(join(localPkg, "src"), { recursive: true })
  mkdirSync(join(localPkg, "ui"), { recursive: true })
  writeFileSync(
    join(localPkg, "package.json"),
    JSON.stringify({
      name: "@proj/notes",
      baba: { description: "Project notes. Use when taking notes.", icon: "file-text", serve: "bun src/serve.ts" },
    })
  )
  writeFileSync(join(localPkg, "src/serve.ts"), "// serve")
  writeFileSync(join(localPkg, "ui/index.tsx"), "// ui")

  const ok = resolveBabaPackage("notes", "./my-baba", project)

  expect(ok).toMatchObject({
    name: "notes",
    dir: localPkg,
    description: "Project notes. Use when taking notes.",
    icon: "file-text",
    serve: [process.execPath, "src/serve.ts"],
    uiDir: join(localPkg, "ui"),
  })
  expect(ok.broken).toBeUndefined()
  expect(resolveBabaPackage("missing", "./does-not-exist", project).broken).toContain("baba directory not found")
  expect(resolveBabaPackage("remote", "github:org/baba#v1", project).broken).toContain("not supported")
})

test("findProject and loadProject work with skill directories, .git roots, or zero config", async () => {
  const emptyHome = makeDir("baba-empty-home-")
  const repo = makeDir("baba-repo-")
  const nested = join(repo, "apps/web")

  mkdirSync(join(repo, ".git"), { recursive: true })
  mkdirSync(nested, { recursive: true })

  expect(findProject(nested, emptyHome)).toEqual({ root: repo })

  const proj1 = await loadProject(nested, emptyHome)

  expect(proj1).toMatchObject({ root: repo })
  expect(proj1.babas.map((s) => s.name)).toEqual(["babavoss"])

  const bare = makeDir("baba-bare-")
  const proj2 = await loadProject(bare, emptyHome)

  expect(proj2.root).toBe(bare)
  expect(proj2.babas.map((s) => s.name)).toEqual(["babavoss"])
})

test("discoverSkillBabas scans project and global skill roots with project overriding global and SKILL.md fallback", async () => {
  const project = makeDir("baba-skill-proj-")
  const home = makeDir("baba-skill-home-")

  const projCanvas = join(project, ".agents/skills/canvas")

  mkdirSync(join(projCanvas, "baba/src"), { recursive: true })
  writeFileSync(join(projCanvas, "SKILL.md"), "---\nname: canvas\ndescription: Project canvas description.\n---\n")
  writeFileSync(join(projCanvas, "baba/src/serve.ts"), "// serve")

  const projReview = join(project, ".claude/skills/review")

  mkdirSync(join(projReview, "baba/src"), { recursive: true })
  writeFileSync(join(projReview, "baba/package.json"), JSON.stringify({ name: "review", baba: { description: "Claude skill review." } }))
  writeFileSync(join(projReview, "baba/src/serve.ts"), "// serve")

  const globalCanvas = join(home, ".agents/skills/canvas")
  const globalShader = join(home, ".agents/skills/shader-lab")

  mkdirSync(join(globalCanvas, "baba/src"), { recursive: true })
  writeFileSync(join(globalCanvas, "SKILL.md"), "---\nname: canvas\ndescription: Global canvas.\n---\n")
  writeFileSync(join(globalCanvas, "baba/src/serve.ts"), "// serve")
  mkdirSync(join(globalShader, "baba/src"), { recursive: true })
  writeFileSync(join(globalShader, "SKILL.md"), "---\nname: shader-lab\ndescription: Global GLSL workbench.\n---\n")
  writeFileSync(join(globalShader, "baba/src/serve.ts"), "// serve")

  mkdirSync(join(project, ".agents/skills/plain-skill"), { recursive: true })
  writeFileSync(join(project, ".agents/skills/plain-skill/SKILL.md"), "---\nname: plain-skill\n---\n")

  const found = discoverSkillBabas(project, home)

  expect(found.map((s) => ({ name: s.name, scope: s.scope, description: s.description }))).toEqual([
    { name: "babavoss", scope: "global", description: expect.any(String) },
    { name: "canvas", scope: "project", description: "Project canvas description." },
    { name: "review", scope: "project", description: "Claude skill review." },
    { name: "shader-lab", scope: "global", description: "Global GLSL workbench." },
  ])

  const loaded = await loadProject(project, home)

  expect(loaded.babas.map((s) => s.name)).toEqual(["babavoss", "canvas", "review", "shader-lab"])
})

test("the root skill's baba is in every project, always the package's own: an installed copy's is skipped, and one folder is listed once", () => {
  const project = makeDir("baba-own-proj-")
  const home = makeDir("baba-own-home-")
  const own = (at: string) => {
    mkdirSync(join(at, ".agents/skills/babavoss/baba/src"), { recursive: true })
    writeFileSync(join(at, ".agents/skills/babavoss/SKILL.md"), "---\nname: babavoss\n---\n")
    writeFileSync(join(at, ".agents/skills/babavoss/baba/src/serve.ts"), "// serve")
  }
  const packaged = [{ dir: join(import.meta.dir, "../../../skill/baba"), scope: "global" as const }]
  const found = () => discoverSkillBabas(project, home).filter((s) => s.name === "babavoss").map((s) => ({ dir: s.dir, scope: s.scope }))

  expect(found()).toEqual(packaged)
  own(home)
  expect(found()).toEqual(packaged)
  own(project)
  expect(found()).toEqual(packaged)
  // A project that links its root skill to the package's folder, as this repository does, lists it once.
  rmSync(join(project, ".agents/skills/babavoss"), { recursive: true, force: true })
  symlinkSync(join(import.meta.dir, "../../../skill"), join(project, ".agents/skills/babavoss"))
  expect(found()).toEqual(packaged)
})

test("the root skill's folder is written once, in manifest.ts: the supervisor and the command read it from there", () => {
  const checkout = join(import.meta.dir, "../../..")
  // A path that names the package's skill folder: `"../../skill"`, `".../skill"`, or `join(..., "skill"`.
  const named = /\/skill"|join\([^)]*,\s*"skill"/
  const naming = [...new Glob("{host,bin,core}/**/*.{ts,tsx}").scanSync({ cwd: checkout })].filter((file) =>
    named.test(readFileSync(join(checkout, file), "utf8")),
  )

  expect(naming).toEqual(["host/runtime/manifest.ts"])
  expect(PACKAGE_SKILL).toBe(join(checkout, "skill"))
})

test("resolveAdhocBaba resolves either a skill directory or its baba/ folder directly", () => {
  const base = makeDir("baba-adhoc-res-")
  const skillDir = join(base, "My Cool Skill")

  mkdirSync(join(skillDir, "baba/src"), { recursive: true })
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: cool\ndescription: Ad-hoc cool baba.\n---\n")
  writeFileSync(join(skillDir, "baba/src/serve.ts"), "// serve")

  const fromSkill = resolveAdhocBaba(skillDir, base)

  expect(fromSkill).toMatchObject({
    name: "my-cool-skill",
    scope: "adhoc",
    dir: join(skillDir, "baba"),
    skillDir,
    description: "Ad-hoc cool baba.",
  })
  expect(fromSkill.broken).toBeUndefined()

  const fromBaba = resolveAdhocBaba(join(skillDir, "baba"), base)

  expect(fromBaba).toMatchObject({
    name: "my-cool-skill",
    scope: "adhoc",
    dir: join(skillDir, "baba"),
    skillDir,
    description: "Ad-hoc cool baba.",
  })
})
