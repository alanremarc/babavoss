// End-to-end runtime verification across baba CLI, Baba Studio Host, pageId sessions, headless->browser promotion, live reload, permissions, and audit

import { afterEach, describe, expect, it } from "bun:test"
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import type { AuditEvent, SaveEnvelope } from "../../src/contracts/index.ts"
import { connectSurface } from "../../src/client/index.ts"
import { SurfaceDaemon, WorkerHeadlessRuntime } from "../../src/daemon/index.ts"
import { createImagineSurface } from "../../skills/imagine/surface.ts"

const REPO_ROOT = resolve(new URL("../..", import.meta.url).pathname)
const BABA_CLI = join(REPO_ROOT, "src", "cli", "surf.ts")

const tempDirs: string[] = []
const daemons: SurfaceDaemon[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

async function pollUntil(predicate: () => boolean | Promise<boolean>, timeoutMs = 5_000): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    if (await predicate()) {
      return
    }
    await new Promise((r) => setTimeout(r, 15))
  }

  throw new Error(`pollUntil timed out after ${timeoutMs}ms`)
}

async function runBaba(
  args: readonly string[],
  env: { home: string; cwd: string },
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn([process.execPath, BABA_CLI, ...args], {
    cwd: env.cwd,
    env: {
      ...process.env,
      SURFACE_HOME: env.home,
      SURFACE_PORT: "0",
      SURFACE_HEADLESS: "worker",
    },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])

  return { exitCode, stdout, stderr }
}

