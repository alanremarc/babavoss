// Integration specs for default-deny DaemonHostCapabilities and symlink escape protection

import { afterEach, describe, expect, it } from "bun:test"
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { DiscoveredSkill } from "../../src/contracts/index.ts"
import {
  CapabilityDeniedError,
  DaemonHostCapabilities,
  FileAuditLog,
  FilePermissionStore,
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

describe("DaemonHostCapabilities", () => {
  it("enforces default-deny, pinned SHA-256 grants, realpath symlink checks, and audit logging", async () => {
    const homeRoot = await makeTempDir("surface-cap-home-")
    const workspace = await makeTempDir("surface-cap-ws-")
    const outside = await makeTempDir("surface-cap-out-")
    await mkdir(join(workspace, "notes"), { recursive: true })
    await writeFile(join(outside, "secret.txt"), "top-secret", "utf8")
    await symlink(join(outside, "secret.txt"), join(workspace, "notes", "escape.txt"))

    const paths = resolveSurfaceHome(homeRoot)
    const perms = new FilePermissionStore(paths)
    const audit = new FileAuditLog(paths)
    const caps = new DaemonHostCapabilities(perms, audit)

    const skill: DiscoveredSkill = {
      name: "notes",
      dir: join(workspace, "skills", "notes"),
      distDir: join(workspace, "skills", "notes", "dist"),
      entryPath: join(workspace, "skills", "notes", "surface.ts"),
      source: "project",
      mode: "packed",
      bundleSha256: "sha-v1",
      manifest: {
        schemaVersion: 1,
        name: "notes",
        version: "0.1.0",
        description: "Notes",
        entry: "./surface.ts",
        dist: "./dist",
        capabilities: {
          "host.fs.read": { paths: ["$WORKSPACE/notes/**"] },
          "host.fs.write": { paths: ["$WORKSPACE/notes/**"] },
          "host.exec": { commands: ["echo"] },
        },
      },
    }

    // 1. Default deny before grant
    await expect(
      caps.execute("host.fs.write", { path: "notes/hello.md", content: "hi" }, {
        pageId: "p-cap1",
        skill,
        workspaceRoot: workspace,
      }),
    ).rejects.toBeInstanceOf(CapabilityDeniedError)

    // 2. Approve pinned grant in git-tracked project layer (.baba/permissions.json)
    await perms.setLayerGrant(
      "project",
      "notes",
      {
        bundleSha256: "sha-v1",
        grantedAt: "2026-12-17T20:00:00Z",
        mode: "packed",
        capabilities: skill.manifest.capabilities!,
      },
      workspace,
    )

    // 3. Allowed write + read
    await caps.execute("host.fs.write", { path: "notes/hello.md", content: "hello surface" }, {
      pageId: "p-cap1",
      skill,
      workspaceRoot: workspace,
    })
    const readRes = (await caps.execute("host.fs.read", { path: "notes/hello.md" }, {
      pageId: "p-cap1",
      skill,
      workspaceRoot: workspace,
    })) as { content: string }
    expect(readRes.content).toBe("hello surface")

    // 4. Symlink escape outside allowed root is blocked
    await expect(
      caps.execute("host.fs.read", { path: "notes/escape.txt" }, {
        pageId: "p-cap1",
        skill,
        workspaceRoot: workspace,
      }),
    ).rejects.toBeInstanceOf(CapabilityDeniedError)

    // 5. Allowed exec works; unallowlisted exec is blocked
    const execRes = (await caps.execute("host.exec", { command: "echo", args: ["ok"] }, {
      pageId: "p-cap1",
      skill,
      workspaceRoot: workspace,
    })) as { exitCode: number; stdout: string }
    expect(execRes.exitCode).toBe(0)
    expect(execRes.stdout.trim()).toBe("ok")

    await expect(
      caps.execute("host.exec", { command: "ls" }, {
        pageId: "p-cap1",
        skill,
        workspaceRoot: workspace,
      }),
    ).rejects.toBeInstanceOf(CapabilityDeniedError)

    // 6. Audit recorded both allow and deny events
    const events = await audit.read("p-cap1")
    expect(events.filter((e) => e.kind === "syscall" && e.decision === "allow")).toHaveLength(3)
    expect(events.filter((e) => e.kind === "syscall" && e.decision === "deny")).toHaveLength(3)
  })
})
