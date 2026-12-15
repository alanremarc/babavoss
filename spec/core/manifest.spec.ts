// Skill-native project discovery, standalone surface package resolution, ad-hoc path mounting, and remote refusal.
import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  discoverSkillSurfaces,
  findProject,
  loadProject,
  parseServeCommand,
  resolveAdhocSurface,
  resolveSurfacePackage,
} from "../../framework/runtime/manifest.ts"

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

test("resolveSurfacePackage reads package.json baba metadata and rejects missing or remote paths", () => {
  const project = makeDir("baba-pkg-")
  const localPkg = join(project, "my-surface")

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

  const ok = resolveSurfacePackage("notes", "./my-surface", project)

  expect(ok).toMatchObject({
    name: "notes",
    dir: localPkg,
    description: "Project notes. Use when taking notes.",
    icon: "file-text",
    serve: [process.execPath, "src/serve.ts"],
    uiDir: join(localPkg, "ui"),
  })
  expect(ok.broken).toBeUndefined()
  expect(resolveSurfacePackage("missing", "./does-not-exist", project).broken).toContain("surface directory not found")
  expect(resolveSurfacePackage("remote", "github:org/surface#v1", project).broken).toContain("not supported")
})

test("findProject and loadProject work with skill directories, .git roots, or zero config", async () => {
  const emptyHome = makeDir("baba-empty-home-")
  const repo = makeDir("baba-repo-")
  const nested = join(repo, "apps/web")

  mkdirSync(join(repo, ".git"), { recursive: true })
  mkdirSync(nested, { recursive: true })

  expect(findProject(nested, emptyHome)).toEqual({ root: repo })

  const proj1 = await loadProject(nested, emptyHome)

  expect(proj1).toMatchObject({ root: repo, surfaces: [] })

  const bare = makeDir("baba-bare-")
  const proj2 = await loadProject(bare, emptyHome)

  expect(proj2.root).toBe(bare)
  expect(proj2.surfaces).toEqual([])
})

test("discoverSkillSurfaces scans project and global skill roots with project overriding global and SKILL.md fallback", async () => {
  const project = makeDir("baba-skill-proj-")
  const home = makeDir("baba-skill-home-")

  const projCanvas = join(project, ".agents/skills/canvas")

  mkdirSync(join(projCanvas, "surface/src"), { recursive: true })
  writeFileSync(join(projCanvas, "SKILL.md"), "---\nname: canvas\ndescription: Project canvas description.\n---\n")
  writeFileSync(join(projCanvas, "surface/src/serve.ts"), "// serve")

  const projReview = join(project, ".claude/skills/review")

  mkdirSync(join(projReview, "surface/src"), { recursive: true })
  writeFileSync(join(projReview, "surface/package.json"), JSON.stringify({ name: "review", baba: { description: "Claude skill review." } }))
  writeFileSync(join(projReview, "surface/src/serve.ts"), "// serve")

  const globalCanvas = join(home, ".agents/skills/canvas")
  const globalShader = join(home, ".agents/skills/shader-lab")

  mkdirSync(join(globalCanvas, "surface/src"), { recursive: true })
  writeFileSync(join(globalCanvas, "SKILL.md"), "---\nname: canvas\ndescription: Global canvas.\n---\n")
  writeFileSync(join(globalCanvas, "surface/src/serve.ts"), "// serve")
  mkdirSync(join(globalShader, "surface/src"), { recursive: true })
  writeFileSync(join(globalShader, "SKILL.md"), "---\nname: shader-lab\ndescription: Global GLSL workbench.\n---\n")
  writeFileSync(join(globalShader, "surface/src/serve.ts"), "// serve")

  mkdirSync(join(project, ".agents/skills/plain-skill"), { recursive: true })
  writeFileSync(join(project, ".agents/skills/plain-skill/SKILL.md"), "---\nname: plain-skill\n---\n")

  const found = discoverSkillSurfaces(project, home)

  expect(found.map((s) => ({ name: s.name, scope: s.scope, description: s.description }))).toEqual([
    { name: "canvas", scope: "project", description: "Project canvas description." },
    { name: "review", scope: "project", description: "Claude skill review." },
    { name: "shader-lab", scope: "global", description: "Global GLSL workbench." },
  ])

  const loaded = await loadProject(project, home)

  expect(loaded.surfaces.map((s) => s.name)).toEqual(["canvas", "review", "shader-lab"])
})

test("resolveAdhocSurface resolves either a skill directory or its surface/ folder directly", () => {
  const base = makeDir("baba-adhoc-res-")
  const skillDir = join(base, "My Cool Skill")

  mkdirSync(join(skillDir, "surface/src"), { recursive: true })
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: cool\ndescription: Ad-hoc cool surface.\n---\n")
  writeFileSync(join(skillDir, "surface/src/serve.ts"), "// serve")

  const fromSkill = resolveAdhocSurface(skillDir, base)

  expect(fromSkill).toMatchObject({
    name: "my-cool-skill",
    scope: "adhoc",
    dir: join(skillDir, "surface"),
    skillDir,
    description: "Ad-hoc cool surface.",
  })
  expect(fromSkill.broken).toBeUndefined()

  const fromSurface = resolveAdhocSurface(join(skillDir, "surface"), base)

  expect(fromSurface).toMatchObject({
    name: "my-cool-skill",
    scope: "adhoc",
    dir: join(skillDir, "surface"),
    skillDir,
    description: "Ad-hoc cool surface.",
  })
})
