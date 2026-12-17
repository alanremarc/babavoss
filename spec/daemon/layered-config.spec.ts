// Integration tests for 3-layer (user -> project git-tracked -> local override) permissions, settings, and audit APIs

import { afterEach, describe, expect, it } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type {
  ApiAuditResponse,
  ApiPermissionsResponse,
  LayeredSettingsSnapshot,
  PermissionStoreData,
} from "../../src/contracts/index.ts"
import { SurfaceDaemon, WorkerHeadlessRuntime } from "../../src/daemon/index.ts"

const REPO_ROOT = resolve(new URL("../..", import.meta.url).pathname)
const tempDirs: string[] = []
const daemons: SurfaceDaemon[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

afterEach(async () => {
  while (daemons.length > 0) {
    await daemons.pop()?.stop()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()

    if (dir) {
      await rm(dir, { recursive: true, force: true })
    }
  }
})

describe("3-layer project & user config APIs", () => {
  it("persists permissions, settings, and audit across user, .baba/*.json (git), and .baba/*.local.json (local)", async () => {
    const home = await makeTempDir("baba-layered-home-")
    const project = await makeTempDir("baba-layered-proj-")
    await mkdir(join(project, "skills"), { recursive: true })
    await cp(join(REPO_ROOT, "skills", "imagine"), join(project, "skills", "imagine"), { recursive: true })

    // Also add a user-level skill under $SURFACE_HOME/skills/review
    await mkdir(join(home, "skills"), { recursive: true })
    await cp(join(REPO_ROOT, "skills", "review"), join(home, "skills", "review"), { recursive: true })

    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: project,
      watchSkills: false,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()
    const auth = { authorization: `Bearer ${info.token}`, "content-type": "application/json" }

    // Register project
    const addedProj = (await (
      await fetch(`http://127.0.0.1:${info.port}/__api/projects`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ path: project, name: "demo-repo" }),
      })
    ).json()) as { slug: string }

    // 1. User-level permissions scope lists only global skill pages (~/.surface/skills)
    const userPerms = (await (
      await fetch(`http://127.0.0.1:${info.port}/__api/permissions?scope=user`, { headers: auth })
    ).json()) as ApiPermissionsResponse
    expect(userPerms.scope).toBe("user")
    expect(userPerms.skills.map((s) => s.name)).toEqual(["review"])

    // Approve user-level skill -> stored in $SURFACE_HOME/permissions.json
    await fetch(`http://127.0.0.1:${info.port}/__api/permit`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ skill: "review", layer: "user" }),
    })
    const userPermsAfter = (await (
      await fetch(`http://127.0.0.1:${info.port}/__api/permissions?scope=user`, { headers: auth })
    ).json()) as ApiPermissionsResponse
    expect(userPermsAfter.skills[0]?.grantStatus).toBe("granted")
    expect(userPermsAfter.skills[0]?.grantLayer).toBe("user")

    // 2. Project-level permissions: approve to git-tracked .baba/permissions.json
    const permitGitRes = await fetch(`http://127.0.0.1:${info.port}/__api/permit`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ skill: "imagine", project: addedProj.slug, layer: "project" }),
    })
    expect(permitGitRes.status).toBe(200)

    const trackedFile = JSON.parse(
      await readFile(join(project, ".baba", "permissions.json"), "utf8"),
    ) as PermissionStoreData
    expect(trackedFile.grants.imagine).toBeDefined()

    // Local revoke writes tombstone to .baba/permissions.local.json without removing tracked grant
    await fetch(`http://127.0.0.1:${info.port}/__api/revoke`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ skill: "imagine", project: addedProj.slug, layer: "local" }),
    })
    const localFile = JSON.parse(
      await readFile(join(project, ".baba", "permissions.local.json"), "utf8"),
    ) as PermissionStoreData
    expect(localFile.grants.imagine?.revoked).toBe(true)

    const projPermsBlocked = (await (
      await fetch(
        `http://127.0.0.1:${info.port}/__api/permissions?project=${encodeURIComponent(addedProj.slug)}&scope=project`,
        { headers: auth },
      )
    ).json()) as ApiPermissionsResponse
    expect(projPermsBlocked.skills.map((s) => s.name)).toEqual(["imagine"])
    expect(projPermsBlocked.skills[0]?.grantStatus).toBe("none")
    expect(projPermsBlocked.skills[0]?.revokedLocally).toBe(true)

    // Resetting local override restores inheritance from git-tracked .baba/permissions.json
    await fetch(`http://127.0.0.1:${info.port}/__api/revoke`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ skill: "imagine", project: addedProj.slug, layer: "local", resetLocal: true }),
    })
    const projPermsRestored = (await (
      await fetch(
        `http://127.0.0.1:${info.port}/__api/permissions?project=${encodeURIComponent(addedProj.slug)}&scope=project`,
        { headers: auth },
      )
    ).json()) as ApiPermissionsResponse
    expect(projPermsRestored.skills[0]?.grantStatus).toBe("granted")
    expect(projPermsRestored.skills[0]?.grantLayer).toBe("project")

    // 3. Settings 3-layer merge: user -> .baba/settings.json -> .baba/settings.local.json
    await fetch(`http://127.0.0.1:${info.port}/__api/settings?layered=1`, {
      method: "PATCH",
      headers: auth,
      body: JSON.stringify({ layer: "user", mode: "dark", theme: "ocean" }),
    })
    await fetch(`http://127.0.0.1:${info.port}/__api/settings?layered=1`, {
      method: "PATCH",
      headers: auth,
      body: JSON.stringify({ layer: "project", project: addedProj.slug, theme: "absolutely" }),
    })
    const layeredSettings = (await (
      await fetch(`http://127.0.0.1:${info.port}/__api/settings?layered=1`, {
        method: "PATCH",
        headers: auth,
        body: JSON.stringify({ layer: "local", project: addedProj.slug, scale: 1.15 }),
      })
    ).json()) as LayeredSettingsSnapshot

    expect(layeredSettings.effective.mode).toBe("dark")
    expect(layeredSettings.origins.mode).toBe("user")
    expect(layeredSettings.effective.theme).toBe("absolutely")
    expect(layeredSettings.origins.theme).toBe("project")
    expect(layeredSettings.effective.scale).toBe(1.15)
    expect(layeredSettings.origins.scale).toBe("local")

    // Reset local settings layer -> scale falls back to user layer, theme stays project
    const resetSettings = (await (
      await fetch(`http://127.0.0.1:${info.port}/__api/settings?layered=1`, {
        method: "PATCH",
        headers: auth,
        body: JSON.stringify({ layer: "local", project: addedProj.slug, resetKeys: [] }),
      })
    ).json()) as LayeredSettingsSnapshot
    expect(resetSettings.effective.scale).toBe(1)
    expect(resetSettings.origins.scale).toBe("user")
    expect(resetSettings.effective.theme).toBe("absolutely")

    // 4. Layered audit config: project git-tracked threshold + local override
    await fetch(`http://127.0.0.1:${info.port}/__api/audit/settings`, {
      method: "PATCH",
      headers: auth,
      body: JSON.stringify({ layer: "project", project: addedProj.slug, thresholds: { maxViewBytes: 5_000 } }),
    })
    await fetch(`http://127.0.0.1:${info.port}/__api/audit/settings`, {
      method: "PATCH",
      headers: auth,
      body: JSON.stringify({ layer: "local", project: addedProj.slug, thresholds: { slowViewMs: 120 } }),
    })
    const auditRes = (await (
      await fetch(
        `http://127.0.0.1:${info.port}/__api/audit?project=${encodeURIComponent(addedProj.slug)}&scope=project`,
        { headers: auth },
      )
    ).json()) as ApiAuditResponse
    expect(auditRes.settings?.effective.thresholds.maxViewBytes).toBe(5_000)
    expect(auditRes.settings?.origins.thresholds.maxViewBytes).toBe("project")
    expect(auditRes.settings?.effective.thresholds.slowViewMs).toBe(120)
    expect(auditRes.settings?.origins.thresholds.slowViewMs).toBe("local")
  })
})
