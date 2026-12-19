// End-to-end black-box runtime verification across the Go `baba` binary, QuickJS headless sandbox, WS browser promotion, live reload, permissions, audit, and the agent journal

import { afterEach, describe, expect, it } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ApiPagesResponse, ApiPermissionsResponse, AuditEvent, SaveEnvelope } from "../../sdk/contracts/index.ts"
import { connectSurface } from "../../sdk/client/index.ts"
import { createImagineSurface } from "../../skills/imagine/surface.ts"
import { REPO_ROOT, runGoBaba, startGoDaemon, type GoDaemonHandle } from "../support/go-daemon.ts"

const tempDirs: string[] = []
const daemons: GoDaemonHandle[] = []

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

async function pollUntil(predicate: () => boolean | Promise<boolean>, timeoutMs = 6_000): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    if (await predicate()) {
      return
    }
    await new Promise((r) => setTimeout(r, 20))
  }

  throw new Error(`pollUntil timed out after ${timeoutMs}ms`)
}

afterEach(async () => {
  while (daemons.length > 0) {
    await daemons.pop()!.stop()
  }
  while (tempDirs.length > 0) {
    await rm(tempDirs.pop()!, { recursive: true, force: true })
  }
})

describe("Baba Studio Go binary E2E runtime", () => {
  it("runs pageId open -> headless QJS act + auto-checkpoint -> browser promotion + notice -> 409 conflict -> hash-pinned permissions + tamper deny -> close & resume -> audit diagnose -> live reload & bootId rotation", async () => {
    const home = await makeTempDir("surface-e2e-home-")
    const project = await makeTempDir("surface-e2e-proj-")

    await cp(join(REPO_ROOT, "skills", "imagine"), join(project, "skills", "imagine"), { recursive: true })
    await cp(join(REPO_ROOT, "skills", "review"), join(project, "skills", "review"), { recursive: true })

    const daemon = await startGoDaemon({ home, project })
    daemons.push(daemon)
    const { info } = daemon
    expect(info.port).toBeGreaterThan(0)

    // 1. Open headless imagine page -> gets concrete pageId -> act -> auto-checkpoint saves/<pageId>.save.json
    const openImagine = await runGoBaba(["open", "imagine", "--headless", "--json", "--project", project], {
      home,
      cwd: project,
    })
    expect(openImagine.exitCode).toBe(0)
    const imaginePage = JSON.parse(openImagine.stdout) as { pageId: string; runtime: string; skill: string }
    expect(imaginePage.skill).toBe("imagine")
    expect(imaginePage.runtime).toBe("headless")
    const imaginePageId = imaginePage.pageId

    const coldView = await runGoBaba([imaginePageId, "/"], { home, cwd: project })
    expect(coldView.exitCode).toBe(0)
    expect(coldView.stdout).toContain(`imagine (${imaginePageId}) / (gen 0)`)
    expect(coldView.stdout).toContain("create_board")

    const act1 = await runGoBaba(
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
    const openReview = await runGoBaba(["open", "review", "--headless", "--json", "--project", project], {
      home,
      cwd: project,
    })
    expect(openReview.exitCode).toBe(0)
    const reviewPageId = (JSON.parse(openReview.stdout) as { pageId: string }).pageId
    expect(reviewPageId).not.toBe(imaginePageId)

    const reviewBatch = await runGoBaba(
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
    const pagesAfterOpen = await runGoBaba(["pages"], { home, cwd: project })
    expect(pagesAfterOpen.exitCode).toBe(0)
    expect(pagesAfterOpen.stdout).toContain(`notice: opened by person: imagine (${imaginePageId})`)
    expect(pagesAfterOpen.stdout).toContain(`${imaginePageId}  imagine  [browser]  gen=1`)

    // Human places a widget live in browser tab (advances gen 1 -> 2)
    const humanEdit = await browserTab.act("place_near", { id: "host", title: "Human Host Node", salience: "foreground" })
    expect(humanEdit.result.ok).toBe(true)
    expect(humanEdit.gen).toBe(2)

    // 3. Stale --gen 1 returns exit code 3 (409 Conflict with net diff)
    const staleAct = await runGoBaba(
      [imaginePageId, "place_near", "title=Stale agent node", "--gen", "1"],
      { home, cwd: project },
    )
    expect(staleAct.exitCode).toBe(3)
    expect(staleAct.stdout).toContain(`409 Conflict imagine (${imaginePageId}): expected gen 1, current gen 2`)
    expect(staleAct.stdout).toContain("Human Host Node")

    // Agent adapts with current gen 2 -> executes live on browser tab (gen 2 -> 3)
    const liveAgentAct = await runGoBaba(
      [imaginePageId, "place_near", "id=vm", "title=Agent VM Node", "anchor=host", "side=right", "--gen", "2"],
      { home, cwd: project },
    )
    expect(liveAgentAct.exitCode).toBe(0)
    expect(liveAgentAct.stdout).toContain(`200 OK imagine (${imaginePageId}) (gen 3)`)

    const browserViewNow = await browserSurface.view("/")
    const activeBoardNow = browserViewNow.facts.active as { widgets: unknown[] }
    expect(activeBoardNow.widgets.length).toBe(2)

    // 4. Audit-first default allows declared save_board without a manual grant and writes audit trace
    const auditSave = await runGoBaba([imaginePageId, "save_board", "--gen", "3"], { home, cwd: project })
    expect(auditSave.exitCode).toBe(0)
    expect(auditSave.stdout).toContain(`200 OK imagine (${imaginePageId}) (gen 4)`)
    const savedCanvas = await readFile(join(project, ".local", "canvases", "arch.canvas.json"), "utf8")
    expect(savedCanvas).toContain("Human Host Node")
    expect(savedCanvas).toContain("Agent VM Node")

    // Opt into strict guardrails for this project -> ungranted save_board is now denied & surfaces pending alert
    const strictRes = await daemon.api("/__api/settings", {
      method: "PATCH",
      body: JSON.stringify({ layer: "local", projectDir: project, guardrails: "strict" }),
    })
    expect(strictRes.status).toBe(200)

    const deniedSave = await runGoBaba([imaginePageId, "save_board", "--gen", "4"], { home, cwd: project })
    expect(deniedSave.exitCode).not.toBe(0)

    const permsBefore = await daemon.api<ApiPermissionsResponse>(`/__api/permissions?project=${encodeURIComponent(project)}`)
    expect(permsBefore.status).toBe(200)
    expect(permsBefore.data.pending.some((p) => p.skill === "imagine" && p.capability === "host.fs.write")).toBe(true)

    // Approve grant at Baba Studio level -> clears alert and enables save_board under strict guardrails
    const permitRes = await runGoBaba(["permit", "imagine", "--project", project], { home, cwd: project })
    expect(permitRes.exitCode).toBe(0)
    expect(permitRes.stdout).toContain("permitted imagine (packed, bundleSha256=")

    const permsAfter = await daemon.api<ApiPermissionsResponse>(`/__api/permissions?project=${encodeURIComponent(project)}`)
    expect(permsAfter.data.pending.some((p) => p.skill === "imagine")).toBe(false)

    const allowedSave = await runGoBaba([imaginePageId, "save_board", "--gen", "4"], { home, cwd: project })
    expect(allowedSave.exitCode).toBe(0)
    expect(allowedSave.stdout).toContain(`200 OK imagine (${imaginePageId}) (gen 5)`)

    // Tamper with dist/surface.js -> bundleSha256 changes -> save_board is immediately re-denied
    const distJsPath = join(project, "skills", "imagine", "dist", "surface.js")
    const originalDistJs = await readFile(distJsPath, "utf8")
    await writeFile(distJsPath, `${originalDistJs}\n// tampered\n`, "utf8")

    const tamperedSave = await runGoBaba([imaginePageId, "save_board", "--gen", "5"], { home, cwd: project })
    expect(tamperedSave.exitCode).not.toBe(0)

    // 5. Close browser tab -> auto-checkpoint stays in saves/<pageId>.save.json -> visible in `baba pages --all` and resumable!
    browserTab.close?.()
    await pollUntil(async () => {
      const { data } = await daemon.api<ApiPagesResponse>("/__api/pages?all=1&peek=1")
      const found = data.pages.find((p) => p.pageId === imaginePageId)

      return found?.runtime === "closed"
    })

    const allPages = await runGoBaba(["pages", "--all"], { home, cwd: project })
    expect(allPages.exitCode).toBe(0)
    expect(allPages.stdout).toContain(`notice: closed by person: imagine (${imaginePageId})`)
    expect(allPages.stdout).toContain(`${imaginePageId}  imagine  [closed]  gen=5`)

    // Reopen/read closed pageId -> automatically restores checkpoint from saves/<pageId>.save.json
    const resumedView = await runGoBaba([imaginePageId, "/", "--full"], { home, cwd: project })
    expect(resumedView.exitCode).toBe(0)
    expect(resumedView.stdout).toContain(`imagine (${imaginePageId}) /boards/local/arch (gen 5)`)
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

    const diagRes = await runGoBaba(["diagnose", imaginePageId], { home, cwd: project })
    expect(diagRes.exitCode).toBe(0)
    expect(diagRes.stdout).toContain("audit events:")
    expect(diagRes.stdout).toContain("capability_denied")

    // 7. Live reload triggered by editing a watched skill's dist/surface.js preserves state & gen
    const probeDir = join(project, "skills", "probe")
    await mkdir(join(probeDir, "dist"), { recursive: true })
    await writeFile(
      join(probeDir, "surface.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "probe",
        version: "0.1.0",
        description: "Probe live reload",
        entry: "./surface.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    const makeProbeBundle = (ver: string) => `let count = 0;
window.__surface = {
  view: (route) => ({ route, title: "Probe ${ver}", facts: { count, ver: "${ver}" }, handles: [{ name: "bump", description: "Bump" }] }),
  act: (h) => { if (h !== "bump") return { ok: false, status: 422, reason: "bad" }; count += 1; return { ok: true }; },
  dump: () => ({ count }),
  load: (s) => { if (s && typeof s.count === "number") count = s.count; },
};
`
    await writeFile(join(probeDir, "dist", "surface.js"), makeProbeBundle("v1"), "utf8")
    await writeFile(
      join(probeDir, "dist", "index.html"),
      `<!doctype html><html><head><title>probe</title></head><body><script type="module" src="/surface.js"></script></body></html>\n`,
      "utf8",
    )

    const openProbe = await runGoBaba(["open", "probe", "--headless", "--json", "--project", project], {
      home,
      cwd: project,
    })
    expect(openProbe.exitCode).toBe(0)
    const probePageId = (JSON.parse(openProbe.stdout) as { pageId: string }).pageId

    const bumpProbe = await runGoBaba([probePageId, "bump", "--gen", "0"], { home, cwd: project })
    if (bumpProbe.exitCode !== 0) {
      throw new Error(`bumpProbe failed (${bumpProbe.exitCode}): stdout=${bumpProbe.stdout} stderr=${bumpProbe.stderr}`)
    }

    await writeFile(join(probeDir, "dist", "surface.js"), makeProbeBundle("v2"), "utf8")
    await pollUntil(async () => {
      const checkView = await runGoBaba([probePageId, "/", "--full", "--json"], { home, cwd: project })
      if (checkView.exitCode !== 0) {
        return false
      }
      const parsed = JSON.parse(checkView.stdout) as { result?: { view?: { facts?: { ver?: string; count?: number } } } }

      return parsed.result?.view?.facts?.ver === "v2" && parsed.result?.view?.facts?.count === 1
    }, 8_000)

    // 8. Unauthenticated /__api/ping exposes bootId (matching Studio bootstrap + embedded SPA assets) while /__api/status stays 401;
    //    restarting the Go daemon rotates bootId and still serves saved cross-project pages via save.projectDir
    const ping1 = await fetch(`http://127.0.0.1:${info.port}/__api/ping`)
    expect(ping1.status).toBe(200)
    const ping1Body = (await ping1.json()) as { ok: boolean; bootId: string; version: string }
    expect(ping1Body.ok).toBe(true)
    expect(ping1Body.bootId).toBeTruthy()

    const studioHtml = await (await fetch(`http://127.0.0.1:${info.port}/`)).text()
    expect(studioHtml).toContain(`"bootId":"${ping1Body.bootId}"`)
    expect(studioHtml).toContain("__BABASTUDIO__")

    const [studioJs, studioCss] = await Promise.all([
      fetch(`http://127.0.0.1:${info.port}/__studio/main.js`),
      fetch(`http://127.0.0.1:${info.port}/__studio/styles.css`),
    ])
    expect(studioJs.status).toBe(200)
    expect((await studioJs.text()).length).toBeGreaterThan(1000)
    expect(studioCss.status).toBe(200)
    expect(await studioCss.text()).toContain("--theme-hue")

    const unauthStatus = await fetch(`http://127.0.0.1:${info.port}/__api/status`)
    expect(unauthStatus.status).toBe(401)

    await daemon.stop()
    daemons.pop()

    const restarted = await startGoDaemon({ home, project: tmpdir() })
    daemons.push(restarted)
    const ping2Body = (await (await fetch(`http://127.0.0.1:${restarted.info.port}/__api/ping`)).json()) as {
      ok: boolean
      bootId: string
    }
    expect(ping2Body.ok).toBe(true)
    expect(ping2Body.bootId).not.toBe(ping1Body.bootId)

    // Saved page resolves its skill from save.projectDir even when daemon's defaultProjectDir is unrelated
    const recoveredPage = await fetch(`http://127.0.0.1:${restarted.info.port}/`, {
      headers: { host: `imagine.${imaginePageId}.localhost:${restarted.info.port}` },
    })
    expect(recoveredPage.status).toBe(200)
    expect(await recoveredPage.text()).toContain(`"pageId":"${imaginePageId}"`)
  }, 30_000)

  it("opens Baba Studio on the current project via `baba open` and reports Home install link when daemon is temporary", async () => {
    const home = await makeTempDir("surface-e2e-open-home-")
    const project = await makeTempDir("surface-e2e-open-proj-")

    const daemon = await startGoDaemon({ home, project })
    daemons.push(daemon)
    const { info } = daemon

    const jsonRes = await runGoBaba(["open", "--json", "--project", project], { home, cwd: project })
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

    const textRes = await runGoBaba(["open", "--project", project], { home, cwd: project })
    expect(textRes.exitCode).toBe(0)
    expect(textRes.stdout).toContain(`studio:  ${payload.studioUrl}`)
    expect(textRes.stdout).toContain("daemon:  temporary")
    expect(textRes.stdout).toContain(`home:    ${payload.homeUrl}`)

    await daemon.stop()
    daemons.pop()

    const serviceDaemon = await startGoDaemon({
      home,
      project,
      extraEnv: { BABAVOSS_HOST_MODE: "service" },
    })
    daemons.push(serviceDaemon)

    const installedRes = await runGoBaba(["open", "--project", project], { home, cwd: project })
    expect(installedRes.exitCode).toBe(0)
    expect(installedRes.stdout).toContain("daemon:  installed")
    expect(installedRes.stdout).not.toContain("home:    ")
  }, 20_000)

  it("supports multi-instance tabs with explicit pageId, rejects bare skill names, and keeps snapshots/reset/restore per tab", async () => {
    const home = await makeTempDir("surface-e2e-snap-home-")
    const project = await makeTempDir("surface-e2e-snap-proj-")
    await cp(join(REPO_ROOT, "skills", "imagine"), join(project, "skills", "imagine"), { recursive: true })

    const daemon = await startGoDaemon({ home, project })
    daemons.push(daemon)

    // Opening without --id twice creates two distinct tabs
    const open1 = await runGoBaba(["open", "imagine", "--headless", "--json", "--project", project], { home, cwd: project })
    expect(open1.exitCode).toBe(0)
    const p1 = JSON.parse(open1.stdout) as { pageId: string; resumed: boolean }
    expect(p1.pageId).toMatch(/^imagine-[0-9a-f]{8}$/)
    expect(p1.resumed).toBe(false)

    const open2 = await runGoBaba(["open", "imagine", "--headless", "--json", "--project", project], { home, cwd: project })
    expect(open2.exitCode).toBe(0)
    const p2 = JSON.parse(open2.stdout) as { pageId: string; resumed: boolean }
    expect(p2.pageId).toMatch(/^imagine-[0-9a-f]{8}$/)
    expect(p2.pageId).not.toBe(p1.pageId)
    expect(p2.resumed).toBe(false)

    // Explicit --id creates and resumes a named tab
    const named1 = await runGoBaba(["open", "imagine", "--id", "imagine-named", "--headless", "--json", "--project", project], { home, cwd: project })
    expect(named1.exitCode).toBe(0)
    const named2 = await runGoBaba(["open", "imagine", "--id", "imagine-named", "--headless", "--json", "--project", project], { home, cwd: project })
    expect(named2.exitCode).toBe(0)
    expect((JSON.parse(named2.stdout) as { resumed: boolean }).resumed).toBe(true)

    // Bare skill name is rejected and lists available tabs
    const bareView = await runGoBaba(["imagine", "/", "--project", project], { home, cwd: project })
    expect(bareView.exitCode).not.toBe(0)
    const bareMsg = `${bareView.stdout}${bareView.stderr}`
    expect(bareMsg).toContain("skill name")
    expect(bareMsg).toContain(p1.pageId)
    expect(bareMsg).toContain(p2.pageId)

    // Explicit pageId operates tab 1 independently
    const view0 = await runGoBaba([p1.pageId, "/", "--project", project], { home, cwd: project })
    expect(view0.exitCode).toBe(0)
    expect(view0.stdout).toContain(`imagine (${p1.pageId}) / (gen 0)`)

    const createAct = await runGoBaba(
      [p1.pageId, "create_board", "source=local", "name=snap", "title=Snapshot Board", "--gen", "0", "--project", project],
      { home, cwd: project },
    )
    expect(createAct.exitCode).toBe(0)
    expect(createAct.stdout).toContain(`200 OK imagine (${p1.pageId}) (gen 1)`)

    // Tab 2 stays at gen 0
    const tab2View = await runGoBaba([p2.pageId, "/", "--project", project], { home, cwd: project })
    expect(tab2View.exitCode).toBe(0)
    expect(tab2View.stdout).toContain(`imagine (${p2.pageId}) / (gen 0)`)

    // Manual snapshot on tab 1
    const snapRes = await runGoBaba(["snapshot", p1.pageId, "Before cleanup", "--json", "--project", project], {
      home,
      cwd: project,
    })
    expect(snapRes.exitCode).toBe(0)
    const snapBody = JSON.parse(snapRes.stdout) as { snapshot: { id: string; label: string } }
    expect(snapBody.snapshot.label).toBe("Before cleanup")

    // Reset auto-snapshots current state, clears board state, and advances gen monotonically (1 -> 2)
    const resetRes = await runGoBaba(["reset", p1.pageId, "--json", "--project", project], { home, cwd: project })
    expect(resetRes.exitCode).toBe(0)
    const resetBody = JSON.parse(resetRes.stdout) as { gen: number; autoSnapshot?: { id: string } }
    expect(resetBody.gen).toBe(2)
    expect(resetBody.autoSnapshot?.id).toBeTruthy()

    // Stale gen 1 after reset must fail with exit 3 (409 Conflict)
    const staleAct = await runGoBaba(
      [p1.pageId, "create_board", "source=local", "name=stale", "title=Stale", "--gen", "1", "--project", project],
      { home, cwd: project },
    )
    expect(staleAct.exitCode).toBe(3)
    expect(staleAct.stdout).toContain("409 Conflict")

    // List snapshots shows both manual and auto entries
    const listRes = await runGoBaba(["snapshots", p1.pageId, "--project", project], { home, cwd: project })
    expect(listRes.exitCode).toBe(0)
    expect(listRes.stdout).toContain("Before cleanup")
    expect(listRes.stdout).toContain("[manual]")

    // Restore manual snapshot -> brings back Snapshot Board at monotonic gen 3
    const restoreRes = await runGoBaba(["restore", p1.pageId, snapBody.snapshot.id, "--json", "--project", project], {
      home,
      cwd: project,
    })
    expect(restoreRes.exitCode).toBe(0)
    const restoreBody = JSON.parse(restoreRes.stdout) as { gen: number }
    expect(restoreBody.gen).toBe(3)

    const restoredView = await runGoBaba([p1.pageId, "/", "--full", "--project", project], { home, cwd: project })
    expect(restoredView.exitCode).toBe(0)
    expect(restoredView.stdout).toContain("Snapshot Board")
    expect(restoredView.stdout).toContain("(gen 3)")
  }, 20_000)

  it("invites the agent to journal on a refusal loop and keeps the entry in the workspace's git-ignored journal", async () => {
    const home = await makeTempDir("surface-e2e-journal-home-")
    const project = await makeTempDir("surface-e2e-journal-proj-")
    const skillDir = join(project, "skills", "picky")
    await mkdir(join(skillDir, "dist"), { recursive: true })
    await writeFile(
      join(skillDir, "surface.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "picky",
        version: "0.1.0",
        description: "Refuses everything but ok",
        entry: "./surface.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    await writeFile(
      join(skillDir, "dist", "surface.js"),
      `let count = 0;
window.__surface = {
  view: (route) => ({ route, title: "Picky", facts: { count }, handles: [{ name: "ok", description: "Ok" }, { name: "save", description: "Save" }] }),
  act: (h) => { if (h !== "ok") return { ok: false, status: 422, reason: "title is required" }; count += 1; return { ok: true }; },
  dump: () => ({ count }),
  load: (s) => { if (s && typeof s.count === "number") count = s.count; },
};
`,
      "utf8",
    )
    await writeFile(
      join(skillDir, "dist", "index.html"),
      `<!doctype html><html><head><title>picky</title></head><body><script type="module" src="/surface.js"></script></body></html>\n`,
      "utf8",
    )

    const daemon = await startGoDaemon({ home, project })
    daemons.push(daemon)

    const open = await runGoBaba(["open", "picky", "--headless", "--json", "--project", project], { home, cwd: project })
    expect(open.exitCode).toBe(0)
    const pageId = (JSON.parse(open.stdout) as { pageId: string }).pageId

    // The invite appears once, on the refusal that completes the loop, not before and not after
    const refusals: string[] = []
    for (let i = 0; i < 4; i++) {
      const res = await runGoBaba([pageId, "save", "--gen", "0"], { home, cwd: project })
      expect(res.exitCode).not.toBe(0)
      refusals.push(res.stdout + res.stderr)
    }
    expect(refusals.map((out) => out.includes(`baba ${pageId} journal`))).toEqual([false, false, true, false])

    const write = await runGoBaba([pageId, "journal", "save refused 'title is required'", "but no handle sets a title"], {
      home,
      cwd: project,
    })
    expect(write.exitCode).toBe(0)
    expect(write.stdout).toContain("journaled for picky (after act save 422)")

    const file = join(project, ".baba", "journal.local.json")
    const stored = JSON.parse(await readFile(file, "utf8")) as {
      schemaVersion: number
      entries: { text: string; skill: string; pageId: string; actor: string; after?: { target: string; outcome: string; reason?: string } }[]
    }
    expect(stored.schemaVersion).toBe(1)
    expect(stored.entries).toHaveLength(1)
    expect(stored.entries[0]).toMatchObject({
      text: "save refused 'title is required' but no handle sets a title",
      skill: "picky",
      pageId,
      actor: "agent",
      after: { target: "save", outcome: "422", reason: "title is required" },
    })
    expect(await Bun.file(join(home, "journal.json")).exists()).toBe(false)

    const read = await runGoBaba(["picky", "journal"], { home, cwd: project })
    expect(read.exitCode).toBe(0)
    expect(read.stdout).toContain(file)
    expect(read.stdout).toContain("but no handle sets a title")
    expect(read.stdout).toContain("after act save 422")

    const empty = await runGoBaba([pageId, "journal", "   "], { home, cwd: project })
    expect(empty.exitCode).not.toBe(0)
  }, 20_000)
})
