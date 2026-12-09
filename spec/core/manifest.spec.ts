// Project manifest (`baba.json`) parsing, standalone surface package resolution, external local paths, remote source
// refusal, and fallback discovery from `.baba/surfaces/*`.
import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  discoverSkillSurfaces,
  findProject,
  loadManifest,
  loadProject,
  parseManifest,
  parseServeCommand,
  resolveAdhocSurface,
  resolveSurfacePackage,
} from "../../framework/core/manifest.ts"

const dirs: string[] = []
const makeDir = (prefix: string) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), prefix)))

  dirs.push(dir)

  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

test("loadManifest resolves shorthand and object surface specs, reading package.json baba metadata without spawning", () => {
  const project = makeDir("baba-manifest-")
  const home = makeDir("baba-home-")
  const localPkg = join(project, ".baba/surfaces/notes")
  const extPkg = join(home, "shared-surfaces/review")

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
  writeFileSync(join(localPkg, "src/surface.ts"), "// surface")
  writeFileSync(join(localPkg, "ui/index.tsx"), "// ui")

  mkdirSync(join(extPkg, "src"), { recursive: true })
  writeFileSync(join(extPkg, "src/serve.ts"), "// auto-detected serve.ts")
  writeFileSync(join(extPkg, "package.json"), JSON.stringify({ name: "review-pkg", description: "Code review tool" }))

  writeFileSync(
    join(project, "baba.json"),
    JSON.stringify({
      title: "Demo Studio",
      dev: true,
      surfaces: {
        notes: "./.baba/surfaces/notes",
        review: { source: "~/shared-surfaces/review", description: "Override description", icon: "git-pull-request" },
        missing: "./does-not-exist",
        remote: "github:org/surface#v1",
      },
    })
  )

  const loaded = loadManifest(project, home)

  expect(loaded.manifest.title).toBe("Demo Studio")
  expect(loaded.manifest.dev).toBe(true)
  expect(loaded.surfaces).toHaveLength(4)

  const [notes, review, missing, remote] = loaded.surfaces

  expect(notes).toMatchObject({
    name: "notes",
    dir: localPkg,
    description: "Project notes. Use when taking notes.",
    icon: "file-text",
    serve: [process.execPath, "src/serve.ts"],
    surfaceFile: join(localPkg, "src/surface.ts"),
    uiDir: join(localPkg, "ui"),
  })
  expect(notes!.broken).toBeUndefined()

  expect(review).toMatchObject({
    name: "review",
    dir: extPkg,
    description: "Override description",
    icon: "git-pull-request",
    serve: [process.execPath, "src/serve.ts"],
  })
  expect(review!.broken).toBeUndefined()

  expect(missing!.broken).toContain("surface directory not found")
  expect(remote!.broken).toContain("not yet supported")
})

test("parseManifest rejects invalid names, reserved names, and malformed fields", () => {
  expect(() => parseManifest([])).toThrow("must be a JSON object")
  expect(() => parseManifest({ title: "  " })).toThrow("title must be a non-empty string")
  expect(() => parseManifest({ dev: "yes" })).toThrow("dev must be true or false")
  expect(() => parseManifest({ surfaces: { tabs: "./x" } })).toThrow("invalid surface name")
  expect(() => parseManifest({ surfaces: { "Bad Name": "./x" } })).toThrow("invalid surface name")
  expect(() => parseManifest({ surfaces: { ok: { notSource: 1 } } })).toThrow("must be a path string")
})

test("parseServeCommand rewrites leading bun to process.execPath and preserves arguments", () => {
  expect(parseServeCommand("bun src/serve.ts --flag")).toEqual([process.execPath, "src/serve.ts", "--flag"])
  expect(parseServeCommand(["bun", "run", "serve"])).toEqual([process.execPath, "run", "serve"])
  expect(parseServeCommand("node dist/serve.js")).toEqual(["node", "dist/serve.js"])
})

