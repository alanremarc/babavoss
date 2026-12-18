// Unit specs for OS user-service unit generation and OsHostServiceManager with injected command runner

import { afterEach, describe, expect, it } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildServiceUnit, detectRunMode, OsHostServiceManager } from "../../src/daemon/index.ts"

const tempDirs: string[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("OS user-service adapter", () => {
  it("generates Linux systemd, macOS launchd, and null on unsupported platforms", () => {
    const linux = buildServiceUnit({
      platform: "linux",
      home: "/home/alice",
      bun: "/usr/bin/bun",
      entry: "/opt/baba/run.ts",
      surfaceHome: "/home/alice/.surface",
      port: 7777,
      env: { PATH: "/usr/bin" },
    })

    expect(linux).not.toBeNull()
    expect(linux!.manager).toBe("systemd")
    expect(linux!.file).toBe("/home/alice/.config/systemd/user/babastudio.service")
    expect(linux!.text).toContain("SURFACE_SERVICE=1")
    expect(linux!.text).toContain("Restart=on-failure")
    expect(linux!.text).toContain("/opt/baba/run.ts")
    expect(linux!.text).not.toContain("--project")

    const darwin = buildServiceUnit({
      platform: "darwin",
      home: "/Users/alice",
      uid: 501,
      bun: "/opt/homebrew/bin/bun",
      entry: "/opt/baba/run.ts",
      surfaceHome: "/Users/alice/.surface",
      port: 7777,
      env: { PATH: "/usr/bin" },
    })

    expect(darwin).not.toBeNull()
    expect(darwin!.manager).toBe("launchd")
    expect(darwin!.file).toBe("/Users/alice/Library/LaunchAgents/org.babavoss.babastudio.plist")
    expect(darwin!.text).toContain("<key>RunAtLoad</key><true/>")
    expect(darwin!.text).toContain("<key>SURFACE_SERVICE</key><string>1</string>")

    const win = buildServiceUnit({
      platform: "win32",
      home: "C:\\Users\\alice",
      bun: "bun.exe",
      entry: "run.ts",
      surfaceHome: "C:\\Users\\alice\\.surface",
      port: 7777,
    })

    expect(win).toBeNull()
    expect(detectRunMode({})).toBe("ephemeral")
    expect(detectRunMode({ SURFACE_SERVICE: "1" })).toBe("service")
  })

  it("inspects, installs, and removes service units cleanly without touching real OS services", async () => {
    const fakeHome = await makeTempDir("baba-svc-home-")
    const surfaceHome = join(fakeHome, ".surface")
    const calls: string[][] = []
    let active = false

    const manager = new OsHostServiceManager({
      platform: "linux",
      home: fakeHome,
      bun: "/usr/bin/bun",
      entry: "/opt/baba/run.ts",
      surfaceHome,
      port: 7777,
      env: { PATH: "/usr/bin" },
      run: (argv) => {
        calls.push([...argv])
        if (argv.includes("is-active")) {
          return { status: active ? 0 : 3, stdout: active ? "active\n" : "inactive\n", stderr: "" }
        }
        if (argv.includes("restart")) {
          active = true
        }
        if (argv.includes("disable")) {
          active = false
        }

        return { status: 0, stdout: "", stderr: "" }
      },
    })

    const before = await manager.inspect()
    expect(before.supported).toBe(true)
    expect(before.installed).toBe(false)
    expect(before.active).toBe(false)

    const installed = await manager.install()
    expect(existsSync(installed.unitFile)).toBe(true)
    expect(await readFile(installed.unitFile, "utf8")).toContain("SURFACE_PORT=7777")
    expect(installed.service.installed).toBe(true)
    expect(installed.service.active).toBe(true)
    expect(calls.some((c) => c.includes("enable"))).toBe(true)

    const removed = await manager.remove()
    expect(existsSync(installed.unitFile)).toBe(false)
    expect(removed.service.installed).toBe(false)
    expect(removed.service.active).toBe(false)
  })
})
