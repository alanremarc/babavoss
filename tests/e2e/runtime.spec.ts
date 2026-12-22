// End-to-end black-box runtime verification across the Go `baba` binary, the QuickJS VM, a browser tab as a screen, live reload, held host calls, audit, and the agent journal

import { afterEach, describe, expect, it } from "bun:test"
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ApiBabasResponse, ApiHeldCallsResponse, AuditEvent, SaveEnvelope } from "../../sdk/contracts/index.ts"
import { connectBaba } from "../../sdk/client/index.ts"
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
  it("runs babaId open -> headless QJS act + auto-checkpoint -> a tab joins + notice -> 409 conflict -> held call approve + decline -> close & resume -> audit diagnose -> live reload & bootId rotation", async () => {
    const dataDir = await makeTempDir("baba-e2e-home-")
    const home = await makeTempDir("baba-e2e-proj-")

    await cp(join(REPO_ROOT, "skills", "imagine"), join(home, "skills", "imagine"), { recursive: true })
    await cp(join(REPO_ROOT, "skills", "review"), join(home, "skills", "review"), { recursive: true })

    const daemon = await startGoDaemon({ dataDir, home })
    daemons.push(daemon)
    const { info } = daemon
    expect(info.port).toBeGreaterThan(0)

    // 1. Open headless imagine baba -> gets concrete babaId -> act -> its state.json in the home
    const openImagine = await runGoBaba(["open", "imagine", "--headless", "--json", "--home", home], {
      dataDir,
      cwd: home,
    })
    expect(openImagine.exitCode).toBe(0)
    const imagineBaba = JSON.parse(openImagine.stdout) as { babaId: string; runtime: string; skill: string }
    expect(imagineBaba.skill).toBe("imagine")
    expect(imagineBaba.runtime).toBe("headless")
    const imagineBabaId = imagineBaba.babaId

    const coldView = await runGoBaba([imagineBabaId, "/"], { dataDir, cwd: home })
    expect(coldView.exitCode).toBe(0)
    expect(coldView.stdout).toContain(`imagine (${imagineBabaId}) / (gen 0)`)
    expect(coldView.stdout).toContain("create_board")

    const act1 = await runGoBaba(
      [imagineBabaId, "create_board", "source=local", "name=arch", "title=Architecture", "--gen", "0"],
      { dataDir, cwd: home },
    )
    expect(act1.exitCode).toBe(0)
    expect(act1.stdout).toContain(`200 OK imagine (${imagineBabaId}) (gen 1)`)

    const savePath = join(home, ".baba", "babas", imagineBabaId, "state.json")
    const saved1 = JSON.parse(await readFile(savePath, "utf8")) as SaveEnvelope
    expect(saved1.schemaVersion).toBe(1)
    expect(saved1.babaId).toBe(imagineBabaId)
    expect(saved1.skill).toBe("imagine")
    expect(saved1.gen).toBe(1)
    expect((saved1.state as { activeBoardKey: string }).activeBoardKey).toBe("local/arch")

    // Verify independent review baba works with -e batching + quiet select_review
    const openReview = await runGoBaba(["open", "review", "--headless", "--json", "--home", home], {
      dataDir,
      cwd: home,
    })
    expect(openReview.exitCode).toBe(0)
    const reviewBabaId = (JSON.parse(openReview.stdout) as { babaId: string }).babaId
    expect(reviewBabaId).not.toBe(imagineBabaId)

    const reviewBatch = await runGoBaba(
      [
        "--gen",
        "0",
        "-e",
        `${reviewBabaId} open_review title="Audit gate" perspectives=security,testing`,
        "-e",
        `${reviewBabaId} select_review id=1`,
        "-e",
        `${reviewBabaId} /`,
      ],
      { dataDir, cwd: home },
    )
    expect(reviewBatch.exitCode).toBe(0)
    expect(reviewBatch.stdout).toContain(`200 OK review (${reviewBabaId}) (gen 1)`)
    expect(reviewBatch.stdout).toContain(`200 OK review (${reviewBabaId}) (gen 1, quiet)`)

    // 2. A browser tab joins imagineBabaId as a screen -> same running baba, same state + a notice for the agent
    const htmlRes = await fetch(`http://127.0.0.1:${info.port}/`, {
      headers: { host: `imagine.${imagineBabaId}.localhost:${info.port}` },
    })
    expect(htmlRes.status).toBe(200)
    const launchToken = htmlRes.headers.get("x-baba-launch-token")!
    expect(launchToken).toBeTruthy()

    const browserTab = connectBaba({
      url: `ws://127.0.0.1:${info.port}/__baba/rpc?token=${encodeURIComponent(launchToken)}&skill=imagine&babaId=${imagineBabaId}`,
    })
    const shown = await browserTab.view("/")
    expect(shown.gen).toBe(1)
    expect(shown.view.facts.activeBoardKey).toBe("local/arch")

    // Confirm `baba list` reports browser runtime and person-opened notice
    const babasAfterOpen = await runGoBaba(["list"], { dataDir, cwd: home })
    expect(babasAfterOpen.exitCode).toBe(0)
    expect(babasAfterOpen.stdout).toContain(`notice: opened by person: imagine (${imagineBabaId})`)
    expect(babasAfterOpen.stdout).toContain(`${imagineBabaId}  imagine  [browser]  gen=1`)

    // Human places a widget live in browser tab (advances gen 1 -> 2)
    const humanEdit = await browserTab.act("place_near", { id: "host", title: "Human Host Node", salience: "foreground" })
    expect(humanEdit.result.ok).toBe(true)
    expect(humanEdit.gen).toBe(2)

    // 3. Stale --gen 1 returns exit code 3 (409 Conflict with net diff)
    const staleAct = await runGoBaba(
      [imagineBabaId, "place_near", "title=Stale agent node", "--gen", "1"],
      { dataDir, cwd: home },
    )
    expect(staleAct.exitCode).toBe(3)
    expect(staleAct.stdout).toContain(`409 Conflict imagine (${imagineBabaId}): expected gen 1, current gen 2`)
    expect(staleAct.stdout).toContain("Human Host Node")

    // Agent adapts with current gen 2 -> executes live on browser tab (gen 2 -> 3)
    const liveAgentAct = await runGoBaba(
      [imagineBabaId, "place_near", "id=vm", "title=Agent VM Node", "anchor=host", "side=right", "--gen", "2"],
      { dataDir, cwd: home },
    )
    expect(liveAgentAct.exitCode).toBe(0)
    expect(liveAgentAct.stdout).toContain(`200 OK imagine (${imagineBabaId}) (gen 3)`)

    const browserViewNow = (await browserTab.view("/")).view
    const activeBoardNow = browserViewNow.facts.active as { widgets: unknown[] }
    expect(activeBoardNow.widgets.length).toBe(2)

    // 4. A change runs by default without asking
    const createTracked = (name: string, gen: number) =>
      runGoBaba([imagineBabaId, "create_board", "source=tracked", `name=${name}`, `title=${name}`, "--gen", String(gen)], { dataDir, cwd: home })
    const blueprintFile = join(home, ".baba", "blueprints", "imagine.json")

    const changed = await createTracked("one", 3)
    expect(changed.exitCode).toBe(0)
    expect(changed.stdout).toContain(`200 OK imagine (${imagineBabaId}) (gen 4)`)
    expect(await readFile(blueprintFile, "utf8")).toContain('"one"')

    // Ask before an agent changes anything -> the act is held, says so, and finishes once approved
    const askRes = await daemon.api("/__api/settings", {
      method: "PATCH",
      body: JSON.stringify({ layer: "local", homeDir: home, calls: { kinds: { change: { agent: "ask" } } } }),
    })
    expect(askRes.status).toBe(200)

    const answerHeldCall = async (approve: boolean): Promise<void> => {
      const { data } = await daemon.api<ApiHeldCallsResponse>("/__api/calls")
      expect(data.calls.map((c) => [c.label, c.kind, c.cause.actor])).toEqual([["Change blueprint state", "change", "agent"]])
      const answered = await daemon.api<ApiHeldCallsResponse>(`/__api/calls/${data.calls[0]!.id}`, {
        method: "POST",
        body: JSON.stringify({ approve }),
      })
      expect(answered.status).toBe(200)
      expect(answered.data.calls).toEqual([])
    }
    const readSavedGen = async (): Promise<number> => (JSON.parse(await readFile(savePath, "utf8")) as SaveEnvelope).gen

    const held = await createTracked("two", 4)
    expect(held.exitCode).toBe(4)
    expect(held.stdout).toContain(`202 Waiting imagine (${imagineBabaId})`)
    expect(held.stdout).toContain("Change blueprint state")
    await answerHeldCall(true)
    await pollUntil(async () => (await readSavedGen()) === 5)

    // Declining the next one leaves the baba as it was
    expect((await createTracked("three", 5)).exitCode).toBe(4)
    await answerHeldCall(false)
    await pollUntil(async () => {
      const audit = await readFile(join(dataDir, "state", "audit", `${imagineBabaId}.jsonl`), "utf8")

      return audit.includes('"outcome":"declined"')
    })
    expect(await readSavedGen()).toBe(5)
    expect(await readFile(blueprintFile, "utf8")).not.toContain("three")

    // 5. Close the browser tab -> the baba runs on, on no screen, and the agent hears that the person left
    browserTab.close?.()
    const runtimeNow = async (): Promise<string | undefined> => {
      const { data } = await daemon.api<ApiBabasResponse>("/__api/babas?all=1&peek=1")

      return data.babas.find((p) => p.babaId === imagineBabaId)?.runtime
    }
    await pollUntil(async () => (await runtimeNow()) === "headless")

    const afterTab = await runGoBaba(["list"], { dataDir, cwd: home })
    expect(afterTab.exitCode).toBe(0)
    expect(afterTab.stdout).toContain(`notice: closed by person: imagine (${imagineBabaId})`)
    expect(afterTab.stdout).toContain(`${imagineBabaId}  imagine  [headless]  gen=5`)

    // Close it -> its state stays in the home -> visible in `baba list --all` and resumable!
    expect((await runGoBaba(["close", imagineBabaId], { dataDir, cwd: home })).exitCode).toBe(0)
    expect(await runtimeNow()).toBe("closed")
    const allBabas = await runGoBaba(["list", "--all"], { dataDir, cwd: home })
    expect(allBabas.exitCode).toBe(0)
    expect(allBabas.stdout).toContain(`${imagineBabaId}  imagine  [closed]  gen=5`)

    // Reopen/read closed babaId -> it goes on from its saved state
    const resumedView = await runGoBaba([imagineBabaId, "/boards/local/arch", "--full"], { dataDir, cwd: home })
    expect(resumedView.exitCode).toBe(0)
    expect(resumedView.stdout).toContain(`imagine (${imagineBabaId}) /boards/local/arch (gen 5)`)
    expect(resumedView.stdout).toContain("Agent VM Node")

    // 6. Audit JSONL captures view, act, syscall, and baba lifecycle events; diagnose analyzes them
    const auditPath = join(dataDir, "state", "audit", `${imagineBabaId}.jsonl`)
    const rawAudit = await readFile(auditPath, "utf8")
    const events = rawAudit
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as AuditEvent)

    const kinds = new Set(events.map((e) => e.kind))
    expect(kinds.has("view")).toBe(true)
    expect(kinds.has("act")).toBe(true)
    expect(kinds.has("syscall")).toBe(true)
    expect(kinds.has("baba")).toBe(true)

    const diagRes = await runGoBaba(["diagnose", imagineBabaId], { dataDir, cwd: home })
    expect(diagRes.exitCode).toBe(0)
    expect(diagRes.stdout).toContain("audit events:")

    // 7. Live reload triggered by editing a watched skill's dist/blueprint.js preserves state & gen
    const probeDir = join(home, "skills", "probe")
    await mkdir(join(probeDir, "dist"), { recursive: true })
    await writeFile(
      join(probeDir, "blueprint.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "probe",
        version: "0.1.0",
        description: "Probe live reload",
        entry: "./blueprint.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    const makeProbeBundle = (ver: string) => `let count = 0;
window.__baba = {
  view: (route) => ({ route, title: "Probe ${ver}", facts: { count, ver: "${ver}" }, actions: [{ name: "bump", description: "Bump" }] }),
  act: (h) => { if (h !== "bump") return { ok: false, status: 422, reason: "bad" }; count += 1; return { ok: true }; },
  dump: () => ({ count }),
  load: (s) => { if (s && typeof s.count === "number") count = s.count; },
};
`
    await writeFile(join(probeDir, "dist", "blueprint.js"), makeProbeBundle("v1"), "utf8")
    await writeFile(
      join(probeDir, "dist", "index.html"),
      `<!doctype html><html><head><title>probe</title></head><body><script type="module" src="/blueprint.js"></script></body></html>\n`,
      "utf8",
    )

    const openProbe = await runGoBaba(["open", "probe", "--headless", "--json", "--home", home], {
      dataDir,
      cwd: home,
    })
    expect(openProbe.exitCode).toBe(0)
    const probeBabaId = (JSON.parse(openProbe.stdout) as { babaId: string }).babaId

    const bumpProbe = await runGoBaba([probeBabaId, "bump", "--gen", "0"], { dataDir, cwd: home })
    if (bumpProbe.exitCode !== 0) {
      throw new Error(`bumpProbe failed (${bumpProbe.exitCode}): stdout=${bumpProbe.stdout} stderr=${bumpProbe.stderr}`)
    }

    await writeFile(join(probeDir, "dist", "blueprint.js"), makeProbeBundle("v2"), "utf8")
    await pollUntil(async () => {
      const checkView = await runGoBaba([probeBabaId, "/", "--full", "--json"], { dataDir, cwd: home })
      if (checkView.exitCode !== 0) {
        return false
      }
      const parsed = JSON.parse(checkView.stdout) as { result?: { view?: { facts?: { ver?: string; count?: number } } } }

      return parsed.result?.view?.facts?.ver === "v2" && parsed.result?.view?.facts?.count === 1
    }, 8_000)

    // 8. Unauthenticated /__api/ping exposes bootId (matching Studio bootstrap + embedded SPA assets) while /__api/status stays 401;
    //    restarting the Go daemon rotates bootId and still serves saved cross-home babas via save.homeDir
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

    const restarted = await startGoDaemon({ dataDir, home: tmpdir() })
    daemons.push(restarted)
    const ping2Body = (await (await fetch(`http://127.0.0.1:${restarted.info.port}/__api/ping`)).json()) as {
      ok: boolean
      bootId: string
    }
    expect(ping2Body.ok).toBe(true)
    expect(ping2Body.bootId).not.toBe(ping1Body.bootId)

    // Saved baba resolves its skill from save.homeDir even when daemon's defaultHomeDir is unrelated
    const recoveredBaba = await fetch(`http://127.0.0.1:${restarted.info.port}/`, {
      headers: { host: `imagine.${imagineBabaId}.localhost:${restarted.info.port}` },
    })
    expect(recoveredBaba.status).toBe(200)
    expect(await recoveredBaba.text()).toContain(`"babaId":"${imagineBabaId}"`)
  }, 30_000)

  it("opens Baba Studio on the current home via `baba open` and reports DataDir install link when daemon is temporary", async () => {
    const dataDir = await makeTempDir("baba-e2e-open-home-")
    const home = await makeTempDir("baba-e2e-open-proj-")

    const daemon = await startGoDaemon({ dataDir, home })
    daemons.push(daemon)
    const { info } = daemon

    const jsonRes = await runGoBaba(["open", "--json", "--home", home], { dataDir, cwd: home })
    expect(jsonRes.exitCode).toBe(0)
    const payload = JSON.parse(jsonRes.stdout) as {
      home: { slug: string; path: string }
      studioUrl: string
      homeUrl: string
      mode: string
      daemonInstalled: boolean
    }
    expect(payload.home.path).toBe(home)
    expect(payload.studioUrl).toBe(`http://localhost:${info.port}/${payload.home.slug}`)
    expect(payload.homeUrl).toBe(`http://localhost:${info.port}/`)
    expect(payload.mode).toBe("ephemeral")
    expect(payload.daemonInstalled).toBe(false)

    const textRes = await runGoBaba(["open", "--home", home], { dataDir, cwd: home })
    expect(textRes.exitCode).toBe(0)
    expect(textRes.stdout).toContain(`studio:  ${payload.studioUrl}`)
    expect(textRes.stdout).toContain("daemon:  temporary")
    expect(textRes.stdout).toContain(`homes:   ${payload.homeUrl}`)

    await daemon.stop()
    daemons.pop()

    const serviceDaemon = await startGoDaemon({
      dataDir,
      home,
      extraEnv: { BABAVOSS_HOST_MODE: "service" },
    })
    daemons.push(serviceDaemon)

    const installedRes = await runGoBaba(["open", "--home", home], { dataDir, cwd: home })
    expect(installedRes.exitCode).toBe(0)
    expect(installedRes.stdout).toContain("daemon:  installed")
    expect(installedRes.stdout).not.toContain("homes:   ")
  }, 20_000)

  it("supports multi-instance tabs with explicit babaId, rejects bare skill names, and keeps reset and undo per tab", async () => {
    const dataDir = await makeTempDir("baba-e2e-snap-home-")
    const home = await makeTempDir("baba-e2e-snap-proj-")
    await cp(join(REPO_ROOT, "skills", "imagine"), join(home, "skills", "imagine"), { recursive: true })

    const daemon = await startGoDaemon({ dataDir, home })
    daemons.push(daemon)

    // Opening without --id twice creates two distinct tabs
    const open1 = await runGoBaba(["open", "imagine", "--headless", "--json", "--home", home], { dataDir, cwd: home })
    expect(open1.exitCode).toBe(0)
    const p1 = JSON.parse(open1.stdout) as { babaId: string; resumed: boolean }
    expect(p1.babaId).toMatch(/^imagine-[0-9a-f]{8}$/)
    expect(p1.resumed).toBe(false)

    const open2 = await runGoBaba(["open", "imagine", "--headless", "--json", "--home", home], { dataDir, cwd: home })
    expect(open2.exitCode).toBe(0)
    const p2 = JSON.parse(open2.stdout) as { babaId: string; resumed: boolean }
    expect(p2.babaId).toMatch(/^imagine-[0-9a-f]{8}$/)
    expect(p2.babaId).not.toBe(p1.babaId)
    expect(p2.resumed).toBe(false)

    // Explicit --id creates and resumes a named tab
    const named1 = await runGoBaba(["open", "imagine", "--id", "imagine-named", "--headless", "--json", "--home", home], { dataDir, cwd: home })
    expect(named1.exitCode).toBe(0)
    const named2 = await runGoBaba(["open", "imagine", "--id", "imagine-named", "--headless", "--json", "--home", home], { dataDir, cwd: home })
    expect(named2.exitCode).toBe(0)
    expect((JSON.parse(named2.stdout) as { resumed: boolean }).resumed).toBe(true)

    // Bare skill name is rejected and lists available tabs
    const bareView = await runGoBaba(["imagine", "/", "--home", home], { dataDir, cwd: home })
    expect(bareView.exitCode).not.toBe(0)
    const bareMsg = `${bareView.stdout}${bareView.stderr}`
    expect(bareMsg).toContain("skill name")
    expect(bareMsg).toContain(p1.babaId)
    expect(bareMsg).toContain(p2.babaId)

    // Explicit babaId operates tab 1 independently
    const view0 = await runGoBaba([p1.babaId, "/", "--home", home], { dataDir, cwd: home })
    expect(view0.exitCode).toBe(0)
    expect(view0.stdout).toContain(`imagine (${p1.babaId}) / (gen 0)`)

    const createAct = await runGoBaba(
      [p1.babaId, "create_board", "source=local", "name=snap", "title=Snapshot Board", "--gen", "0", "--home", home],
      { dataDir, cwd: home },
    )
    expect(createAct.exitCode).toBe(0)
    expect(createAct.stdout).toContain(`200 OK imagine (${p1.babaId}) (gen 1)`)

    // Tab 2 stays at gen 0
    const tab2View = await runGoBaba([p2.babaId, "/", "--home", home], { dataDir, cwd: home })
    expect(tab2View.exitCode).toBe(0)
    expect(tab2View.stdout).toContain(`imagine (${p2.babaId}) / (gen 0)`)

    // Reset clears board state, keeps it for an undo, and advances gen monotonically (1 -> 2)
    const resetRes = await runGoBaba(["reset", p1.babaId, "--json", "--home", home], { dataDir, cwd: home })
    expect(resetRes.exitCode).toBe(0)
    const resetBody = JSON.parse(resetRes.stdout) as { gen: number; canUndo: boolean }
    expect(resetBody.gen).toBe(2)
    expect(resetBody.canUndo).toBe(true)

    // Stale gen 1 after reset must fail with exit 3 (409 Conflict)
    const staleAct = await runGoBaba(
      [p1.babaId, "create_board", "source=local", "name=stale", "title=Stale", "--gen", "1", "--home", home],
      { dataDir, cwd: home },
    )
    expect(staleAct.exitCode).toBe(3)
    expect(staleAct.stdout).toContain("409 Conflict")

    // Undo brings back the board at a newer gen than the reset left
    const undoRes = await runGoBaba(["undo", p1.babaId, "--json", "--home", home], { dataDir, cwd: home })
    expect(undoRes.exitCode).toBe(0)
    const undoBody = JSON.parse(undoRes.stdout) as { gen: number; canUndo: boolean }
    expect(undoBody.gen).toBe(4)
    expect(undoBody.canUndo).toBe(false)

    const restoredView = await runGoBaba([p1.babaId, "/", "--full", "--home", home], { dataDir, cwd: home })
    expect(restoredView.exitCode).toBe(0)
    expect(restoredView.stdout).toContain("Snapshot Board")
    expect(restoredView.stdout).toContain("(gen 4)")
  }, 20_000)

  it("invites the agent to journal on a refusal loop and keeps the entry in the runtime dataDir, not in the home", async () => {
    const dataDir = await makeTempDir("baba-e2e-journal-home-")
    const home = await makeTempDir("baba-e2e-journal-proj-")
    const skillDir = join(home, "skills", "picky")
    await mkdir(join(skillDir, "dist"), { recursive: true })
    await writeFile(
      join(skillDir, "blueprint.json"),
      JSON.stringify({
        schemaVersion: 1,
        name: "picky",
        version: "0.1.0",
        description: "Refuses everything but ok",
        entry: "./blueprint.ts",
        dist: "./dist",
      }),
      "utf8",
    )
    await writeFile(
      join(skillDir, "dist", "blueprint.js"),
      `let count = 0;
window.__baba = {
  view: (route) => ({ route, title: "Picky", facts: { count }, actions: [{ name: "ok", description: "Ok" }, { name: "save", description: "Save" }] }),
  act: (h) => { if (h !== "ok") return { ok: false, status: 422, reason: "title is required" }; count += 1; return { ok: true }; },
  dump: () => ({ count }),
  load: (s) => { if (s && typeof s.count === "number") count = s.count; },
};
`,
      "utf8",
    )
    await writeFile(
      join(skillDir, "dist", "index.html"),
      `<!doctype html><html><head><title>picky</title></head><body><script type="module" src="/blueprint.js"></script></body></html>\n`,
      "utf8",
    )

    const daemon = await startGoDaemon({ dataDir, home })
    daemons.push(daemon)

    const open = await runGoBaba(["open", "picky", "--headless", "--json", "--home", home], { dataDir, cwd: home })
    expect(open.exitCode).toBe(0)
    const babaId = (JSON.parse(open.stdout) as { babaId: string }).babaId

    // The invite appears once, on the refusal that completes the loop, not before and not after
    const refusals: string[] = []
    for (let i = 0; i < 4; i++) {
      const res = await runGoBaba([babaId, "save", "--gen", "0"], { dataDir, cwd: home })
      expect(res.exitCode).not.toBe(0)
      refusals.push(res.stdout + res.stderr)
    }
    expect(refusals.map((out) => out.includes(`baba ${babaId} journal`))).toEqual([false, false, true, false])

    const write = await runGoBaba([babaId, "journal", "save refused 'title is required'", "but no action sets a title"], {
      dataDir,
      cwd: home,
    })
    expect(write.exitCode).toBe(0)
    expect(write.stdout).toContain("journaled for picky (after act save 422)")

    const journals = join(dataDir, "state", "journals")
    const file = join(journals, (await readdir(journals))[0] ?? "missing")
    expect(await Bun.file(join(home, ".baba", "journal.local.json")).exists()).toBe(false)
    const stored = JSON.parse(await readFile(file, "utf8")) as {
      schemaVersion: number
      entries: { text: string; skill: string; babaId: string; actor: string; after?: { target: string; outcome: string; reason?: string } }[]
    }
    expect(stored.schemaVersion).toBe(1)
    expect(stored.entries).toHaveLength(1)
    expect(stored.entries[0]).toMatchObject({
      text: "save refused 'title is required' but no action sets a title",
      skill: "picky",
      babaId,
      actor: "agent",
      after: { target: "save", outcome: "422", reason: "title is required" },
    })
    expect(await Bun.file(join(dataDir, "state", "journal.json")).exists()).toBe(false)

    const read = await runGoBaba(["picky", "journal"], { dataDir, cwd: home })
    expect(read.exitCode).toBe(0)
    expect(read.stdout).toContain(file)
    expect(read.stdout).toContain("but no action sets a title")
    expect(read.stdout).toContain("after act save 422")

    const empty = await runGoBaba([babaId, "journal", "   "], { dataDir, cwd: home })
    expect(empty.exitCode).not.toBe(0)
  }, 20_000)
  it("runs a skill built before blueprints: surface.json, dist/surface.js, window.__surface, handles", async () => {
    const dataDir = await makeTempDir("baba-e2e-old-data-")
    const home = await makeTempDir("baba-e2e-old-home-")
    const dir = join(home, ".agents", "skills", "old")
    await mkdir(join(dir, "dist"), { recursive: true })
    await writeFile(join(dir, "SKILL.md"), "---\nname: old\ndescription: old\n---\n\n# Old\n")
    await writeFile(join(dir, "surface.json"), JSON.stringify({ schemaVersion: 1, name: "old", version: "0.1.0", description: "Old", entry: "./surface.ts", dist: "./dist" }))
    await writeFile(join(dir, "dist", "index.html"), "<!doctype html><script type=module src=/surface.js></script>")
    await writeFile(
      join(dir, "dist", "surface.js"),
      `let n = 0
window.__surface = {
  view: (route) => ({ route, title: "Old " + window.__SURFACE_TASK_ID, facts: { n, headless: window.__SURFACE_HEADLESS }, handles: [{ name: "inc", description: "Add one" }] }),
  act: (handle) => (handle === "inc" ? (n++, { ok: true, summary: "n=" + n }) : { ok: false, status: 422, reason: "unknown handle " + handle }),
  dump: () => ({ n }),
  load: (s) => { n = s.n },
}
`,
    )
    daemons.push(await startGoDaemon({ dataDir, home }))
    const run = (...args: string[]) => runGoBaba([...args, "--home", home], { dataDir, cwd: home })

    expect((await run("open", "old", "--id", "old-one", "--headless")).exitCode).toBe(0)
    const view = await run("old-one", "/")
    expect(view.stdout).toContain("Old old-one")
    expect(view.stdout).toContain("inc")
    expect((await run("old-one", "inc", "--gen", "0")).stdout).toContain("n=1")
    await run("close", "old-one")
    expect((await run("old-one", "/", "--full")).stdout).toContain("n: 1")
  })

  it("makes a page a screen of its baba through the script the host puts into it", async () => {
    const dataDir = await makeTempDir("baba-e2e-screen-data-")
    const home = await makeTempDir("baba-e2e-screen-home-")
    const dir = join(home, ".agents", "skills", "count")
    await mkdir(join(dir, "dist"), { recursive: true })
    await writeFile(join(dir, "SKILL.md"), "---\nname: count\ndescription: count\n---\n\n# Count\n")
    await writeFile(join(dir, "blueprint.json"), JSON.stringify({ schemaVersion: 1, name: "count", version: "0.1.0", description: "Count", entry: "./blueprint.ts", dist: "./dist" }))
    await writeFile(join(dir, "dist", "index.html"), `<!doctype html><html><head></head><body><script type="module" src="/blueprint.js"></script></body></html>`)
    await writeFile(
      join(dir, "dist", "blueprint.js"),
      `let n = 0
window.__baba = {
  view: (route) => ({ route, title: "Count", facts: { n }, actions: [{ name: "inc", description: "Add one" }] }),
  act: (name) => name === "inc" ? (n++, { ok: true, summary: "n=" + n }) : { ok: false, status: 422, reason: "no such action" },
  dump: () => ({ n }),
  load: (s) => { n = s.n },
}
`,
    )
    const daemon = await startGoDaemon({ dataDir, home })
    daemons.push(daemon)
    const run = (...args: string[]) => runGoBaba([...args, "--home", home], { dataDir, cwd: home })
    const fromBaba = (path: string) => fetch(`http://127.0.0.1:${daemon.info.port}${path}`, { headers: { Host: `count.count-one.localhost:${daemon.info.port}` } })
    const runtime = async () => (await daemon.api<ApiBabasResponse>("/__api/babas?all=1&peek=1")).data.babas.find((b) => b.babaId === "count-one")?.runtime

    expect((await run("open", "count", "--id", "count-one", "--headless")).exitCode).toBe(0)
    expect((await run("count-one", "inc", "--gen", "0")).exitCode).toBe(0)

    // The page gets its own script and an empty module where the program was: the host runs the program.
    const html = await (await fromBaba("/")).text()
    const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!).find((code) => code.includes("person_view"))
    expect(script).toBeTruthy()
    expect(await (await fromBaba("/blueprint.js")).text()).not.toContain("__baba")

    interface Shown {
      readonly gen: number
      readonly view?: { readonly facts: { readonly n: number }; readonly handles: readonly unknown[] }
      readonly result?: { readonly ok: boolean; readonly reason?: string }
    }
    interface PageBridge {
      readonly role: string
      readonly gen: number
      view(route?: string): Promise<Shown>
      act(action: string, payload?: unknown): Promise<Shown>
      subscribe(listener: (event: Shown) => void): () => void
    }
    const page: { addEventListener(): void; __babaBridge?: PageBridge; __baba?: unknown } = { addEventListener() {} }
    new Function("window", script!)(page)
    const bridge = page.__babaBridge!
    const heard: number[] = []
    bridge.subscribe((event) => heard.push(event.gen))

    const first = await bridge.view("/")
    expect([first.gen, first.view?.facts.n]).toEqual([1, 1])
    expect(first.view?.handles).toHaveLength(1) // pages built before actions read them as handles
    expect(bridge.role).toBe("leader") // and such pages ask whether they may act
    expect(page.__baba).toBeUndefined()
    expect(await runtime()).toBe("browser")

    // The agent changes the baba, and the page hears of it.
    expect((await run("count-one", "inc", "--gen", "1")).exitCode).toBe(0)
    await pollUntil(() => heard.includes(2))

    // The person acts through the page, in the same running program.
    const acted = await bridge.act("inc")
    expect([acted.gen, acted.result?.ok, acted.view?.facts.n]).toEqual([3, true, 3])
    expect((await bridge.act("nope")).result).toMatchObject({ ok: false, reason: "no such action" })
    expect((await run("count-one", "/", "--full")).stdout).toContain("(gen 3)")

    // Put to sleep, the baba ends the page's connection, and the page's requests fail at once.
    expect((await run("close", "count-one")).exitCode).toBe(0)
    await pollUntil(async () => bridge.view("/").then(() => false, () => true))
    expect(await runtime()).toBe("closed")
  })
})