test("findProject and loadProject work with skill directories, baba.json, legacy .baba/surfaces/*, or zero config", async () => {
  const emptyHome = makeDir("baba-empty-home-")
  const manifestOnly = makeDir("baba-m-only-")
  const nested = join(manifestOnly, "apps/web")

  mkdirSync(nested, { recursive: true })
  writeFileSync(join(manifestOnly, "baba.json"), JSON.stringify({ title: "Standalone", surfaces: {} }))

  expect(findProject(nested, emptyHome)).toEqual({ root: manifestOnly, manifestFile: join(manifestOnly, "baba.json") })

  const proj1 = await loadProject(nested, emptyHome)

  expect(proj1).toMatchObject({ root: manifestOnly, title: "Standalone", surfaces: [] })

  const legacy = makeDir("baba-legacy-")
  const surfDir = join(legacy, ".baba/surfaces/tasks")

  mkdirSync(join(surfDir, "src"), { recursive: true })
  writeFileSync(join(legacy, ".baba/package.json"), JSON.stringify({ name: "surfaces" }))
  writeFileSync(join(surfDir, "src/surface.ts"), "export default {}")

  const proj2 = await loadProject(join(legacy, ".baba"), emptyHome)

  expect(proj2.root).toBe(legacy)
  expect(proj2.baba).toBe(join(legacy, ".baba"))
  expect(proj2.surfaces).toHaveLength(1)
  expect(proj2.surfaces[0]).toMatchObject({ name: "tasks", dir: surfDir, surfaceFile: join(surfDir, "src/surface.ts") })
  expect(resolveSurfacePackage("empty", "./.baba/surfaces/empty", legacy).broken).toContain("surface directory not found")

  // Zero-config plain directory still resolves cleanly with zero surfaces.
  const bare = makeDir("baba-bare-")
  const proj3 = await loadProject(bare, emptyHome)

  expect(proj3.root).toBe(bare)
  expect(proj3.surfaces).toEqual([])
})

test("discoverSkillSurfaces scans project and global skill roots with project overriding global and SKILL.md fallback", async () => {
  const project = makeDir("baba-skill-proj-")
  const home = makeDir("baba-skill-home-")

  // Project .agents/skills/canvas (should override global canvas)
  const projCanvas = join(project, ".agents/skills/canvas")

  mkdirSync(join(projCanvas, "surface/src"), { recursive: true })
  writeFileSync(join(projCanvas, "SKILL.md"), "---\nname: canvas\ndescription: Project canvas description.\n---\n")
  writeFileSync(join(projCanvas, "surface/src/serve.ts"), "// serve")

  // Project .claude/skills/review
  const projReview = join(project, ".claude/skills/review")

  mkdirSync(join(projReview, "surface/src"), { recursive: true })
  writeFileSync(join(projReview, "surface/package.json"), JSON.stringify({ name: "review", baba: { description: "Claude skill review." } }))
  writeFileSync(join(projReview, "surface/src/serve.ts"), "// serve")

  // Global ~/.agents/skills/canvas (shadowed by project) and ~/.agents/skills/shader-lab (discovered)
  const globalCanvas = join(home, ".agents/skills/canvas")
  const globalShader = join(home, ".agents/skills/shader-lab")

  mkdirSync(join(globalCanvas, "surface/src"), { recursive: true })
  writeFileSync(join(globalCanvas, "SKILL.md"), "---\nname: canvas\ndescription: Global canvas.\n---\n")
  writeFileSync(join(globalCanvas, "surface/src/serve.ts"), "// serve")
  mkdirSync(join(globalShader, "surface/src"), { recursive: true })
  writeFileSync(join(globalShader, "SKILL.md"), "---\nname: shader-lab\ndescription: Global GLSL workbench.\n---\n")
  writeFileSync(join(globalShader, "surface/src/serve.ts"), "// serve")

  // Plain skill with no surface/ folder is ignored.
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
