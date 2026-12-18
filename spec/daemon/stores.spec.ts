// Integration specs for file stores, deterministic dist/ hashing, and skill packing

import { afterEach, describe, expect, it } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  FileAuditLog,
  FilePermissionStore,
  FileProjectStore,
  FileSaveStore,
  FileSettingsStore,
  FileSkillRegistry,
  hashDirectory,
  packSkill,
  resolveSurfaceHome,
} from "../../src/daemon/index.ts"

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe("daemon stores and skill registry", () => {
  it("persists save.json, permissions.json, and audit JSONL atomically under throwaway SURFACE_HOME", async () => {
    const homeRoot = await makeTempDir("surface-home-")
    const paths = resolveSurfaceHome(homeRoot)
    const saves = new FileSaveStore(paths)
    const perms = new FilePermissionStore(paths)
    const audit = new FileAuditLog(paths)

    await saves.save({
      schemaVersion: 1,
      pageId: "p-alpha",
      skill: "notes",
      projectDir: "/work",
      gen: 3,
      savedAt: "2026-12-17T20:00:00Z",
      state: { items: ["one"] },
    })

    const loaded = await saves.load("p-alpha")
    expect(loaded?.gen).toBe(3)
    expect(loaded?.state).toEqual({ items: ["one"] })
    expect((await saves.list()).map((s) => s.pageId)).toEqual(["p-alpha"])

    await perms.setGrant("notes", {
      bundleSha256: "deadbeef",
      grantedAt: "2026-12-17T20:00:00Z",
      mode: "packed",
      capabilities: { "host.fs.read": { paths: ["$WORKSPACE/**"] } },
    })
    expect((await perms.getGrant("notes"))?.bundleSha256).toBe("deadbeef")

    await audit.append({
      ts: "2026-12-17T20:00:00Z",
      pageId: "p-alpha",
      skill: "notes",
      actor: "agent",
      kind: "view",
      route: "/",
      gen: 3,
      viewBytes: 120,
      diffBytes: 120,
      latencyMs: 4,
    })
    const events = await audit.read("p-alpha")
    expect(events).toHaveLength(1)
    expect(events[0]?.kind).toBe("view")
    const allEvents = await audit.read()
    expect(allEvents).toHaveLength(1)
  })

  it("discovers skills, packs dist/, and computes deterministic SHA-256 hashes", async () => {
    const projectDir = await makeTempDir("surface-proj-")
    const skillDir = join(projectDir, "skills", "demo")
    await mkdir(skillDir, { recursive: true })
    await writeFile(
      join(skillDir, "surface.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "demo",
        version: "0.1.0",
        description: "Demo skill",
        entry: "./surface.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    await writeFile(
      join(skillDir, "surface.ts"),
      `window.__surface = {
        view: (route) => ({ route, title: "Demo", facts: { ok: true }, handles: [] }),
        act: () => ({ ok: false, status: 422, reason: "readonly" }),
        dump: () => ({}),
        load: () => {}
      }\n`,
      "utf8",
    )

    const registry = new FileSkillRegistry()
    const beforePack = await registry.find(projectDir, "demo")
    expect(beforePack?.mode).toBe("dev")
    expect(beforePack?.bundleSha256.startsWith("dev:")).toBe(true)

    const packed = await packSkill(skillDir)
    expect(packed.files).toContain("surface.js")
    expect(packed.files).toContain("index.html")
    expect(packed.bundleSha256).toBe(await hashDirectory(join(skillDir, "dist")))

    const afterPack = await registry.find(projectDir, "demo")
    expect(afterPack?.mode).toBe("packed")
    expect(afterPack?.bundleSha256).toBe(packed.bundleSha256)
  })

  it("discovers skills across .claude/skills and multiple global skill roots with project precedence", async () => {
    const projectDir = await makeTempDir("surface-proj-multi-")
    const globalAgents = await makeTempDir("surface-global-agents-")
    const globalClaude = await makeTempDir("surface-global-claude-")

    const writeStubSkill = async (dir: string, name: string) => {
      await mkdir(dir, { recursive: true })
      await writeFile(
        join(dir, "surface.json"),
        JSON.stringify({
          schemaVersion: 1,
          name,
          version: "0.1.0",
          description: `${name} skill`,
          entry: "./surface.ts",
          dist: "./dist",
        }),
        "utf8",
      )
      await writeFile(
        join(dir, "surface.ts"),
        "window.__surface = { view: () => ({}), act: () => ({ ok: true }), dump: () => ({}), load: () => {} }\n",
        "utf8",
      )
    }

    await writeStubSkill(join(projectDir, ".claude", "skills", "local-only"), "local-only")
    await writeStubSkill(join(projectDir, ".agents", "skills", "shared"), "shared")
    await writeStubSkill(join(globalAgents, "shared"), "shared")
    await writeStubSkill(join(globalAgents, "global-a"), "global-a")
    await writeStubSkill(join(globalClaude, "global-c"), "global-c")

    const registry = new FileSkillRegistry([globalAgents, globalClaude])
    const found = await registry.discover(projectDir)
    const byName = new Map(found.map((s) => [s.name, s]))

    expect(byName.get("local-only")?.source).toBe("project")
    expect(byName.get("shared")?.source).toBe("project")
    expect(byName.get("global-a")?.source).toBe("global")
    expect(byName.get("global-c")?.source).toBe("global")
  })

  it("persists and clamps StudioSettings atomically in settings.json", async () => {
    const homeRoot = await makeTempDir("surface-settings-")
    const paths = resolveSurfaceHome(homeRoot)
    const settings = new FileSettingsStore(paths)

    const initial = await settings.load()
    expect(initial.mode).toBe("system")
    expect(initial.theme).toBe("neutral")
    expect(initial.scale).toBe(1)

    const updated = await settings.patch({
      mode: "dark",
      theme: "ocean",
      hue: 595,
      tint: 140,
      vivid: -20,
      side: "right",
      scale: 2,
    })
    expect(updated.mode).toBe("dark")
    expect(updated.theme).toBe("ocean")
    expect(updated.hue).toBe(235)
    expect(updated.tint).toBe(100)
    expect(updated.vivid).toBe(0)
    expect(updated.side).toBe("right")
    expect(updated.scale).toBe(1.25)

    const reloaded = await settings.load()
    expect(reloaded).toEqual(updated)
  })

  it("persists multi-project registry in projects.json with collision-safe slugs", async () => {
    const homeRoot = await makeTempDir("surface-projects-")
    const paths = resolveSurfaceHome(homeRoot)
    const store = new FileProjectStore(paths)

    const a = await store.touch("/tmp/alpha/app")
    const b = await store.touch("/tmp/beta/app")
    expect(a.slug).toBe("app")
    expect(b.slug).toBe("app-2")

    // Touching existing path updates timestamp without duplicating
    const aAgain = await store.touch("/tmp/alpha/app")
    expect(aAgain.slug).toBe("app")
    expect((await store.list()).length).toBe(2)
    expect((await store.getBySlug("app-2"))?.path).toBe("/tmp/beta/app")

    expect(await store.remove("app")).toBe(true)
    expect(await store.getBySlug("app")).toBeNull()
    expect((await store.list()).map((p) => p.slug)).toEqual(["app-2"])
  })

  it("prefers a skill's pinned local node_modules/babavoss over the host package when packing", async () => {
    const projectDir = await makeTempDir("surface-pinned-")
    const skillDir = join(projectDir, "skills", "pinned-demo")
    const localPkgDir = join(skillDir, "node_modules", "babavoss")
    await mkdir(localPkgDir, { recursive: true })

    await writeFile(
      join(localPkgDir, "package.json"),
      JSON.stringify({
        name: "babavoss",
        version: "0.0.1-pinned",
        type: "module",
        exports: { "./core": "./core.ts" },
      }),
      "utf8",
    )
    await writeFile(
      join(localPkgDir, "core.ts"),
      `export const PINNED_MARKER = "from-skill-local-babavoss"\n`,
      "utf8",
    )
    await writeFile(
      join(skillDir, "surface.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "pinned-demo",
        version: "0.1.0",
        description: "Pinned skill",
        entry: "./surface.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    await writeFile(
      join(skillDir, "surface.ts"),
      `import { PINNED_MARKER } from "babavoss/core"
window.__surface = {
  view: (route) => ({ route, title: PINNED_MARKER, facts: { marker: PINNED_MARKER }, handles: [] }),
  act: () => ({ ok: false, status: 422, reason: "readonly" }),
  dump: () => ({}),
  load: () => {}
}
`,
      "utf8",
    )

    const packed = await packSkill(skillDir)
    const builtJs = await readFile(join(packed.distDir, "surface.js"), "utf8")
    expect(builtJs).toContain("from-skill-local-babavoss")
  })
})
