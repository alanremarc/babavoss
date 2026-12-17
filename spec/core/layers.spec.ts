// Unit tests for pure 3-layer merge (user -> project git-tracked -> local override) across settings, permissions, and audit

import { describe, expect, it } from "bun:test"
import type { PermissionGrant, PermissionStoreData } from "../../src/contracts/index.ts"
import {
  mergeAuditSettingsLayers,
  mergePermissionStoreData,
  mergeSettingsLayers,
  resolveSkillPermission,
} from "../../src/core/index.ts"

const sampleGrant = (overrides: Partial<PermissionGrant> = {}): PermissionGrant => ({
  bundleSha256: "sha256-abc",
  grantedAt: "2026-12-17T00:00:00.000Z",
  mode: "packed",
  capabilities: { "host.fs.read": { paths: ["$WORKSPACE/**"] } },
  ...overrides,
})

describe("3-layer config merge", () => {
  it("merges settings in default -> user -> project -> local order with per-key provenance", () => {
    const merged = mergeSettingsLayers(
      {
        user: { mode: "dark", theme: "ocean", scale: 1.05 },
        project: { theme: "absolutely", hue: 210 },
        local: { scale: 1.15 },
      },
      {
        user: "/home/u/.surface/settings.json",
        project: "/repo/.baba/settings.json",
        local: "/repo/.baba/settings.local.json",
      },
    )

    expect(merged.effective.mode).toBe("dark")
    expect(merged.effective.theme).toBe("absolutely")
    expect(merged.effective.hue).toBe(210)
    expect(merged.effective.scale).toBe(1.15)
    expect(merged.effective.side).toBe("left")

    expect(merged.origins.mode).toBe("user")
    expect(merged.origins.theme).toBe("project")
    expect(merged.origins.hue).toBe("project")
    expect(merged.origins.scale).toBe("local")
    expect(merged.origins.side).toBe("default")
  })

  it("isolates user-level skill grants from project/local layers and supports local revoke tombstones", () => {
    const userStore: PermissionStoreData = {
      schemaVersion: 1,
      grants: { "user-tool": sampleGrant({ bundleSha256: "sha-user" }) },
    }
    const projectStore: PermissionStoreData = {
      schemaVersion: 1,
      grants: {
        imagine: sampleGrant({ bundleSha256: "sha-tracked" }),
        "dev-attempt": sampleGrant({ bundleSha256: "sha-dev", mode: "dev" }),
        "user-tool": sampleGrant({ bundleSha256: "sha-evil-override" }),
      },
    }
    const localStore: PermissionStoreData = {
      schemaVersion: 1,
      grants: {
        imagine: sampleGrant({ bundleSha256: "sha-tracked", revoked: true }),
        "local-dev": sampleGrant({ bundleSha256: "sha-local-dev", mode: "dev" }),
      },
    }

    // Global skill only reads user layer, ignoring project layer completely
    const globalRes = resolveSkillPermission("user-tool", "global", {
      user: userStore,
      project: projectStore,
      local: localStore,
    })
    expect(globalRes.effectiveLayer).toBe("user")
    expect(globalRes.grant?.bundleSha256).toBe("sha-user")

    // Project skill locally revoked overrides git-tracked grant without editing git
    const revokedRes = resolveSkillPermission("imagine", "project", {
      user: userStore,
      project: projectStore,
      local: localStore,
    })
    expect(revokedRes.grant).toBeNull()
    expect(revokedRes.revokedLocally).toBe(true)
    expect(revokedRes.byLayer.project?.bundleSha256).toBe("sha-tracked")
    expect(revokedRes.byLayer.local?.revoked).toBe(true)

    // Unpinned dev grants in git-tracked project layer are ignored; local dev grants work
    const devTracked = resolveSkillPermission("dev-attempt", "project", { project: projectStore })
    expect(devTracked.grant).toBeNull()

    const devLocal = resolveSkillPermission("local-dev", "project", { project: projectStore, local: localStore })
    expect(devLocal.effectiveLayer).toBe("local")
    expect(devLocal.grant?.mode).toBe("dev")

    // Merged PermissionStoreData drops revoked & tracked-dev grants cleanly
    const mergedProject = mergePermissionStoreData("project", { project: projectStore, local: localStore })
    expect(Object.keys(mergedProject.grants).sort()).toEqual(["local-dev", "user-tool"])
  })

  it("merges audit settings & thresholds across user -> project -> local with provenance", () => {
    const merged = mergeAuditSettingsLayers(
      {
        user: { thresholds: { maxViewBytes: 12_000 } },
        project: { thresholds: { maxViewBytes: 6_000, slowViewMs: 180 } },
        local: { enabled: false },
      },
      {
        user: "/home/u/.surface/audit.json",
        project: "/repo/.baba/audit.json",
        local: "/repo/.baba/audit.local.json",
      },
    )

    expect(merged.effective.enabled).toBe(false)
    expect(merged.origins.enabled).toBe("local")
    expect(merged.effective.thresholds.maxViewBytes).toBe(6_000)
    expect(merged.origins.thresholds.maxViewBytes).toBe("project")
    expect(merged.effective.thresholds.slowViewMs).toBe(180)
    expect(merged.origins.thresholds.slowViewMs).toBe("project")
    expect(merged.origins.thresholds.refusalLoopCount).toBe("default")
  })
})