afterEach(async () => {
  while (daemons.length > 0) {
    await daemons.pop()!.stop()
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("Baba Studio E2E runtime", () => {
  it("runs pageId open -> headless act + auto-checkpoint -> browser promotion + notice -> 409 conflict -> hash-pinned permissions + tamper deny -> close & resume -> audit diagnose", async () => {
    const home = await makeTempDir("surface-e2e-home-")
    const project = await makeTempDir("surface-e2e-proj-")

    await cp(join(REPO_ROOT, "skills", "imagine"), join(project, "skills", "imagine"), { recursive: true })
    await cp(join(REPO_ROOT, "skills", "review"), join(project, "skills", "review"), { recursive: true })

    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: project,
      watchSkills: false,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()
    expect(info.port).toBeGreaterThan(0)

    // 1. Open headless imagine page -> gets concrete pageId -> act -> auto-checkpoint saves/<pageId>.save.json
    const openImagine = await runBaba(["open", "imagine", "--headless", "--json", "--project", project], {
      home,
      cwd: project,
    })
    expect(openImagine.exitCode).toBe(0)
    const imaginePage = JSON.parse(openImagine.stdout) as { pageId: string; runtime: string; skill: string }
    expect(imaginePage.skill).toBe("imagine")
    expect(imaginePage.runtime).toBe("headless")
    const imaginePageId = imaginePage.pageId

    const coldView = await runBaba([imaginePageId, "/"], { home, cwd: project })
    expect(coldView.exitCode).toBe(0)
    expect(coldView.stdout).toContain(`imagine (${imaginePageId}) / (gen 0)`)
    expect(coldView.stdout).toContain("create_board")

    const act1 = await runBaba(
      [imaginePageId, "create_board", "source=local", "name=arch", "title=Architecture", "--gen", "0"],
      { home, cwd: project },
    )
    expect(act1.exitCode).toBe(0)
    expect(act1.stdout).toContain(`200 OK imagine (${imaginePageId}) (gen 1)`)

    const savePath = join(home, "saves", `${imaginePageId}.save.json`)
    const saved1 = JSON.parse(await readFile(savePath, "utf8")) as SaveEnvelope
    expect(saved1.schemaVersion).toBe(1)
    expect(saved1.pageId).toBe(imaginePageId)
    expect(saved1.skill).toBe("imagine")
    expect(saved1.gen).toBe(1)
    expect((saved1.state as { activeBoardKey: string }).activeBoardKey).toBe("local/arch")

    // Verify independent review page works with -e batching + quiet select_review
    const openReview = await runBaba(["open", "review", "--headless", "--json", "--project", project], {
      home,
      cwd: project,
    })
    const reviewPageId = (JSON.parse(openReview.stdout) as { pageId: string }).pageId
    expect(reviewPageId).not.toBe(imaginePageId)

    const reviewBatch = await runBaba(
      [
        "--gen",
        "0",
        "-e",
        `${reviewPageId} open_review title="Audit gate" perspectives=security,testing`,
        "-e",
        `${reviewPageId} select_review id=1`,
        "-e",
        `${reviewPageId} /`,
      ],
      { home, cwd: project },
    )
    expect(reviewBatch.exitCode).toBe(0)
    expect(reviewBatch.stdout).toContain(`200 OK review (${reviewPageId}) (gen 1)`)
    expect(reviewBatch.stdout).toContain(`200 OK review (${reviewPageId}) (gen 1, quiet)`)

    // 2. Real browser tab connects to imaginePageId -> promotes headless to browser preserving state + emits notice
    const htmlRes = await fetch(`http://127.0.0.1:${info.port}/`, {
      headers: { host: `imagine.${imaginePageId}.localhost:${info.port}` },
    })
    expect(htmlRes.status).toBe(200)
    const launchToken = htmlRes.headers.get("x-surface-launch-token")!
    expect(launchToken).toBeTruthy()

    let browserHostRef: ReturnType<typeof connectSurface>["host"] | undefined
    const browserSurface = createImagineSurface(() => browserHostRef)
    const browserTab = connectSurface({
      url: `ws://127.0.0.1:${info.port}/__surface/rpc?token=${encodeURIComponent(launchToken)}&skill=imagine&pageId=${imaginePageId}`,
      role: "browser",
      surface: browserSurface,
    })
    browserHostRef = browserTab.host

    await pollUntil(async () => {
      if (browserTab.role !== "leader") {
        return false
      }
      const v = await browserSurface.view("/")

      return v.facts.activeBoardKey === "local/arch"
    })

    // Confirm `baba pages` reports browser runtime and person-opened notice
    const pagesAfterOpen = await runBaba(["pages"], { home, cwd: project })
    expect(pagesAfterOpen.exitCode).toBe(0)
    expect(pagesAfterOpen.stdout).toContain(`notice: opened by person: imagine (${imaginePageId})`)
    expect(pagesAfterOpen.stdout).toContain(`${imaginePageId}  imagine  [browser]  gen=1`)

    // Human places a widget live in browser tab (advances gen 1 -> 2)
    const humanEdit = await browserTab.act("place_near", { id: "host", title: "Human Host Node", salience: "foreground" })
    expect(humanEdit.result.ok).toBe(true)
    expect(humanEdit.gen).toBe(2)

    // 3. Stale --gen 1 returns 409 Conflict with net diff
    const staleAct = await runBaba(
      [imaginePageId, "place_near", "title=Stale agent node", "--gen", "1"],
      { home, cwd: project },
    )
    expect(staleAct.exitCode).toBe(3)
    expect(staleAct.stdout).toContain(`409 Conflict imagine (${imaginePageId}): expected gen 1, current gen 2`)
    expect(staleAct.stdout).toContain("Human Host Node")

    // Agent adapts with current gen 2 -> executes live on browser tab (gen 2 -> 3)
    const liveAgentAct = await runBaba(
      [imaginePageId, "place_near", "id=vm", "title=Agent VM Node", "anchor=host", "side=right", "--gen", "2"],
      { home, cwd: project },
    )
    expect(liveAgentAct.exitCode).toBe(0)
    expect(liveAgentAct.stdout).toContain(`200 OK imagine (${imaginePageId}) (gen 3)`)

    const browserViewNow = await browserSurface.view("/")
    const activeBoardNow = browserViewNow.facts.active as { widgets: unknown[] }
    expect(activeBoardNow.widgets.length).toBe(2)

    // 4. Default-deny host.* rejects save_board & surfaces pending permission alert in Baba Studio
    const deniedSave = await runBaba([imaginePageId, "save_board", "--gen", "3"], { home, cwd: project })
    expect(deniedSave.exitCode).not.toBe(0)

    const permsBefore = await daemon.listPermissions(project)
    expect(permsBefore.pending.some((p) => p.skill === "imagine" && p.capability === "host.fs.write")).toBe(true)

    // Approve grant at Baba Studio level -> clears alert and enables save_board
    const permitRes = await runBaba(["permit", "imagine", "--project", project], { home, cwd: project })
    expect(permitRes.exitCode).toBe(0)
    expect(permitRes.stdout).toContain("permitted imagine (packed, bundleSha256=")

    const permsAfter = await daemon.listPermissions(project)
    expect(permsAfter.pending.some((p) => p.skill === "imagine")).toBe(false)

    const allowedSave = await runBaba([imaginePageId, "save_board", "--gen", "3"], { home, cwd: project })
    expect(allowedSave.exitCode).toBe(0)
    expect(allowedSave.stdout).toContain(`200 OK imagine (${imaginePageId}) (gen 4)`)
    const savedCanvas = await readFile(join(project, ".local", "canvases", "arch.canvas.json"), "utf8")
    expect(savedCanvas).toContain("Human Host Node")
    expect(savedCanvas).toContain("Agent VM Node")

    // Tamper with dist/surface.js -> bundleSha256 changes -> save_board is immediately re-denied
    const distJsPath = join(project, "skills", "imagine", "dist", "surface.js")
    const originalDistJs = await readFile(distJsPath, "utf8")
    await writeFile(distJsPath, `${originalDistJs}\n// tampered\n`, "utf8")

    const tamperedSave = await runBaba([imaginePageId, "save_board", "--gen", "4"], { home, cwd: project })
    expect(tamperedSave.exitCode).not.toBe(0)

    // 5. Close browser tab -> auto-checkpoint stays in saves/<pageId>.save.json -> visible in `baba pages --all` and resumable!
    browserTab.close?.()
    await pollUntil(() => daemon.getPageRuntime(imaginePageId) === "closed")

    const allPages = await runBaba(["pages", "--all"], { home, cwd: project })
    expect(allPages.exitCode).toBe(0)
    expect(allPages.stdout).toContain(`notice: closed by person: imagine (${imaginePageId})`)
    expect(allPages.stdout).toContain(`${imaginePageId}  imagine  [closed]  gen=4`)

    // Reopen/read closed pageId -> automatically restores checkpoint from saves/<pageId>.save.json
    const resumedView = await runBaba([imaginePageId, "/", "--full"], { home, cwd: project })
    expect(resumedView.exitCode).toBe(0)
    expect(resumedView.stdout).toContain(`imagine (${imaginePageId}) /boards/local/arch (gen 4)`)
    expect(resumedView.stdout).toContain("Agent VM Node")

    // 6. Audit JSONL captures view, act, syscall (allow + deny), and page lifecycle events; diagnose analyzes them
    const auditPath = join(home, "audit", `${imaginePageId}.jsonl`)
    const rawAudit = await readFile(auditPath, "utf8")
    const events = rawAudit
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as AuditEvent)

    const kinds = new Set(events.map((e) => e.kind))
    expect(kinds.has("view")).toBe(true)
    expect(kinds.has("act")).toBe(true)
    expect(kinds.has("syscall")).toBe(true)
    expect(kinds.has("page")).toBe(true)

    const diagRes = await runBaba(["diagnose", imaginePageId], { home, cwd: project })
    expect(diagRes.exitCode).toBe(0)
    expect(diagRes.stdout).toContain("audit events:")
    expect(diagRes.stdout).toContain("capability_denied")

    // 7. Unauthenticated /__api/ping exposes bootId (matching studio bootstrap) while /__api/status stays 401;
    //    restarting the daemon rotates bootId and still serves saved cross-project pages via save.projectDir
    const ping1 = await fetch(`http://127.0.0.1:${info.port}/__api/ping`)
    expect(ping1.status).toBe(200)
    const ping1Body = (await ping1.json()) as { ok: boolean; bootId: string; version: string }
    expect(ping1Body.ok).toBe(true)
    expect(ping1Body.bootId).toBe(daemon.bootId)

    const studioHtml = await (await fetch(`http://127.0.0.1:${info.port}/`)).text()
    expect(studioHtml).toContain(`"bootId":"${daemon.bootId}"`)

    const unauthStatus = await fetch(`http://127.0.0.1:${info.port}/__api/status`)
    expect(unauthStatus.status).toBe(401)

    await daemon.stop()
    const restarted = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: tmpdir(),
      watchSkills: false,
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(restarted)
    const info2 = await restarted.start()
    const ping2Body = (await (await fetch(`http://127.0.0.1:${info2.port}/__api/ping`)).json()) as {
      ok: boolean
      bootId: string
    }
    expect(ping2Body.ok).toBe(true)
    expect(ping2Body.bootId).not.toBe(ping1Body.bootId)

    // Saved page resolves its skill from save.projectDir even when daemon's defaultProjectDir is unrelated
    const recoveredPage = await fetch(`http://127.0.0.1:${info2.port}/`, {
      headers: { host: `imagine.${imaginePageId}.localhost:${info2.port}` },
    })
    expect(recoveredPage.status).toBe(200)
    expect(await recoveredPage.text()).toContain(`"pageId":"${imaginePageId}"`)
  })

  it("opens Baba Studio on the current project via `baba open` and reports Home install link when daemon is temporary", async () => {
    const home = await makeTempDir("surface-e2e-open-home-")
    const project = await makeTempDir("surface-e2e-open-proj-")
    let installed = false

    const daemon = new SurfaceDaemon({
      home,
      port: 0,
      defaultProjectDir: project,
      watchSkills: false,
      runMode: "ephemeral",
      serviceManager: {
        async inspect() {
          return {
            supported: true,
            platform: "linux",
            manager: "systemd",
            installed,
            active: installed,
            unitFile: "/tmp/babastudio.service",
            installCommand: "baba service install",
            removeCommand: "baba service remove",
          }
        },
        async install() {
          installed = true

          return {
            unitFile: "/tmp/babastudio.service",
            service: await this.inspect(),
          }
        },
        async remove() {
          installed = false

          return {
            unitFile: "/tmp/babastudio.service",
            service: await this.inspect(),
          }
        },
      },
      headlessRuntime: new WorkerHeadlessRuntime(),
    })
    daemons.push(daemon)
    const info = await daemon.start()

    const jsonRes = await runBaba(["open", "--json", "--project", project], { home, cwd: project })
    expect(jsonRes.exitCode).toBe(0)
    const payload = JSON.parse(jsonRes.stdout) as {
      project: { slug: string; path: string }
      studioUrl: string
      homeUrl: string
      mode: string
      daemonInstalled: boolean
    }
    expect(payload.project.path).toBe(project)
    expect(payload.studioUrl).toBe(`http://localhost:${info.port}/w/${encodeURIComponent(payload.project.slug)}/`)
    expect(payload.homeUrl).toBe(`http://localhost:${info.port}/`)
    expect(payload.mode).toBe("ephemeral")
    expect(payload.daemonInstalled).toBe(false)

    const textRes = await runBaba(["open", "--project", project], { home, cwd: project })
    expect(textRes.exitCode).toBe(0)
    expect(textRes.stdout).toContain(`studio:  ${payload.studioUrl}`)
    expect(textRes.stdout).toContain("daemon:  temporary")
    expect(textRes.stdout).toContain(`home:    ${payload.homeUrl}`)

    installed = true
    const installedRes = await runBaba(["open", "--project", project], { home, cwd: project })
    expect(installedRes.exitCode).toBe(0)
    expect(installedRes.stdout).toContain("daemon:  installed (systemd)")
    expect(installedRes.stdout).not.toContain("home:    ")
  })
})
