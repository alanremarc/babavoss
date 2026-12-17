// Unit and HTTP tests for local project discovery, path browsing/completion, and consent-gated native folder picker

import { afterEach, describe, expect, it } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  browseDirectory,
  discoverLocalProjects,
  expandUserPath,
  pickNativeFolder,
  shortenHomePath,
  SurfaceDaemon,
  WorkerHeadlessRuntime,
} from "../../src/daemon/index.ts"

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

describe("fs-picker", () => {
  it("discovers git repos, git worktrees, branches, and skill/baba counts", async () => {
    const fakeHome = await makeTempDir("baba-fspick-home-")
    const workDir = join(fakeHome, "Work")
    const repoA = join(workDir, "alpha")
    const repoB = join(workDir, "beta-baba")
    const worktreesRoot = join(fakeHome, ".t3", "worktrees", "alpha")
    const wtDir = join(worktreesRoot, "feat-ui")
    const fakeGitDir = join(repoA, ".git", "worktrees", "feat-ui")

    await mkdir(join(repoA, ".git"), { recursive: true })
    await writeFile(join(repoA, ".git", "HEAD"), "ref: refs/heads/main\n")

    await mkdir(join(repoB, ".git"), { recursive: true })
    await writeFile(join(repoB, ".git", "HEAD"), "ref: refs/heads/develop\n")
    await mkdir(join(repoB, ".agents", "skills", "imagine"), { recursive: true })
    await writeFile(join(repoB, ".agents", "skills", "imagine", "SKILL.md"), "# Imagine\n")
    await writeFile(join(repoB, ".agents", "skills", "imagine", "surface.json"), "{}\n")

    await mkdir(fakeGitDir, { recursive: true })
    await writeFile(join(fakeGitDir, "HEAD"), "ref: refs/heads/t3/feat-ui\n")
    await mkdir(wtDir, { recursive: true })
    await writeFile(join(wtDir, ".git"), `gitdir: ${fakeGitDir}\n`)

    // Ignored directory
    await mkdir(join(workDir, "node_modules", "ignored-repo", ".git"), { recursive: true })

    const res = await discoverLocalProjects({
      homeDir: fakeHome,
      platform: "linux",
      hasBinary: (b) => b === "zenity",
    })

    expect(res.homeDir).toBe(fakeHome)
    expect(res.nativePickerSupported).toBe(true)
    expect(res.projects.map((p) => p.name)).toContain("beta-baba")
    expect(res.projects.map((p) => p.name)).toContain("alpha")
    expect(res.projects.map((p) => p.name)).toContain("feat-ui")
    expect(res.projects.map((p) => p.name)).not.toContain("ignored-repo")

    // Repo with babas ranks first
    expect(res.projects[0]?.name).toBe("beta-baba")
    expect(res.projects[0]?.babaCount).toBe(1)
    expect(res.projects[0]?.skillCount).toBe(1)
    expect(res.projects[0]?.branch).toBe("develop")
    expect(res.projects[0]?.displayPath).toBe("~/Work/beta-baba")

    const wt = res.projects.find((p) => p.name === "feat-ui")
    expect(wt?.isGit).toBe(true)
    expect(wt?.isWorktree).toBe(true)
    expect(wt?.branch).toBe("t3/feat-ui")
  })

  it("browses directories with ~ expansion, breadcrumbs, prefix completion, and repo-first sorting", async () => {
    const fakeHome = await makeTempDir("baba-fspick-browse-")
    const workDir = join(fakeHome, "Work")
    await mkdir(join(workDir, "zzz-repo", ".git"), { recursive: true })
    await writeFile(join(workDir, "zzz-repo", ".git", "HEAD"), "ref: refs/heads/main\n")
    await mkdir(join(workDir, "aaa-plain"), { recursive: true })
    await mkdir(join(workDir, "babavoss"), { recursive: true })

    expect(expandUserPath("~/Work", fakeHome)).toBe(workDir)
    expect(shortenHomePath(workDir, fakeHome)).toBe("~/Work")

    // Full directory listing: git repo sorts ahead of plain folder despite alphabetical name
    const full = await browseDirectory("~/Work", { homeDir: fakeHome })
    expect(full.exists).toBe(true)
    expect(full.displayDir).toBe("~/Work")
    expect(full.parentDir).toBe(fakeHome)
    expect(full.breadcrumbs.map((c) => c.label)).toEqual(["~", "Work"])
    expect(full.entries[0]?.name).toBe("zzz-repo")
    expect(full.entries[0]?.isGit).toBe(true)

    // Prefix completion on partial folder name
    const partial = await browseDirectory("~/Work/ba", { homeDir: fakeHome })
    expect(partial.exists).toBe(true)
    expect(partial.prefix).toBe("ba")
    expect(partial.entries.map((e) => e.name)).toEqual(["babavoss"])

    // Non-existent ancestor
    const missing = await browseDirectory("~/DoesNotExist/sub", { homeDir: fakeHome })
    expect(missing.exists).toBe(false)
    expect(missing.entries).toEqual([])
  })

  it("wraps native OS folder picker cleanly for zenity, osascript, cancellation, and unsupported hosts", async () => {
    const linuxOk = await pickNativeFolder("/tmp", {
      platform: "linux",
      hasBinary: (b) => b === "zenity",
      runNative: async (cmd) => {
        expect(cmd[0]).toBe("zenity")

        return { exitCode: 0, stdout: "/tmp/chosen-repo\n", stderr: "" }
      },
    })
    expect(linuxOk).toEqual({ ok: true, supported: true, path: "/tmp/chosen-repo" })

    const cancelled = await pickNativeFolder("/tmp", {
      platform: "linux",
      hasBinary: (b) => b === "zenity",
      runNative: async () => ({ exitCode: 1, stdout: "", stderr: "" }),
    })
    expect(cancelled).toEqual({ ok: true, supported: true, cancelled: true })

    const macOk = await pickNativeFolder("/tmp", {
      platform: "darwin",
      hasBinary: (b) => b === "osascript",
      runNative: async (cmd) => {
        expect(cmd[0]).toBe("osascript")

        return { exitCode: 0, stdout: "/Users/dev/my-app/\n", stderr: "" }
      },
    })
    expect(macOk).toEqual({ ok: true, supported: true, path: "/Users/dev/my-app" })

    const unsupported = await pickNativeFolder("/tmp", {
      platform: "linux",
      hasBinary: () => false,
    })
    expect(unsupported.ok).toBe(false)
    expect(unsupported.supported).toBe(false)
  })

  it("enforces Bearer auth on /__api/fs/* and user consent on POST /__api/fs/pick", async () => {
    const home = await makeTempDir("baba-fspick-daemon-")
    const projectDir = await makeTempDir("baba-fspick-proj-")
    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: projectDir,
      watchSkills: false,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()

    // Unauthorized without Bearer token
    const noAuth = await fetch(`http://127.0.0.1:${info.port}/__api/fs/discover`)
    expect(noAuth.status).toBe(401)

    // Authorized browse works
    const browseRes = await fetch(
      `http://127.0.0.1:${info.port}/__api/fs/browse?path=${encodeURIComponent(projectDir)}`,
      { headers: { authorization: `Bearer ${info.token}` } },
    )
    expect(browseRes.status).toBe(200)
    const browseBody = (await browseRes.json()) as { exists: boolean; dir: string }
    expect(browseBody.exists).toBe(true)
    expect(browseBody.dir).toBe(projectDir)

    // POST /__api/fs/pick requires x-baba-consent: user-confirmed
    const noConsent = await fetch(`http://127.0.0.1:${info.port}/__api/fs/pick`, {
      method: "POST",
      headers: { authorization: `Bearer ${info.token}` },
    })
    expect(noConsent.status).toBe(403)
  })
})
